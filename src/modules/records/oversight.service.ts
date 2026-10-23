import { z } from 'zod';
import type { Deps } from '../../deps.js';
import { decodeCursor, encodeCursor } from '../../lib/cursor.js';
import { conflict, forbidden, notFound } from '../../lib/errors.js';
import type { LocalizedText } from '../../lib/i18n/index.js';
import type { RequestCtx } from '../../lib/request-ctx.js';
import { writeAudit } from '../audit/writer.js';
import { assertCustodian, custodySelect } from '../pets/custody.js';
import { activeGrantWhere } from './access.js';

const IdCursor = z.object({ id: z.string().regex(/^[0-9]+$/) });

export function createOversightService({ db }: Pick<Deps, 'db'>) {
  /** Display names for actors and clinics referenced by audit rows. */
  async function describe(rows: { actorId: string | null; clinicId: string | null }[]) {
    const actorIds = [...new Set(rows.map((r) => r.actorId).filter((x): x is string => !!x))];
    const clinicIds = [...new Set(rows.map((r) => r.clinicId).filter((x): x is string => !!x))];
    const [users, clinics] = await Promise.all([
      db.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, firstName: true, lastName: true } }),
      db.clinic.findMany({ where: { id: { in: clinicIds } }, select: { id: true, name: true } }),
    ]);
    return {
      user: new Map(users.map((u) => [u.id, `${u.firstName} ${u.lastName}`.trim() || null])),
      clinic: new Map(clinics.map((c) => [c.id, { id: c.id, name: c.name as LocalizedText }])),
    };
  }

  /**
   * The member number the app prints ("XXXX XXXX") is the last 8 hex characters
   * of the pet id. Two pets sharing it (unlikely, but possible with enough pets)
   * are not guessed between: the caller is told to use the microchip instead.
   */
  async function findByMemberNo(member: string) {
    const tail = member.replace(/\s/g, '').toLowerCase();
    const rows = await db.$queryRaw<{ id: string }[]>`
      SELECT id FROM "Pet" WHERE RIGHT(REPLACE(id::text, '-', ''), 8) = ${tail} LIMIT 2`;
    if (rows.length > 1) throw conflict('conflict', 'More than one pet has this member number; use the microchip');
    return rows[0] ? db.pet.findUnique({ where: { id: rows[0].id } }) : null;
  }

  return {
    /**
     * Microchip lookup for a found animal: verified vets acting for a clinic
     * and platform admins. Minimal result, no owner details. Audited.
     */
    async lookupChip(
      ctx: RequestCtx,
      key: { chip?: string | undefined; member?: string | undefined },
      clinicId: string | undefined,
    ) {
      let role: 'VET' | 'PLATFORM_ADMIN';
      if (clinicId) {
        const [staff, profile] = await Promise.all([
          db.clinicStaff.findUnique({
            where: { clinicId_userId_role: { clinicId, userId: ctx.actor.id, role: 'VET' } },
          }),
          db.vetProfile.findUnique({ where: { userId: ctx.actor.id }, select: { status: true } }),
        ]);
        if (!staff || profile?.status !== 'VERIFIED') throw forbidden();
        role = 'VET';
      } else if (ctx.actor.platformRole === 'PLATFORM_ADMIN') {
        role = 'PLATFORM_ADMIN';
      } else {
        throw forbidden();
      }
      const pet = key.chip
        ? await db.pet.findUnique({ where: { microchipNumber: key.chip } })
        : await findByMemberNo(key.member ?? '');
      await writeAudit(db, ctx, {
        actorRole: role,
        action: 'LOOKUP',
        outcome: pet && !pet.deletedAt ? 'ALLOWED' : 'DENIED',
        resourceType: 'PET',
        resourceId: pet?.id,
        petId: pet?.id,
        clinicId,
        reason: pet && !pet.deletedAt ? (key.chip ? 'microchip lookup' : 'member number lookup') : 'no match',
      });
      if (!pet || pet.deletedAt) throw notFound();
      const grant = clinicId
        ? await db.petAccessGrant.findFirst({ where: { petId: pet.id, clinicId, ...activeGrantWhere() } })
        : null;
      return {
        petId: pet.id,
        name: pet.name,
        species: pet.species,
        breed: pet.breed,
        sex: pet.sex,
        clinicHasAccess: !!grant,
      };
    },

    /** Who touched my pet's records: the owner's transparency view of the audit log. */
    async accessLog(ctx: RequestCtx, petId: string, q: { cursor?: string; limit: number }) {
      const pet = await db.pet.findUnique({ where: { id: petId }, select: custodySelect });
      await assertCustodian(db, ctx.actor, pet);
      const after = decodeCursor(IdCursor, q.cursor);
      const rows = await db.auditLog.findMany({
        where: { petId, ...(after ? { id: { lt: BigInt(after.id) } } : {}) },
        orderBy: { id: 'desc' },
        take: q.limit + 1,
      });
      const page = rows.slice(0, q.limit);
      const names = await describe(page);
      return {
        items: page.map((r) => ({
          at: r.at.toISOString(),
          action: r.action,
          outcome: r.outcome,
          resourceType: r.resourceType,
          actor: {
            role: r.actorRole,
            name: r.actorId === ctx.actor.id ? null : r.actorId ? (names.user.get(r.actorId) ?? null) : null,
          },
          clinic: r.clinicId ? (names.clinic.get(r.clinicId) ?? null) : null,
        })),
        nextCursor: rows.length > q.limit ? encodeCursor({ id: page.at(-1)!.id.toString() }) : null,
      };
    },

    /** Platform admin view. Reading the audit log is itself audited. */
    async adminAudit(
      ctx: RequestCtx,
      q: { petId?: string; actorId?: string; from?: string; to?: string; cursor?: string; limit: number },
    ) {
      const after = decodeCursor(IdCursor, q.cursor);
      const rows = await db.auditLog.findMany({
        where: {
          ...(q.petId ? { petId: q.petId } : {}),
          ...(q.actorId ? { actorId: q.actorId } : {}),
          ...(q.from || q.to
            ? { at: { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lt: new Date(q.to) } : {}) } }
            : {}),
          ...(after ? { id: { lt: BigInt(after.id) } } : {}),
        },
        orderBy: { id: 'desc' },
        take: q.limit + 1,
      });
      await writeAudit(db, ctx, {
        actorRole: 'PLATFORM_ADMIN',
        action: 'READ',
        outcome: 'ALLOWED',
        resourceType: 'AUDIT_LOG',
        petId: q.petId,
        reason: JSON.stringify({ actorId: q.actorId, from: q.from, to: q.to }),
      });
      const page = rows.slice(0, q.limit);
      return {
        items: page.map((r) => ({
          id: r.id.toString(),
          at: r.at.toISOString(),
          actorId: r.actorId,
          actorRole: r.actorRole,
          action: r.action,
          outcome: r.outcome,
          resourceType: r.resourceType,
          resourceId: r.resourceId,
          petId: r.petId,
          clinicId: r.clinicId,
          requestId: r.requestId,
          ip: r.ip,
          reason: r.reason,
          hash: r.hash,
        })),
        nextCursor: rows.length > q.limit ? encodeCursor({ id: page.at(-1)!.id.toString() }) : null,
      };
    },
  };
}
