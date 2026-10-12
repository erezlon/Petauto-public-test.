import type { Deps } from '../../deps.js';
import type { DataRequest } from '../../generated/prisma/client.js';
import { newId } from '../../lib/ids.js';

export const EXPORT_FORMAT_VERSION = 1;

/**
 * Everything we hold about a user, in a portable JSON shape (right of access /
 * portability). Each later phase adds its data here (medical records, rewards…).
 */
export async function buildExport(db: Deps['db'], userId: string) {
  const user = await db.user.findUniqueOrThrow({
    where: { id: userId },
    include: {
      consents: { orderBy: { createdAt: 'asc' } },
      vetProfile: true,
      pets: { orderBy: { createdAt: 'asc' } },
      dataRequests: { orderBy: { createdAt: 'asc' } },
      clinicRoles: { orderBy: { createdAt: 'asc' } },
    },
  });
  return {
    format: 'petauto-export',
    version: EXPORT_FORMAT_VERSION,
    generatedAt: new Date().toISOString(),
    account: {
      id: user.id,
      email: user.email,
      emailVerified: user.emailVerified,
      phone: user.phoneE164,
      firstName: user.firstName,
      lastName: user.lastName,
      locale: user.locale,
      status: user.status,
      createdAt: user.createdAt,
    },
    consents: user.consents.map(({ type, version, granted, createdAt }) => ({
      type,
      version,
      granted,
      recordedAt: createdAt,
    })),
    vetProfile: user.vetProfile
      ? {
          licenseNumber: user.vetProfile.licenseNumber,
          status: user.vetProfile.status,
          bio: user.vetProfile.bio,
        }
      : null,
    pets: user.pets.map((p) => ({
      id: p.id,
      name: p.name,
      species: p.species,
      breed: p.breed,
      sex: p.sex,
      neutered: p.neutered,
      dateOfBirth: p.dateOfBirth?.toISOString().slice(0, 10) ?? null,
      dobIsEstimate: p.dobIsEstimate,
      microchipNumber: p.microchipNumber,
      hasPhoto: p.photoKey !== null,
      createdAt: p.createdAt,
      deletedAt: p.deletedAt,
    })),
    clinicRoles: user.clinicRoles.map(({ clinicId, role, createdAt }) => ({ clinicId, role, since: createdAt })),
    privacyRequests: user.dataRequests.map(({ type, status, createdAt, completedAt }) => ({
      type,
      status,
      createdAt,
      completedAt,
    })),
  };
}

/**
 * Removes the user's personal data. The User row stays as a tombstone so
 * foreign keys from records we may be obliged to retain still resolve.
 * Retention of medical records on erasure is an open legal question (F3)
 * and is decided in Phase 3.
 */
export async function eraseUser({ db, storage }: Pick<Deps, 'db' | 'storage'>, userId: string) {
  const pets = await db.pet.findMany({
    where: { ownerId: userId },
    select: { id: true, photoKey: true },
  });
  await db.$transaction([
    db.refreshToken.deleteMany({ where: { userId } }),
    db.emailToken.deleteMany({ where: { userId } }),
    db.consent.deleteMany({ where: { userId } }),
    db.vetProfile.deleteMany({ where: { userId } }),
    db.clinicStaff.deleteMany({ where: { userId } }),
    db.pet.updateMany({
      where: { ownerId: userId },
      data: {
        name: '[erased]',
        breed: null,
        microchipNumber: null,
        photoKey: null,
        deletedAt: new Date(),
      },
    }),
    db.user.update({
      where: { id: userId },
      data: {
        email: `erased+${userId}@invalid.petauto`,
        emailVerified: null,
        phoneE164: null,
        passwordHash: `!erased:${newId()}`, // not a valid argon2 hash; can never verify
        firstName: '',
        lastName: '',
        status: 'ERASED',
      },
    }),
  ]);
  // Objects are deleted after the DB commit; a failure here leaves an orphaned
  // object (logged and retried) rather than a half-erased account.
  await Promise.all(pets.filter((p) => p.photoKey).map((p) => storage.delete(p.photoKey!)));
  const exports = await db.dataRequest.findMany({
    where: { userId, type: 'EXPORT', artifactKey: { not: null } },
  });
  await Promise.all(exports.map((r) => storage.delete(r.artifactKey!)));
}

/** Atomically claims due requests; safe to run from several workers at once. */
async function claimDue(db: Deps['db'], limit: number): Promise<DataRequest[]> {
  return db.$queryRaw<DataRequest[]>`
    UPDATE "DataRequest" SET status = 'PROCESSING'
    WHERE id IN (
      SELECT id FROM "DataRequest"
      WHERE status = 'PENDING' AND "executeAfter" <= now()
      ORDER BY "executeAfter"
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING *`;
}

export async function processDueDataRequests(deps: Pick<Deps, 'db' | 'storage' | 'mailer' | 'logger'>, limit = 20) {
  const { db, storage, logger } = deps;
  const claimed = await claimDue(db, limit);
  const results = { completed: 0, failed: 0 };
  for (const request of claimed) {
    try {
      if (request.type === 'EXPORT') {
        const bundle = await buildExport(db, request.userId);
        const key = `exports/${request.userId}/${request.id}.json`;
        await storage.put(key, JSON.stringify(bundle, null, 2), 'application/json');
        await db.dataRequest.update({
          where: { id: request.id },
          data: {
            status: 'COMPLETED',
            artifactKey: key,
            completedAt: new Date(),
          },
        });
      } else {
        await eraseUser(deps, request.userId);
        await db.dataRequest.update({
          where: { id: request.id },
          data: { status: 'COMPLETED', completedAt: new Date() },
        });
      }
      results.completed++;
      logger.info({ dataRequestId: request.id, type: request.type }, 'data request completed');
    } catch (err) {
      results.failed++;
      logger.error({ err, dataRequestId: request.id, type: request.type }, 'data request failed');
      await db.dataRequest.update({
        where: { id: request.id },
        data: {
          status: 'FAILED',
          error: String((err as Error).message).slice(0, 500),
        },
      });
    }
  }
  return results;
}
