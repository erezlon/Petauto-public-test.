import type { Deps } from '../../deps.js';
import { AppError, notFound } from '../../lib/errors.js';
import type { LocalizedText } from '../../lib/i18n/index.js';
import { newId } from '../../lib/ids.js';
import type { RequestCtx } from '../../lib/request-ctx.js';
import { writeAudit } from '../audit/writer.js';
import { notify } from '../notifications/service.js';
import { custodianUserIds } from '../pets/custody.js';
import { activeGrantWhere } from './access.js';

export const EMERGENCY_ACCESS_HOURS = 24;
export const EMERGENCY_DAILY_CAP_PER_VET = 10;
const reasonSlot = (petId: string, grantId: string) => ({ petId, field: 'PetAccessGrant.reason', recordId: grantId });

/**
 * Break-glass access: a verified vet treating an animal whose owner can't be
 * reached opens its records without an owner grant. Safeguards: mandatory
 * reason, 24h expiry, owner notified immediately and able to revoke, owner
 * opt-out per pet, per-vet daily cap, and every use reviewed by an admin.
 */
export function createEmergencyAccessService(deps: Pick<Deps, 'db' | 'cipher' | 'mailer' | 'logger' | 'config'>) {
  const { db, cipher } = deps;

  async function deny(
    ctx: RequestCtx,
    petId: string | null,
    clinicId: string,
    reason: string,
    status: number,
    code: 'forbidden' | 'not_found' | 'conflict' | 'too_many_requests',
    detail?: string,
  ): Promise<never> {
    await writeAudit(db, ctx, {
      actorRole: 'VET',
      action: 'GRANT',
      outcome: 'DENIED',
      resourceType: 'ACCESS_GRANT',
      petId,
      clinicId,
      reason: `emergency: ${reason}`,
    });
    throw new AppError(status, code, detail);
  }

  return {
    async open(ctx: RequestCtx, petId: string, clinicId: string, reason: string) {
      const [staff, profile, clinic, pet] = await Promise.all([
        db.clinicStaff.findUnique({ where: { clinicId_userId_role: { clinicId, userId: ctx.actor.id, role: 'VET' } } }),
        db.vetProfile.findUnique({ where: { userId: ctx.actor.id }, select: { status: true } }),
        db.clinic.findUnique({ where: { id: clinicId }, select: { status: true, deletedAt: true, name: true } }),
        db.pet.findUnique({
          where: { id: petId },
          select: {
            id: true,
            name: true,
            ownerId: true,
            organizationId: true,
            deletedAt: true,
            emergencyAccessAllowed: true,
          },
        }),
      ]);
      if (!staff || profile?.status !== 'VERIFIED' || !clinic || clinic.deletedAt || clinic.status !== 'ACTIVE') {
        return deny(ctx, pet?.id ?? null, clinicId, 'not a verified vet at an active clinic', 403, 'forbidden');
      }
      if (!pet || pet.deletedAt) return deny(ctx, null, clinicId, 'pet not found', 404, 'not_found');
      if (!pet.emergencyAccessAllowed) {
        return deny(
          ctx,
          petId,
          clinicId,
          'owner opted out',
          403,
          'forbidden',
          'The owner has opted this pet out of emergency access',
        );
      }
      const existing = await db.petAccessGrant.findFirst({ where: { petId, clinicId, ...activeGrantWhere() } });
      if (existing) throw new AppError(409, 'conflict', 'This clinic already has access to this pet');
      const recent = await db.petAccessGrant.count({
        where: { kind: 'EMERGENCY', grantedById: ctx.actor.id, createdAt: { gt: new Date(Date.now() - 86_400_000) } },
      });
      if (recent >= EMERGENCY_DAILY_CAP_PER_VET)
        return deny(ctx, petId, clinicId, 'daily cap reached', 429, 'too_many_requests');

      // Clear an expired-but-unrevoked grant that would block the unique "one active" slot.
      await db.petAccessGrant.updateMany({
        where: { petId, clinicId, revokedAt: null, expiresAt: { lte: new Date() } },
        data: { revokedAt: new Date() },
      });
      const id = newId();
      const expiresAt = new Date(Date.now() + EMERGENCY_ACCESS_HOURS * 3600_000);
      const reasonEnc = await cipher.encrypt(reasonSlot(petId, id), reason);
      await db.$transaction(async (tx) => {
        await tx.petAccessGrant.create({
          data: {
            id,
            kind: 'EMERGENCY',
            petId,
            clinicId,
            grantedById: ctx.actor.id,
            canWrite: true,
            expiresAt,
            reasonEnc,
          },
        });
        await writeAudit(tx, ctx, {
          actorRole: 'VET',
          action: 'GRANT',
          outcome: 'ALLOWED',
          resourceType: 'ACCESS_GRANT',
          resourceId: id,
          petId,
          clinicId,
          reason: 'emergency access',
        });
      });
      for (const userId of await custodianUserIds(db, pet))
        await notify(deps, userId, 'EMERGENCY_ACCESS', {
          petId,
          petName: pet.name,
          clinicId,
          clinicName: clinic.name as LocalizedText,
          grantId: id,
          expiresAt: expiresAt.toISOString(),
        });
      return { grantId: id, expiresAt: expiresAt.toISOString() };
    },

    async adminList(ctx: RequestCtx, status: 'PENDING_REVIEW' | 'REVIEWED') {
      const rows = await db.petAccessGrant.findMany({
        where: { kind: 'EMERGENCY', reviewedAt: status === 'PENDING_REVIEW' ? null : { not: null } },
        include: {
          clinic: { select: { id: true, name: true } },
          grantedBy: { select: { id: true, firstName: true, lastName: true } },
        },
        orderBy: { createdAt: 'asc' },
        take: 200,
      });
      // Reviewers read the justification (not the medical record). Audited.
      await writeAudit(db, ctx, {
        actorRole: 'PLATFORM_ADMIN',
        action: 'LIST',
        outcome: 'ALLOWED',
        resourceType: 'ACCESS_GRANT',
        reason: `emergency review queue (${rows.length})`,
      });
      return Promise.all(
        rows.map(async (g) => ({
          grantId: g.id,
          petId: g.petId,
          clinic: { id: g.clinic.id, name: g.clinic.name as LocalizedText },
          vet: g.grantedBy,
          reason: g.reasonEnc
            ? await cipher.decryptOptional(reasonSlot(g.petId, g.id), g.reasonEnc).catch(() => null)
            : null,
          openedAt: g.createdAt.toISOString(),
          expiresAt: g.expiresAt?.toISOString() ?? null,
          revokedAt: g.revokedAt?.toISOString() ?? null,
          reviewOutcome: g.reviewOutcome,
          reviewNote: g.reviewNote,
        })),
      );
    },

    /** An INAPPROPRIATE finding revokes the access at once if it is still active. */
    async review(ctx: RequestCtx, grantId: string, outcome: 'APPROPRIATE' | 'INAPPROPRIATE', note: string | undefined) {
      const grant = await db.petAccessGrant.findUnique({ where: { id: grantId } });
      if (!grant || grant.kind !== 'EMERGENCY') throw notFound();
      if (grant.reviewedAt) throw new AppError(409, 'conflict', 'Already reviewed');
      await db.$transaction(async (tx) => {
        await tx.petAccessGrant.update({
          where: { id: grantId },
          data: {
            reviewOutcome: outcome,
            reviewNote: note ?? null,
            reviewedById: ctx.actor.id,
            reviewedAt: new Date(),
            ...(outcome === 'INAPPROPRIATE' && !grant.revokedAt ? { revokedAt: new Date() } : {}),
          },
        });
        await writeAudit(tx, ctx, {
          actorRole: 'PLATFORM_ADMIN',
          action: outcome === 'INAPPROPRIATE' ? 'REVOKE' : 'READ',
          outcome: 'ALLOWED',
          resourceType: 'ACCESS_GRANT',
          resourceId: grantId,
          petId: grant.petId,
          clinicId: grant.clinicId,
          reason: `emergency review: ${outcome}`,
        });
      });
    },
  };
}
