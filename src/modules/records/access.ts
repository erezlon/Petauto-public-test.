import type { Deps } from '../../deps.js';
import { notFound } from '../../lib/errors.js';
import type { RequestCtx } from '../../lib/request-ctx.js';
import { writeAudit, type AuditAction, type AuditResource } from '../audit/writer.js';
import { custodySelect, isCustodian } from '../pets/custody.js';

/**
 * Who may see or write a pet's medical records:
 *
 *  - The OWNER (or staff of the verified organization holding the pet) sees
 *    everything about the (non-deleted) pet. Owners never write.
 *  - A VET acts for one clinic at a time (`clinicId`), must be active staff
 *    there with a verified licence, and the clinic must be active.
 *      - With an active owner grant to that clinic: sees the pet's full
 *        history, and may write if the grant allows.
 *      - Without one: sees only records their own clinic authored (the
 *        clinic's own clinical record, which it must retain), and cannot write.
 *  - Nobody else, including platform admins, sees medical content.
 */
export type RecordAccess =
  { kind: 'owner' } | { kind: 'vet'; clinicId: string; sharedHistory: boolean; canWrite: boolean };

export interface AccessFacts {
  actorId: string;
  pet: { deletedAt: Date | null } | null;
  /** Owner, or staff of the verified organization holding the pet. */
  actorIsCustodian: boolean;
  actingClinicId?: string | undefined;
  vet?: {
    isVetStaff: boolean;
    licenceVerified: boolean;
    clinicActive: boolean;
    grant: { canWrite: boolean } | null;
    clinicAuthoredRecords: boolean;
  };
}

export type AccessDecision = { allowed: true; access: RecordAccess } | { allowed: false; reason: string };

export function decideRecordAccess(f: AccessFacts): AccessDecision {
  if (!f.pet) return { allowed: false, reason: 'pet not found' };
  if (!f.actingClinicId) {
    if (f.actorIsCustodian && !f.pet.deletedAt) return { allowed: true, access: { kind: 'owner' } };
    return { allowed: false, reason: 'not the owner' };
  }
  const v = f.vet;
  if (!v?.isVetStaff) return { allowed: false, reason: 'not a vet at the acting clinic' };
  if (!v.licenceVerified) return { allowed: false, reason: 'vet licence not verified' };
  if (!v.clinicActive) return { allowed: false, reason: 'clinic inactive' };
  if (v.grant && !f.pet.deletedAt) {
    return {
      allowed: true,
      access: { kind: 'vet', clinicId: f.actingClinicId, sharedHistory: true, canWrite: v.grant.canWrite },
    };
  }
  if (v.clinicAuthoredRecords) {
    return {
      allowed: true,
      access: { kind: 'vet', clinicId: f.actingClinicId, sharedHistory: false, canWrite: false },
    };
  }
  return { allowed: false, reason: 'no access grant for this clinic' };
}

/** A visit is visible to a vet with shared history, or if their clinic wrote it. */
export const canSeeVisit = (access: RecordAccess, visit: { clinicId: string }) =>
  access.kind === 'owner' || access.sharedHistory || visit.clinicId === access.clinicId;

export const auditRole = (access: RecordAccess) => (access.kind === 'owner' ? ('OWNER' as const) : ('VET' as const));

export const activeGrantWhere = (now = new Date()) => ({
  revokedAt: null,
  OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
});

/**
 * Gathers the facts, decides, and records the decision. Denials are audited
 * and answered with 404 so pet ids can't be probed.
 */
export async function resolveRecordAccess(
  { db }: Pick<Deps, 'db'>,
  ctx: RequestCtx,
  petId: string,
  actingClinicId: string | undefined,
  attempted: { action: AuditAction; resourceType: AuditResource; resourceId?: string },
): Promise<RecordAccess> {
  const pet = await db.pet.findUnique({ where: { id: petId }, select: custodySelect });
  const facts: AccessFacts = {
    actorId: ctx.actor.id,
    pet,
    actingClinicId,
    actorIsCustodian: !actingClinicId && !!pet && (await isCustodian(db, ctx.actor.id, pet)),
  };
  if (pet && actingClinicId) {
    const [staff, profile, clinic, grant, authored] = await Promise.all([
      db.clinicStaff.findUnique({
        where: { clinicId_userId_role: { clinicId: actingClinicId, userId: ctx.actor.id, role: 'VET' } },
      }),
      db.vetProfile.findUnique({ where: { userId: ctx.actor.id }, select: { status: true } }),
      db.clinic.findUnique({ where: { id: actingClinicId }, select: { status: true, deletedAt: true } }),
      db.petAccessGrant.findFirst({
        where: { petId, clinicId: actingClinicId, ...activeGrantWhere() },
        select: { canWrite: true },
      }),
      db.visit.findFirst({ where: { petId, clinicId: actingClinicId }, select: { id: true } }),
    ]);
    facts.vet = {
      isVetStaff: !!staff,
      licenceVerified: profile?.status === 'VERIFIED',
      clinicActive: clinic?.status === 'ACTIVE' && !clinic.deletedAt,
      grant,
      clinicAuthoredRecords: !!authored,
    };
  }
  const decision = decideRecordAccess(facts);
  if (!decision.allowed) {
    await writeAudit(db, ctx, {
      actorRole: actingClinicId ? 'VET' : 'OWNER',
      action: attempted.action,
      outcome: 'DENIED',
      resourceType: attempted.resourceType,
      resourceId: attempted.resourceId,
      petId: pet ? petId : null,
      clinicId: actingClinicId,
      reason: decision.reason,
    });
    throw notFound();
  }
  return decision.access;
}
