import { z } from 'zod';
import type { Deps } from '../../deps.js';
import type { Membership, MembershipPlan, Prisma } from '../../generated/prisma/client.js';
import { violatedUniqueIndex } from '../../lib/db.js';
import { AppError, conflict, notFound } from '../../lib/errors.js';
import type { LocalizedText } from '../../lib/i18n/index.js';
import { newId } from '../../lib/ids.js';
import type { RequestCtx } from '../../lib/request-ctx.js';
import type { Actor } from '../../middleware/authenticate.js';
import { notify } from '../notifications/service.js';
import { assertCustodian, custodianUserIds, isCustodian } from '../pets/custody.js';
import { insuranceProviderFor, type InsuranceProvider } from './insurance/provider.js';
import { COVERAGE_DISCLAIMER, eligibility, estimateCoverage, quotePrice } from './pricing.js';
import type { CoverageCheckBody, CreatePlanBody, UpdatePlanBody } from './schemas.js';

type MembershipDeps = Pick<Deps, 'db' | 'storage' | 'mailer' | 'logger' | 'config'> & {
  insurers?: Record<string, InsuranceProvider>;
};

const planInclude = { rules: { orderBy: { serviceCategory: 'asc' } } } satisfies Prisma.MembershipPlanInclude;
type PlanRow = Prisma.MembershipPlanGetPayload<{ include: typeof planInclude }>;
const money = (amountAgorot: number) => ({ amountAgorot, currency: 'ILS' as const });
const LIVE = ['PENDING', 'ACTIVE'] as const;

export function createMembershipService(deps: MembershipDeps) {
  const { db, storage } = deps;
  const insurer = (plan: Pick<MembershipPlan, 'partnerCode'>) => insuranceProviderFor(plan.partnerCode, deps.insurers);

  const pricingRules = (planId: string) =>
    db.pricingRule.findMany({ where: { active: true, OR: [{ planId: null }, { planId }] } });

  async function planDto(p: PlanRow) {
    const discounts = (
      await db.pricingRule.findMany({
        where: { active: true, OR: [{ planId: null }, { planId: p.id }] },
        orderBy: { fromCount: 'asc' },
      })
    ).map(({ fromCount, discountPercent }) => ({ fromCount, discountPercent }));
    return {
      id: p.id,
      code: p.code,
      name: p.name as LocalizedText,
      description: (p.description as LocalizedText | null) ?? null,
      price: money(p.priceAgorot),
      interval: p.interval,
      species: p.species,
      maxEntryAgeMonths: p.maxEntryAgeMonths,
      insured: p.partnerCode !== null,
      active: p.active,
      coverage: p.rules.map((r) => ({
        serviceCategory: r.serviceCategory,
        coveragePercent: r.coveragePercent,
        perVisitDeductible: money(r.perVisitDeductibleAgorot),
        annualCap: r.annualCapAgorot === null ? null : money(r.annualCapAgorot),
        waitingPeriodDays: r.waitingPeriodDays,
        excludesPreexisting: r.excludesPreexisting,
      })),
      multiPetDiscounts: discounts,
    };
  }

  const membershipInclude = { plan: true, sponsorship: { select: { id: true } } } satisfies Prisma.MembershipInclude;
  const membershipDto = (m: Membership & { plan: MembershipPlan; sponsorship: { id: string } | null }) => ({
    id: m.id,
    petId: m.petId,
    plan: { id: m.plan.id, code: m.plan.code, name: m.plan.name as LocalizedText },
    payerUserId: m.payerUserId,
    sponsored: m.sponsorship !== null,
    status: m.status,
    basePrice: money(m.basePriceAgorot),
    discountPercent: m.discountPercent,
    price: money(m.priceAgorot),
    interval: m.plan.interval,
    startsAt: m.startsAt?.toISOString() ?? null,
    endsAt: m.endsAt?.toISOString() ?? null,
    renews: m.renews,
    insured: m.plan.partnerCode !== null,
    externalPolicyRef: m.externalPolicyRef,
    createdAt: m.createdAt.toISOString(),
  });

  const liveCountForPayer = (payerUserId: string, tx: Prisma.TransactionClient | Deps['db'] = db) =>
    tx.membership.count({ where: { payerUserId, status: { in: [...LIVE] } } });

  async function activePlan(planId: string) {
    const plan = await db.membershipPlan.findUnique({ where: { id: planId }, include: planInclude });
    if (!plan || !plan.active) throw notFound();
    return plan;
  }

  /**
   * Creates a PENDING membership priced for this payer and asks the plan's
   * insurance partner to bind it. Shared by owners enrolling their pets and
   * sponsors paying for a homeless pet.
   */
  async function createMembership(
    tx: Prisma.TransactionClient,
    plan: PlanRow,
    pet: { id: string; species: string; dateOfBirth: Date | null },
    payerUserId: string,
  ) {
    const check = eligibility({ plan, pet, today: new Date() });
    if (!check.eligible) throw new AppError(409, 'conflict', check.reason);
    // Serialize enrollments per payer so two at once can't both get the same position.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`membership-payer:${payerUserId}`}))`;
    const quote = quotePrice(
      plan.priceAgorot,
      (await liveCountForPayer(payerUserId, tx)) + 1,
      plan.id,
      await pricingRules(plan.id),
    );
    const id = newId();
    try {
      await tx.membership.create({
        data: {
          id,
          petId: pet.id,
          planId: plan.id,
          payerUserId,
          basePriceAgorot: quote.basePriceAgorot,
          discountPercent: quote.discountPercent,
          priceAgorot: quote.priceAgorot,
          partnerCode: plan.partnerCode,
        },
      });
    } catch (err) {
      if (violatedUniqueIndex(err) === 'Membership_one_live_per_pet')
        throw conflict('conflict', 'This pet already has a membership');
      throw err;
    }
    return id;
  }

  /** After commit: partner binding is asynchronous and must not hold the transaction. */
  async function requestBinding(membershipId: string) {
    const m = await db.membership.findUniqueOrThrow({
      where: { id: membershipId },
      include: { plan: true, pet: true, payer: true },
    });
    if (!m.plan.partnerCode) return;
    const result = await insurer(m.plan).requestBinding({
      membershipId,
      planCode: m.plan.code,
      petId: m.petId,
      species: m.pet.species,
      payerEmail: m.payer.email,
    });
    if (result.externalPolicyRef)
      await db.membership.update({
        where: { id: membershipId },
        data: { externalPolicyRef: result.externalPolicyRef },
      });
  }

  async function endSponsorshipFor(tx: Prisma.TransactionClient, membershipId: string, status: 'ENDED' | 'ADOPTED') {
    await tx.sponsorship.updateMany({
      where: { membershipId, status: 'ACTIVE' },
      data: { status, endedAt: new Date() },
    });
  }

  /** Cancels now if never activated; otherwise stops renewal at the end of the paid period. */
  async function stopMembership(tx: Prisma.TransactionClient, m: Membership) {
    if (m.status === 'PENDING')
      await tx.membership.update({ where: { id: m.id }, data: { status: 'CANCELLED', renews: false } });
    else if (m.status === 'ACTIVE') await tx.membership.update({ where: { id: m.id }, data: { renews: false } });
  }

  return {
    async listPlans(species?: string) {
      const plans = await db.membershipPlan.findMany({
        where: {
          active: true,
          ...(species ? { OR: [{ species: { isEmpty: true } }, { species: { has: species as never } }] } : {}),
        },
        include: planInclude,
        orderBy: { priceAgorot: 'asc' },
      });
      return Promise.all(plans.map(planDto));
    },

    async getPlan(planId: string) {
      const plan = await db.membershipPlan.findUnique({ where: { id: planId }, include: planInclude });
      if (!plan) throw notFound();
      return planDto(plan);
    },

    /** Prices for the given pets as if the actor enrolled them now, in order. */
    async quote(ctx: RequestCtx, planId: string, petIds: string[]) {
      const plan = await activePlan(planId);
      const rules = await pricingRules(plan.id);
      const existing = await liveCountForPayer(ctx.actor.id);
      const pets = await db.pet.findMany({ where: { id: { in: petIds }, deletedAt: null } });
      const byId = new Map(pets.map((p) => [p.id, p]));
      let position = existing;
      const lines = [];
      for (const petId of petIds) {
        const pet = byId.get(petId);
        const visible = pet && ((await isCustodian(db, ctx.actor.id, pet)) || pet.listedForSponsorship);
        if (!pet || !visible) throw notFound();
        const check = eligibility({ plan, pet, today: new Date() });
        if (!check.eligible) {
          lines.push({
            petId,
            eligible: false,
            reason: check.reason,
            position: null,
            basePrice: money(plan.priceAgorot),
            discountPercent: 0,
            price: null,
          });
          continue;
        }
        position += 1;
        const q = quotePrice(plan.priceAgorot, position, plan.id, rules);
        lines.push({
          petId,
          eligible: true,
          reason: null,
          position,
          basePrice: money(q.basePriceAgorot),
          discountPercent: q.discountPercent,
          price: money(q.priceAgorot),
        });
      }
      const total = lines.reduce((sum, l) => sum + (l.price?.amountAgorot ?? 0), 0);
      return {
        plan: { id: plan.id, code: plan.code, interval: plan.interval },
        existingMemberships: existing,
        lines,
        total: money(total),
      };
    },

    async coverageCheck(body: z.infer<typeof CoverageCheckBody>) {
      const plan = await db.membershipPlan.findUnique({ where: { id: body.planId }, include: planInclude });
      if (!plan) throw notFound();
      let category = body.serviceCategory as string | undefined;
      if (body.serviceCode) {
        const service = await db.service.findUnique({ where: { code: body.serviceCode } });
        if (!service) throw notFound();
        category = service.category;
      }
      const today = new Date().toISOString().slice(0, 10);
      const estimate = estimateCoverage({
        rule: plan.rules.find((r) => r.serviceCategory === category),
        amountAgorot: body.amountAgorot,
        membershipStart: new Date(`${body.membershipStartDate ?? today}T00:00:00Z`),
        visitDate: new Date(`${body.visitDate ?? today}T00:00:00Z`),
      });
      return {
        covered: estimate.covered,
        reason: estimate.reason,
        planPays: money(estimate.planPaysAgorot),
        ownerPays: money(estimate.ownerPaysAgorot),
        notes: estimate.notes,
        disclaimer: COVERAGE_DISCLAIMER,
      };
    },

    async enroll(ctx: RequestCtx, petId: string, planId: string) {
      const pet = await db.pet.findUnique({ where: { id: petId } });
      await assertCustodian(db, ctx.actor, pet);
      const plan = await activePlan(planId);
      const id = await db.$transaction((tx) => createMembership(tx, plan, pet!, ctx.actor.id));
      await requestBinding(id);
      return membershipDto(await db.membership.findUniqueOrThrow({ where: { id }, include: membershipInclude }));
    },

    async listForPet(ctx: RequestCtx, petId: string) {
      const pet = await db.pet.findUnique({ where: { id: petId } });
      await assertCustodian(db, ctx.actor, pet);
      const rows = await db.membership.findMany({
        where: { petId },
        include: membershipInclude,
        orderBy: { createdAt: 'desc' },
      });
      return rows.map(membershipDto);
    },

    async mine(actor: Actor) {
      const rows = await db.membership.findMany({
        where: { payerUserId: actor.id },
        include: membershipInclude,
        orderBy: { createdAt: 'desc' },
      });
      return rows.map(membershipDto);
    },

    /** The payer or the pet's custodian can stop a membership. */
    async cancel(ctx: RequestCtx, membershipId: string) {
      const m = await db.membership.findUnique({ where: { id: membershipId }, include: { pet: true, plan: true } });
      if (!m) throw notFound();
      if (m.payerUserId !== ctx.actor.id && !(await isCustodian(db, ctx.actor.id, m.pet))) throw notFound();
      if (m.status !== 'PENDING' && m.status !== 'ACTIVE') throw conflict('conflict', `Membership is ${m.status}`);
      await db.$transaction(async (tx) => {
        await stopMembership(tx, m);
        await endSponsorshipFor(tx, m.id, 'ENDED');
      });
      if (m.externalPolicyRef && m.status === 'PENDING') await insurer(m.plan).cancelPolicy(m.externalPolicyRef);
      return membershipDto(
        await db.membership.findUniqueOrThrow({ where: { id: membershipId }, include: membershipInclude }),
      );
    },

    // ── Sponsorship (verified organizations' homeless pets) ────────────────

    async sponsorable(q: { species?: string; citySlug?: string; limit: number }) {
      const pets = await db.pet.findMany({
        where: {
          listedForSponsorship: true,
          deletedAt: null,
          organization: { status: 'VERIFIED', ...(q.citySlug ? { citySlug: q.citySlug } : {}) },
          ...(q.species ? { species: q.species as never } : {}),
          sponsorships: { none: { status: 'ACTIVE' } },
          memberships: { none: { status: { in: [...LIVE] } } },
        },
        include: { organization: true },
        orderBy: { createdAt: 'asc' },
        take: q.limit,
      });
      return Promise.all(
        pets.map(async (p) => ({
          petId: p.id,
          name: p.name,
          species: p.species,
          breed: p.breed,
          sex: p.sex,
          dateOfBirth: p.dateOfBirth?.toISOString().slice(0, 10) ?? null,
          photoUrl: p.photoKey ? await storage.presignDownload(p.photoKey, 300) : null,
          organization: {
            id: p.organization!.id,
            name: p.organization!.name as LocalizedText,
            citySlug: p.organization!.citySlug,
          },
        })),
      );
    },

    /** A sponsorship buys the pet a membership, with the sponsor as payer (Q-S2). One active sponsor per pet (Q-S3). */
    async sponsor(ctx: RequestCtx, petId: string, planId: string) {
      const user = await db.user.findUniqueOrThrow({ where: { id: ctx.actor.id }, select: { emailVerified: true } });
      if (!user.emailVerified) throw new AppError(403, 'forbidden', 'Verify your e-mail address before sponsoring');
      const pet = await db.pet.findUnique({ where: { id: petId }, include: { organization: true } });
      if (!pet || pet.deletedAt || !pet.listedForSponsorship || pet.organization?.status !== 'VERIFIED')
        throw notFound();
      const plan = await activePlan(planId);
      const sponsorshipId = newId();
      let membershipId: string;
      try {
        membershipId = await db.$transaction(async (tx) => {
          const mId = await createMembership(tx, plan, pet, ctx.actor.id);
          await tx.sponsorship.create({
            data: {
              id: sponsorshipId,
              petId,
              sponsorUserId: ctx.actor.id,
              organizationId: pet.organizationId!,
              membershipId: mId,
            },
          });
          return mId;
        });
      } catch (err) {
        if (violatedUniqueIndex(err) === 'Sponsorship_one_active_per_pet')
          throw conflict('conflict', 'This pet already has a sponsor');
        throw err;
      }
      await requestBinding(membershipId);
      for (const userId of await custodianUserIds(db, pet)) {
        await notify(deps, userId, 'SPONSORSHIP_STARTED', {
          petId,
          petName: pet.name,
          organizationName: pet.organization.name as LocalizedText,
        });
      }
      return this.sponsorshipDto(sponsorshipId);
    },

    async sponsorshipDto(id: string) {
      const s = await db.sponsorship.findUniqueOrThrow({
        where: { id },
        include: { pet: { select: { name: true } }, organization: true, membership: { include: membershipInclude } },
      });
      return {
        id: s.id,
        petId: s.petId,
        petName: s.pet.name,
        organization: { id: s.organization.id, name: s.organization.name as LocalizedText },
        status: s.status,
        membership: membershipDto(s.membership),
        startedAt: s.startedAt.toISOString(),
        endedAt: s.endedAt?.toISOString() ?? null,
      };
    },

    async mySponsorships(actor: Actor) {
      const rows = await db.sponsorship.findMany({
        where: { sponsorUserId: actor.id },
        select: { id: true },
        orderBy: { startedAt: 'desc' },
      });
      return Promise.all(rows.map((r) => this.sponsorshipDto(r.id)));
    },

    async endSponsorship(ctx: RequestCtx, sponsorshipId: string) {
      const s = await db.sponsorship.findUnique({ where: { id: sponsorshipId }, include: { membership: true } });
      if (!s || s.sponsorUserId !== ctx.actor.id) throw notFound();
      if (s.status !== 'ACTIVE') throw conflict('conflict', `Sponsorship is ${s.status}`);
      await db.$transaction(async (tx) => {
        await endSponsorshipFor(tx, s.membershipId, 'ENDED');
        await stopMembership(tx, s.membership);
      });
      return this.sponsorshipDto(sponsorshipId);
    },

    // ── Admin ──────────────────────────────────────────────────────────────

    async adminCreatePlan(body: z.infer<typeof CreatePlanBody>) {
      const id = newId();
      try {
        await db.membershipPlan.create({
          data: {
            id,
            code: body.code,
            name: body.name,
            description: body.description ?? undefined,
            priceAgorot: body.priceAgorot,
            interval: body.interval,
            species: body.species,
            maxEntryAgeMonths: body.maxEntryAgeMonths ?? null,
            partnerCode: body.partnerCode ?? null,
            rules: { create: body.coverage.map((r) => ({ id: newId(), ...r })) },
          },
        });
      } catch (err) {
        if (violatedUniqueIndex(err) === 'MembershipPlan_code_key')
          throw conflict('conflict', 'Plan code already exists');
        throw err;
      }
      return this.getPlan(id);
    },

    async adminUpdatePlan(planId: string, patch: z.infer<typeof UpdatePlanBody>) {
      const { description, ...rest } = patch;
      const { count } = await db.membershipPlan.updateMany({
        where: { id: planId },
        data: { ...rest, ...(description !== undefined ? { description: description ?? undefined } : {}) },
      });
      if (count === 0) throw notFound();
      return this.getPlan(planId);
    },

    async adminSetPricingRules(rules: { fromCount: number; discountPercent: number }[]) {
      await db.$transaction([
        db.pricingRule.deleteMany({ where: { planId: null } }),
        db.pricingRule.createMany({ data: rules.map((r) => ({ id: newId(), planId: null, ...r })) }),
      ]);
      return (await db.pricingRule.findMany({ where: { planId: null }, orderBy: { fromCount: 'asc' } })).map(
        ({ fromCount, discountPercent }) => ({ fromCount, discountPercent }),
      );
    },

    /**
     * Pilot only: billing isn't built (pending F1/F4), so memberships stay
     * PENDING. An admin can activate one for a period.
     */
    async adminActivate(membershipId: string) {
      const m = await db.membership.findUnique({ where: { id: membershipId }, include: { plan: true } });
      if (!m) throw notFound();
      if (m.status !== 'PENDING') throw conflict('conflict', `Membership is ${m.status}`);
      const startsAt = new Date();
      const endsAt = new Date(startsAt);
      if (m.plan.interval === 'MONTH') endsAt.setUTCMonth(endsAt.getUTCMonth() + 1);
      else endsAt.setUTCFullYear(endsAt.getUTCFullYear() + 1);
      await db.membership.update({ where: { id: membershipId }, data: { status: 'ACTIVE', startsAt, endsAt } });
      return membershipDto(
        await db.membership.findUniqueOrThrow({ where: { id: membershipId }, include: membershipInclude }),
      );
    },
  };
}

/**
 * Job: memberships whose paid period ended lapse. (Renewal needs billing,
 * which is deferred, so every ended period lapses for now.)
 */
export async function lapseEndedMemberships(db: Deps['db']) {
  const ended = await db.membership.findMany({
    where: { status: 'ACTIVE', endsAt: { lte: new Date() } },
    select: { id: true },
  });
  for (const m of ended) {
    await db.$transaction([
      db.membership.updateMany({ where: { id: m.id, status: 'ACTIVE' }, data: { status: 'LAPSED' } }),
      db.sponsorship.updateMany({
        where: { membershipId: m.id, status: 'ACTIVE' },
        data: { status: 'ENDED', endedAt: new Date() },
      }),
    ]);
  }
  return { lapsed: ended.length };
}
