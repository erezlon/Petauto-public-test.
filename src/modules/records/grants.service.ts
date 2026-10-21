import type { Deps } from '../../deps.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { violatedUniqueIndex } from '../../lib/db.js';
import { AppError, conflict, forbidden, notFound } from '../../lib/errors.js';
import type { LocalizedText } from '../../lib/i18n/index.js';
import { newId } from '../../lib/ids.js';
import type { RequestCtx } from '../../lib/request-ctx.js';
import { SYSTEM_CTX, writeAudit } from '../audit/writer.js';
import { assertCustodian, custodySelect } from '../pets/custody.js';
import { patientStats } from '../crm/patient-stats.js';
import { activeGrantWhere } from './access.js';

type GrantRow = Prisma.PetAccessGrantGetPayload<{ include: { clinic: { select: { id: true; name: true } } } }>;

const toGrantDto = async (cipher: Deps['cipher'], g: GrantRow) => ({
  id: g.id,
  kind: g.kind,
  clinic: { id: g.clinic.id, name: g.clinic.name as LocalizedText },
  canWrite: g.canWrite,
  emergencyReason: g.reasonEnc
    ? await cipher
        .decrypt({ petId: g.petId, field: 'PetAccessGrant.reason', recordId: g.id }, g.reasonEnc)
        .catch(() => null)
    : null,
  reviewOutcome: g.reviewOutcome,
  status: g.revokedAt
    ? ('REVOKED' as const)
    : g.expiresAt && g.expiresAt <= new Date()
      ? ('EXPIRED' as const)
      : ('ACTIVE' as const),
  expiresAt: g.expiresAt?.toISOString() ?? null,
  revokedAt: g.revokedAt?.toISOString() ?? null,
  createdAt: g.createdAt.toISOString(),
});

/** Latest MEDICAL_DATA_PROCESSING consent decision for a user. */
export async function hasMedicalConsent(db: Deps['db'], userId: string) {
  const latest = await db.consent.findFirst({
    where: { userId, type: 'MEDICAL_DATA_PROCESSING' },
    orderBy: { createdAt: 'desc' },
  });
  return latest?.granted === true;
}

/**
 * Revokes every active grant on the given pets (consent withdrawn, pet
 * deleted, account erased). Audited as a system action.
 */
export async function revokeAllGrants(db: Deps['db'], petIds: string[], reason: string) {
  if (petIds.length === 0) return 0;
  const active = await db.petAccessGrant.findMany({ where: { petId: { in: petIds }, revokedAt: null } });
  for (const g of active) {
    await db.$transaction(async (tx) => {
      await tx.petAccessGrant.update({ where: { id: g.id }, data: { revokedAt: new Date() } });
      await writeAudit(tx, SYSTEM_CTX, {
        actorRole: 'SYSTEM',
        action: 'REVOKE',
        outcome: 'ALLOWED',
        resourceType: 'ACCESS_GRANT',
        resourceId: g.id,
        petId: g.petId,
        clinicId: g.clinicId,
        reason,
      });
    });
  }
  return active.length;
}

export function createGrantsService({ db, cipher }: Pick<Deps, 'db' | 'cipher'>) {
  async function ownedPet(ctx: RequestCtx, petId: string) {
    const pet = await db.pet.findUnique({ where: { id: petId }, select: custodySelect });
    await assertCustodian(db, ctx.actor, pet);
  }

  return {
    async list(ctx: RequestCtx, petId: string) {
      await ownedPet(ctx, petId);
      const rows = await db.petAccessGrant.findMany({
        where: { petId },
        include: { clinic: { select: { id: true, name: true } } },
        orderBy: { createdAt: 'desc' },
      });
      return Promise.all(rows.map((g) => toGrantDto(cipher, g)));
    },

    async grant(
      ctx: RequestCtx,
      petId: string,
      body: { clinicId: string; canWrite: boolean; expiresAt?: string | undefined },
    ) {
      await ownedPet(ctx, petId);
      if (!(await hasMedicalConsent(db, ctx.actor.id))) {
        throw new AppError(
          409,
          'consent_required',
          'Grant MEDICAL_DATA_PROCESSING consent (POST /v1/me/consents) first',
        );
      }
      const clinic = await db.clinic.findUnique({
        where: { id: body.clinicId },
        select: { status: true, deletedAt: true },
      });
      if (!clinic || clinic.deletedAt || clinic.status !== 'ACTIVE') throw notFound();
      // An expired grant still occupies the "one active" slot until revoked; clear it.
      await db.petAccessGrant.updateMany({
        where: { petId, clinicId: body.clinicId, revokedAt: null, expiresAt: { lte: new Date() } },
        data: { revokedAt: new Date() },
      });
      // The owner's own grant supersedes an emergency grant to the same clinic.
      const emergency = await db.petAccessGrant.findFirst({
        where: { petId, clinicId: body.clinicId, kind: 'EMERGENCY', revokedAt: null },
      });
      if (emergency) await this.revoke(ctx, petId, emergency.id);
      const id = newId();
      try {
        await db.$transaction(async (tx) => {
          await tx.petAccessGrant.create({
            data: {
              id,
              petId,
              clinicId: body.clinicId,
              grantedById: ctx.actor.id,
              canWrite: body.canWrite,
              expiresAt: body.expiresAt ? new Date(body.expiresAt) : null,
            },
          });
          await writeAudit(tx, ctx, {
            actorRole: 'OWNER',
            action: 'GRANT',
            outcome: 'ALLOWED',
            resourceType: 'ACCESS_GRANT',
            resourceId: id,
            petId,
            clinicId: body.clinicId,
            reason: body.canWrite ? 'read+write' : 'read',
          });
        });
      } catch (err) {
        if (violatedUniqueIndex(err) === 'PetAccessGrant_one_active')
          throw conflict('conflict', 'This clinic already has access; revoke it first to change it');
        throw err;
      }
      return toGrantDto(
        cipher,
        await db.petAccessGrant.findUniqueOrThrow({
          where: { id },
          include: { clinic: { select: { id: true, name: true } } },
        }),
      );
    },

    async revoke(ctx: RequestCtx, petId: string, grantId: string) {
      await ownedPet(ctx, petId);
      const grant = await db.petAccessGrant.findUnique({ where: { id: grantId } });
      if (!grant || grant.petId !== petId) throw notFound();
      if (grant.revokedAt) return;
      await db.$transaction(async (tx) => {
        await tx.petAccessGrant.update({ where: { id: grantId }, data: { revokedAt: new Date() } });
        await writeAudit(tx, ctx, {
          actorRole: 'OWNER',
          action: 'REVOKE',
          outcome: 'ALLOWED',
          resourceType: 'ACCESS_GRANT',
          resourceId: grantId,
          petId,
          clinicId: grant.clinicId,
        });
      });
    },

    /** Pets with an active grant to the clinic, for its vets and clinic admins. */
    async patients(
      ctx: RequestCtx,
      clinicId: string,
      q: { q?: string | undefined; sort?: 'name' | 'lastVisit' | 'due' | undefined } = {},
    ) {
      const staff = await db.clinicStaff.findMany({
        where: { clinicId, userId: ctx.actor.id },
        select: { role: true },
      });
      if (staff.length === 0) throw forbidden();
      const all = await db.petAccessGrant.findMany({
        where: { clinicId, ...activeGrantWhere(), pet: { deletedAt: null } },
        include: {
          pet: {
            include: {
              owner: { select: { firstName: true, lastName: true, phoneE164: true, email: true } },
              organization: { select: { name: true, phoneE164: true } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 500,
      });
      const needle = q.q?.toLowerCase().replace(/[\s-]/g, '');
      const grants = needle
        ? all.filter(
            (g) =>
              g.pet.name.toLowerCase().includes(needle) ||
              g.pet.microchipNumber?.includes(needle) ||
              g.pet.owner?.phoneE164?.replace(/[\s-]/g, '').includes(needle.replace(/^0/, '')),
          )
        : all;
      await writeAudit(db, ctx, {
        actorRole: staff.some((s) => s.role === 'VET') ? 'VET' : 'CLINIC_STAFF',
        action: 'LIST',
        outcome: 'ALLOWED',
        resourceType: 'PATIENT_LIST',
        clinicId,
        reason: `${grants.length} patients${needle ? ' (search)' : ''}`,
      });
      const stats = await patientStats(
        db,
        clinicId,
        grants.map((g) => g.pet.id),
      );
      const items = grants.map((g) => {
        const s = stats.get(g.pet.id)!;
        return {
          petId: g.pet.id,
          name: g.pet.name,
          species: g.pet.species,
          breed: g.pet.breed,
          dateOfBirth: g.pet.dateOfBirth?.toISOString().slice(0, 10) ?? null,
          microchipNumber: g.pet.microchipNumber,
          owner: g.pet.owner
            ? {
                firstName: g.pet.owner.firstName,
                lastName: g.pet.owner.lastName,
                phone: g.pet.owner.phoneE164,
                email: g.pet.owner.email,
              }
            : null,
          organization: g.pet.organization
            ? { name: g.pet.organization.name as LocalizedText, phone: g.pet.organization.phoneE164 }
            : null,
          grant: {
            id: g.id,
            canWrite: g.canWrite,
            expiresAt: g.expiresAt?.toISOString() ?? null,
            createdAt: g.createdAt.toISOString(),
          },
          lastVisitAt: s.lastVisitAt?.toISOString() ?? null,
          nextVaccineDueAt: s.nextVaccineDueAt?.toISOString() ?? null,
          openTasks: s.openTasks,
          balanceDueAgorot: s.balanceDueAgorot,
        };
      });
      // Nulls sort last for the date orders.
      const time = (v: string | null, missing: number) => (v ? new Date(v).getTime() : missing);
      if (q.sort === 'name') items.sort((a, b) => a.name.localeCompare(b.name, 'he'));
      else if (q.sort === 'lastVisit') items.sort((a, b) => time(b.lastVisitAt, -1) - time(a.lastVisitAt, -1));
      else if (q.sort === 'due')
        items.sort((a, b) => time(a.nextVaccineDueAt, Infinity) - time(b.nextVaccineDueAt, Infinity));
      return items;
    },
  };
}
