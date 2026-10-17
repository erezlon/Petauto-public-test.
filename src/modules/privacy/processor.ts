import type { Deps } from '../../deps.js';
import type { DataRequest } from '../../generated/prisma/client.js';
import { newId } from '../../lib/ids.js';
import { SYSTEM_CTX, writeAudit } from '../audit/writer.js';
import { revokeAllGrants } from '../records/grants.service.js';
import { closeOpenReportsForPets } from '../rewards/service.js';
import { createVisitsService, visitInclude } from '../records/visits.service.js';

export const EXPORT_FORMAT_VERSION = 1;

/**
 * Everything we hold about a user, in a portable JSON shape (right of access /
 * portability). Each later phase adds its data here (medical records, rewards…).
 */
export async function buildExport(deps: Pick<Deps, 'db' | 'cipher' | 'mailer' | 'logger' | 'config'>, userId: string) {
  const { db } = deps;
  const user = await db.user.findUniqueOrThrow({
    where: { id: userId },
    include: {
      consents: { orderBy: { createdAt: 'asc' } },
      vetProfile: true,
      pets: { orderBy: { createdAt: 'asc' }, include: { weights: true, careReminders: true } },
      dataRequests: { orderBy: { createdAt: 'asc' } },
      clinicRoles: { orderBy: { createdAt: 'asc' } },
      notifications: { orderBy: { createdAt: 'asc' } },
      lostReports: { include: { reward: true }, orderBy: { createdAt: 'asc' } },
      finderClaims: { orderBy: { createdAt: 'asc' } },
      membershipsPaid: { include: { plan: { select: { code: true } } }, orderBy: { createdAt: 'asc' } },
      sponsorships: { orderBy: { startedAt: 'asc' } },
      orgRoles: { orderBy: { createdAt: 'asc' } },
      posts: { where: { deletedAt: null }, orderBy: { createdAt: 'asc' } },
      comments: { where: { deletedAt: null }, orderBy: { createdAt: 'asc' } },
      messagesSent: { where: { deletedAt: null }, orderBy: { createdAt: 'asc' } },
      groupMessages: { where: { deletedAt: null }, orderBy: { createdAt: 'asc' } },
      groupsJoined: { include: { group: { select: { name: true, kind: true } } } },
      storeOrders: { include: { items: true }, orderBy: { createdAt: 'asc' } },
      aiChats: { include: { messages: { orderBy: { id: 'asc' } } } },
    },
  });
  const petIds = user.pets.map((p) => p.id);
  const visits = createVisitsService(deps);
  const [visitRows, grants] = await Promise.all([
    db.visit.findMany({
      where: { petId: { in: petIds } },
      include: visitInclude,
      orderBy: [{ petId: 'asc' }, { visitedAt: 'asc' }],
    }),
    db.petAccessGrant.findMany({
      where: { petId: { in: petIds } },
      include: { clinic: { select: { id: true, name: true } } },
      orderBy: { createdAt: 'asc' },
    }),
  ]);
  const medicalRecords = await Promise.all(visitRows.map((v) => visits.toDto(v)));
  for (const petId of petIds) {
    await writeAudit(db, SYSTEM_CTX, {
      actorRole: 'SYSTEM',
      action: 'EXPORT',
      outcome: 'ALLOWED',
      resourceType: 'PET_RECORDS',
      resourceId: petId,
      petId,
      reason: 'owner data export',
    });
  }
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
      lifestyle: p.lifestyle,
      weights: p.weights.map((w) => ({ grams: w.grams, measuredAt: w.measuredAt })),
      careReminders: p.careReminders.map(({ kind, title, notes, everyDays, nextDueAt, lastDoneAt, active }) => ({
        kind,
        title,
        notes,
        everyDays,
        nextDueAt,
        lastDoneAt,
        active,
      })),
      createdAt: p.createdAt,
      deletedAt: p.deletedAt,
    })),
    medicalRecords,
    posts: user.posts.map(({ id, body, lang, createdAt }) => ({ id, body, lang, createdAt })),
    comments: user.comments.map(({ id, postId, body, createdAt }) => ({ id, postId, body, createdAt })),
    messagesSent: user.messagesSent.map(({ id, conversationId, body, createdAt }) => ({
      id,
      conversationId,
      body,
      createdAt,
    })),
    groups: user.groupsJoined.map((m) => ({
      groupId: m.groupId,
      name: m.group.name,
      kind: m.group.kind,
      joinedAt: m.joinedAt,
    })),
    groupMessages: user.groupMessages.map(({ id, groupId, body, createdAt }) => ({ id, groupId, body, createdAt })),
    storeOrders: user.storeOrders.map((o) => ({
      id: o.id,
      status: o.status,
      totalAgorot: o.totalAgorot,
      shipping: o.shipping,
      items: o.items.map((i) => ({ name: i.name, unitPriceAgorot: i.unitPriceAgorot, quantity: i.quantity })),
      createdAt: o.createdAt,
      paidAt: o.paidAt,
    })),
    aiAssistant: await Promise.all(
      user.aiChats.map(async (c) => ({
        petId: c.petId,
        messages: await Promise.all(
          c.messages.map(async (m) => ({
            role: m.role,
            kind: m.kind,
            content: await deps.cipher
              .decrypt({ petId: c.petId, field: 'AiMessage.content', recordId: m.id }, m.contentEnc)
              .catch(() => null), // the pet's key was shredded
            createdAt: m.createdAt,
          })),
        ),
      })),
    ),
    memberships: user.membershipsPaid.map((m) => ({
      petId: m.petId,
      plan: m.plan.code,
      status: m.status,
      priceAgorot: m.priceAgorot,
      discountPercent: m.discountPercent,
      startsAt: m.startsAt,
      endsAt: m.endsAt,
    })),
    sponsorships: user.sponsorships.map(({ petId, status, startedAt, endedAt }) => ({
      petId,
      status,
      startedAt,
      endedAt,
    })),
    organizationRoles: user.orgRoles.map(({ organizationId, role, createdAt }) => ({
      organizationId,
      role,
      since: createdAt,
    })),
    lostPetReports: user.lostReports.map((r) => ({
      id: r.id,
      petId: r.petId,
      status: r.status,
      lastSeenAt: r.lastSeenAt,
      description: r.description,
      createdAt: r.createdAt,
      reward: r.reward
        ? { amountAgorot: r.reward.amountAgorot, currency: r.reward.currency, status: r.reward.status }
        : null,
    })),
    finderClaims: user.finderClaims.map(({ reportId, status, message, contactPhone, createdAt }) => ({
      reportId,
      status,
      message,
      contactPhone,
      createdAt,
    })),
    notifications: user.notifications.map(({ type, data, createdAt, readAt }) => ({ type, data, createdAt, readAt })),
    accessGrants: grants.map((g) => ({
      petId: g.petId,
      clinicId: g.clinicId,
      clinicName: g.clinic.name,
      canWrite: g.canWrite,
      createdAt: g.createdAt,
      expiresAt: g.expiresAt,
      revokedAt: g.revokedAt,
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
 *
 * Medical records (flag F3, pending legal advice) follow ERASURE_RECORDS_MODE:
 *  - retain: all clinic access grants are revoked; each clinic keeps read
 *    access to the records it wrote (its own clinical record).
 *  - shred:  additionally, the pets' data keys and attachment files are
 *    destroyed, which makes every encrypted record field unrecoverable.
 */
export async function eraseUser(
  {
    db,
    storage,
    cipher,
    config,
    payments,
    mailer,
    logger,
  }: Pick<Deps, 'db' | 'storage' | 'cipher' | 'config' | 'payments' | 'mailer' | 'logger'>,
  userId: string,
) {
  const pets = await db.pet.findMany({
    where: { ownerId: userId },
    select: { id: true, photoKey: true },
  });
  await revokeAllGrants(
    db,
    pets.map((p) => p.id),
    'account erased',
  );
  // Open lost-pet reports are closed (held rewards refunded); the user's
  // finder claims keep their status (money may be owed) but lose free text.
  await closeOpenReportsForPets(
    { db, payments, mailer, logger, config },
    pets.map((p) => p.id),
  );
  await db.finderClaim.updateMany({ where: { finderId: userId }, data: { message: null, contactPhone: null } });
  // Sponsorships end; memberships the user pays for stop (pending ones cancel now).
  await db.$transaction([
    db.sponsorship.updateMany({
      where: { sponsorUserId: userId, status: 'ACTIVE' },
      data: { status: 'ENDED', endedAt: new Date() },
    }),
    db.membership.updateMany({
      where: { payerUserId: userId, status: 'PENDING' },
      data: { status: 'CANCELLED', renews: false },
    }),
    db.membership.updateMany({ where: { payerUserId: userId, status: 'ACTIVE' }, data: { renews: false } }),
    db.organizationStaff.deleteMany({ where: { userId } }),
    // The user's posts and comments are removed (text scrubbed).
    db.post.updateMany({ where: { authorId: userId, deletedAt: null }, data: { deletedAt: new Date(), body: '' } }),
    db.comment.updateMany({ where: { authorId: userId, deletedAt: null }, data: { deletedAt: new Date(), body: '' } }),
    // Private messages they sent are scrubbed the same way.
    db.message.updateMany({ where: { senderId: userId, deletedAt: null }, data: { deletedAt: new Date(), body: '' } }),
    // Group messages too, and they leave every group.
    db.chatGroupMessage.updateMany({
      where: { senderId: userId, deletedAt: null },
      data: { deletedAt: new Date(), body: '' },
    }),
    db.chatGroupMember.deleteMany({ where: { userId } }),
    // AI conversations are deleted outright.
    db.aiConversation.deleteMany({ where: { userId } }),
    // The home care log goes with the pets.
    db.petWeight.deleteMany({ where: { pet: { ownerId: userId } } }),
    db.careReminder.deleteMany({ where: { pet: { ownerId: userId } } }),
    // Store orders keep amounts (tax records) but lose the address; unpaid ones are cancelled.
    db.storeOrder.updateMany({ where: { userId, status: 'PENDING_PAYMENT' }, data: { status: 'CANCELLED' } }),
    db.storeOrder.updateMany({ where: { userId }, data: { shipping: { erased: true } } }),
  ]);
  await db.$transaction([
    db.refreshToken.deleteMany({ where: { userId } }),
    db.emailToken.deleteMany({ where: { userId } }),
    db.consent.deleteMany({ where: { userId } }),
    db.vetProfile.deleteMany({ where: { userId } }),
    db.clinicStaff.deleteMany({ where: { userId } }),
    db.notification.deleteMany({ where: { userId } }),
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

  if (config.ERASURE_RECORDS_MODE === 'shred') {
    for (const pet of pets) {
      const files = await db.attachment.findMany({ where: { visit: { petId: pet.id } }, select: { s3Key: true } });
      await db.$transaction(async (tx) => {
        await tx.petDataKey.deleteMany({ where: { petId: pet.id } });
        await writeAudit(tx, SYSTEM_CTX, {
          actorRole: 'SYSTEM',
          action: 'SHRED',
          outcome: 'ALLOWED',
          resourceType: 'PET_RECORDS',
          resourceId: pet.id,
          petId: pet.id,
          reason: 'account erased; data key destroyed',
        });
      });
      cipher.forget(pet.id);
      await Promise.all(files.map((f) => storage.delete(f.s3Key)));
    }
  }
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

export async function processDueDataRequests(
  deps: Pick<Deps, 'db' | 'storage' | 'mailer' | 'logger' | 'cipher' | 'config' | 'payments'>,
  limit = 20,
) {
  const { db, storage, logger } = deps;
  const claimed = await claimDue(db, limit);
  const results = { completed: 0, failed: 0 };
  for (const request of claimed) {
    try {
      if (request.type === 'EXPORT') {
        const bundle = await buildExport(deps, request.userId);
        const key = `exports/${request.userId}/${request.id}.json`;
        await storage.put(key, JSON.stringify(bundle, null, 2), 'application/json');
        const user = await db.user.findUniqueOrThrow({
          where: { id: request.userId },
          select: { email: true, locale: true },
        });
        await deps.mailer.send({
          to: user.email,
          template: 'export-ready',
          locale: user.locale,
          data: { link: `${deps.config.APP_BASE_URL}/account/data` },
        });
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
