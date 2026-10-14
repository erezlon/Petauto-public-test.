import type { Deps } from '../../deps.js';
import type { Organization } from '../../generated/prisma/client.js';
import type { OrganizationRole } from '../../generated/prisma/enums.js';
import { violatedUniqueIndex } from '../../lib/db.js';
import { AppError, conflict, forbidden, notFound } from '../../lib/errors.js';
import type { LocalizedText } from '../../lib/i18n/index.js';
import { newId } from '../../lib/ids.js';
import type { RequestCtx } from '../../lib/request-ctx.js';
import type { Actor } from '../../middleware/authenticate.js';
import { notify } from '../notifications/service.js';
import { revokeAllGrants } from '../records/grants.service.js';
import { closeOpenReportsForPets } from '../rewards/service.js';
import { AmutaNumberSchema } from './schemas.js';

type OrgDeps = Pick<Deps, 'db' | 'payments' | 'mailer' | 'logger' | 'config'>;

export const toOrgDto = (o: Organization) => ({
  id: o.id,
  name: o.name as LocalizedText,
  type: o.type,
  registrationNumber: o.registrationNumber,
  phone: o.phoneE164,
  email: o.email,
  website: o.website,
  citySlug: o.citySlug,
  status: o.status,
  createdAt: o.createdAt.toISOString(),
});

export function createOrganizationsService(deps: OrgDeps) {
  const { db } = deps;

  async function roleIn(actor: Actor, orgId: string): Promise<OrganizationRole | null> {
    const row = await db.organizationStaff.findUnique({
      where: { organizationId_userId: { organizationId: orgId, userId: actor.id } },
    });
    return row?.role ?? null;
  }

  /** Staff (or admins only) of a VERIFIED organization. */
  async function requireStaff(actor: Actor, orgId: string, adminOnly = false) {
    const org = await db.organization.findUnique({ where: { id: orgId } });
    if (!org) throw notFound();
    const role = await roleIn(actor, orgId);
    if (!role || (adminOnly && role !== 'ORG_ADMIN')) throw forbidden();
    if (org.status !== 'VERIFIED') throw new AppError(403, 'forbidden', `Organization is ${org.status}`);
    return org;
  }

  return {
    requireStaff,

    async apply(
      ctx: RequestCtx,
      body: {
        name: LocalizedText;
        type: 'AMUTA' | 'MUNICIPAL' | 'OTHER';
        registrationNumber?: string;
        phone: string;
        email: string;
        website?: string;
        citySlug?: string;
      },
    ) {
      const user = await db.user.findUniqueOrThrow({ where: { id: ctx.actor.id }, select: { emailVerified: true } });
      if (!user.emailVerified) throw new AppError(403, 'forbidden', 'Verify your e-mail address first');
      const registrationNumber =
        body.type === 'AMUTA' ? AmutaNumberSchema.parse(body.registrationNumber) : (body.registrationNumber ?? null);
      const id = newId();
      try {
        await db.$transaction([
          db.organization.create({
            data: {
              id,
              name: body.name,
              type: body.type,
              registrationNumber,
              phoneE164: body.phone,
              email: body.email,
              website: body.website ?? null,
              citySlug: body.citySlug ?? null,
            },
          }),
          db.organizationStaff.create({ data: { organizationId: id, userId: ctx.actor.id, role: 'ORG_ADMIN' } }),
        ]);
      } catch (err) {
        if (violatedUniqueIndex(err) === 'Organization_registrationNumber_key')
          throw conflict('conflict', 'This registration number is already registered');
        throw err;
      }
      return toOrgDto(await db.organization.findUniqueOrThrow({ where: { id } }));
    },

    /** Verified organizations are public; others only to their own staff. */
    async get(actor: Actor | undefined, orgId: string) {
      const org = await db.organization.findUnique({ where: { id: orgId } });
      if (!org) throw notFound();
      if (org.status !== 'VERIFIED' && !(actor && (await roleIn(actor, orgId)))) throw notFound();
      return toOrgDto(org);
    },

    async mine(actor: Actor) {
      const rows = await db.organizationStaff.findMany({
        where: { userId: actor.id },
        include: { organization: true },
        orderBy: { createdAt: 'asc' },
      });
      return rows.map((r) => ({ organization: toOrgDto(r.organization), role: r.role }));
    },

    async listStaff(actor: Actor, orgId: string) {
      await requireStaff(actor, orgId);
      const rows = await db.organizationStaff.findMany({
        where: { organizationId: orgId },
        include: { user: true },
        orderBy: { createdAt: 'asc' },
      });
      return rows.map((r) => ({
        userId: r.userId,
        firstName: r.user.firstName,
        lastName: r.user.lastName,
        email: r.user.email,
        role: r.role,
        since: r.createdAt.toISOString(),
      }));
    },

    async addStaff(actor: Actor, orgId: string, email: string, role: OrganizationRole) {
      await requireStaff(actor, orgId, true);
      const user = await db.user.findUnique({ where: { email } });
      if (!user || user.status !== 'ACTIVE') throw notFound();
      try {
        await db.organizationStaff.create({ data: { organizationId: orgId, userId: user.id, role } });
      } catch (err) {
        if (violatedUniqueIndex(err) !== null) throw conflict('conflict', 'Already a member');
        throw err;
      }
      return (await this.listStaff(actor, orgId)).find((s) => s.userId === user.id)!;
    },

    async removeStaff(actor: Actor, orgId: string, userId: string) {
      await requireStaff(actor, orgId, true);
      const target = await db.organizationStaff.findUnique({
        where: { organizationId_userId: { organizationId: orgId, userId } },
      });
      if (!target) throw notFound();
      if (
        target.role === 'ORG_ADMIN' &&
        (await db.organizationStaff.count({ where: { organizationId: orgId, role: 'ORG_ADMIN' } })) <= 1
      ) {
        throw new AppError(409, 'conflict', 'An organization must keep at least one admin');
      }
      await db.organizationStaff.delete({ where: { organizationId_userId: { organizationId: orgId, userId } } });
    },

    /**
     * Hands a pet to its adopter. Custody moves to the adopter, clinic access
     * is revoked (the new owner decides who sees records), and an active
     * sponsorship ends: its membership runs to the end of the paid period
     * without renewing (decision Q-S5), or is cancelled if never activated.
     */
    async adopt(ctx: RequestCtx, orgId: string, petId: string, adopterEmail: string) {
      const org = await requireStaff(ctx.actor, orgId, true);
      const pet = await db.pet.findUnique({ where: { id: petId } });
      if (!pet || pet.organizationId !== orgId || pet.deletedAt) throw notFound();
      const adopter = await db.user.findUnique({ where: { email: adopterEmail } });
      if (!adopter || adopter.status !== 'ACTIVE') throw notFound();
      const sponsorship = await db.sponsorship.findFirst({
        where: { petId, status: 'ACTIVE' },
        include: { membership: true },
      });

      await db.$transaction(async (tx) => {
        const { count } = await tx.pet.updateMany({
          where: { id: petId, organizationId: orgId },
          data: { ownerId: adopter.id, organizationId: null, listedForSponsorship: false },
        });
        if (count !== 1) throw conflict('conflict', 'Pet changed concurrently');
        if (sponsorship) {
          await tx.sponsorship.update({
            where: { id: sponsorship.id },
            data: { status: 'ADOPTED', endedAt: new Date() },
          });
          await tx.membership.update({
            where: { id: sponsorship.membershipId },
            data:
              sponsorship.membership.status === 'PENDING' ? { status: 'CANCELLED', renews: false } : { renews: false },
          });
        }
      });
      await revokeAllGrants(db, [petId], 'adopted: custody transferred');
      await closeOpenReportsForPets(deps, [petId]);
      const data = { petId, petName: pet.name, organizationName: org.name as LocalizedText };
      await notify(deps, adopter.id, 'PET_ADOPTED', data);
      if (sponsorship) await notify(deps, sponsorship.sponsorUserId, 'PET_ADOPTED', data);
      return { petId, ownerId: adopter.id };
    },

    async adminList(status: Organization['status']) {
      const rows = await db.organization.findMany({ where: { status }, orderBy: { createdAt: 'asc' }, take: 200 });
      return rows.map(toOrgDto);
    },

    async adminReview(ctx: RequestCtx, orgId: string, decision: 'VERIFIED' | 'REJECTED' | 'SUSPENDED') {
      const org = await db.organization.findUnique({ where: { id: orgId } });
      if (!org) throw notFound();
      const updated = await db.organization.update({
        where: { id: orgId },
        data: { status: decision, reviewedById: ctx.actor.id, reviewedAt: new Date() },
      });
      // A suspended organization's pets leave the public sponsorship listing.
      if (decision !== 'VERIFIED')
        await db.pet.updateMany({ where: { organizationId: orgId }, data: { listedForSponsorship: false } });
      return toOrgDto(updated);
    },
  };
}
