import { z } from 'zod';
import type { Deps } from '../../deps.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { violatedUniqueIndex } from '../../lib/db.js';
import { AppError, conflict, forbidden, notFound } from '../../lib/errors.js';
import { newId } from '../../lib/ids.js';
import type { RequestCtx } from '../../lib/request-ctx.js';
import { notify } from '../notifications/service.js';
import { assertCustodian } from '../pets/custody.js';
import { closeReport, executeRefund, moveReward } from './money.js';
import { createRewardsRepository } from './repository.js';
import type { CreateReportBody } from './schemas.js';

type RewardsDeps = Pick<Deps, 'db' | 'payments' | 'storage' | 'mailer' | 'logger' | 'config'>;

const reportInclude = {
  pet: { select: { name: true, species: true, breed: true, sex: true, photoKey: true } },
  reward: true,
  _count: { select: { claims: true } },
} satisfies Prisma.LostPetReportInclude;
type ReportRow = Prisma.LostPetReportGetPayload<{ include: typeof reportInclude }>;

const money = (amountAgorot: number) => ({ amountAgorot, currency: 'ILS' as const });
const PUBLIC_REWARD_STATUSES = new Set(['HELD', 'RELEASE_PENDING', 'RELEASED', 'DISPUTED']);

export function createRewardsService(deps: RewardsDeps) {
  const { db, payments, storage, config } = deps;
  const repo = createRewardsRepository(db);

  async function publicDto(r: ReportRow, approximate: { lat: number; lng: number }) {
    return {
      id: r.id,
      status: r.status,
      pet: {
        name: r.pet.name,
        species: r.pet.species,
        breed: r.pet.breed,
        sex: r.pet.sex,
        photoUrl: r.pet.photoKey ? await storage.presignDownload(r.pet.photoKey, 300) : null,
      },
      lastSeenAt: r.lastSeenAt.toISOString(),
      approximateLocation: approximate,
      description: r.description,
      reward: r.reward && PUBLIC_REWARD_STATUSES.has(r.reward.status) ? money(r.reward.amountAgorot) : null,
      expiresAt: r.expiresAt.toISOString(),
      createdAt: r.createdAt.toISOString(),
    };
  }

  async function ownerDto(r: ReportRow) {
    const loc = (await repo.locations([r.id])).get(r.id)!;
    return {
      ...(await publicDto(r, loc.approximate)),
      petId: r.petId,
      exactLocation: loc.exact,
      reward: r.reward ? money(r.reward.amountAgorot) : null,
      rewardStatus: r.reward?.status ?? null,
      rewardId: r.reward?.id ?? null,
      releaseEligibleAt: r.reward?.releaseEligibleAt?.toISOString() ?? null,
      claimsCount: r._count.claims,
    };
  }

  async function ownedReport(ctx: RequestCtx, reportId: string) {
    const report = await db.lostPetReport.findUnique({ where: { id: reportId }, include: reportInclude });
    if (!report || report.ownerId !== ctx.actor.id) throw notFound();
    return report;
  }

  async function requireVerifiedEmail(userId: string, purpose: string) {
    const user = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { emailVerified: true } });
    if (!user.emailVerified) throw new AppError(403, 'forbidden', `Verify your e-mail address before ${purpose}`);
  }

  return {
    async createReport(ctx: RequestCtx, body: z.infer<typeof CreateReportBody>) {
      const pet = await db.pet.findUnique({
        where: { id: body.petId },
        select: { ownerId: true, organizationId: true, deletedAt: true, name: true },
      });
      await assertCustodian(db, ctx.actor, pet);
      if (body.rewardAgorot) await requireVerifiedEmail(ctx.actor.id, 'offering a reward');
      const id = newId();
      const rewardId = body.rewardAgorot ? newId() : null;
      try {
        await db.$transaction(async (tx) => {
          await repo.insertReport(tx, {
            id,
            petId: body.petId,
            ownerId: ctx.actor.id,
            lastSeenAt: new Date(body.lastSeenAt),
            location: body.location,
            description: body.description ?? null,
            expiresAt: new Date(Date.now() + body.expiresInDays * 86_400_000),
          });
          if (rewardId) {
            await tx.reward.create({
              data: { id: rewardId, reportId: id, amountAgorot: body.rewardAgorot!, provider: payments.name },
            });
          }
        });
      } catch (err) {
        if (violatedUniqueIndex(err) === 'LostPetReport_one_open')
          throw conflict('conflict', 'This pet already has an open report');
        throw err;
      }
      let payment: { provider: 'stripe' | 'fake'; clientSecret: string } | null = null;
      if (rewardId) {
        // If this call fails the report stays open without a reward; the owner can cancel and retry.
        const created = await payments.createPayment({
          amountAgorot: body.rewardAgorot!,
          currency: 'ILS',
          description: `PetAuto reward for finding ${pet!.name}`,
          metadata: { rewardId, reportId: id },
          idempotencyKey: `reward:${rewardId}:payment`,
        });
        await db.reward.update({ where: { id: rewardId }, data: { paymentId: created.paymentId } });
        payment = { provider: payments.name, clientSecret: created.clientSecret };
      }
      return {
        report: await ownerDto(await db.lostPetReport.findUniqueOrThrow({ where: { id }, include: reportInclude })),
        payment,
      };
    },

    async near(q: { lat: number; lng: number; radiusKm: number; limit: number }) {
      const rows = await repo.nearOpen({ lat: q.lat, lng: q.lng }, q.radiusKm * 1000, q.limit);
      const ids = rows.map((r) => r.id);
      const [reports, locs] = await Promise.all([
        db.lostPetReport.findMany({ where: { id: { in: ids } }, include: reportInclude }),
        repo.locations(ids),
      ]);
      const byId = new Map(reports.map((r) => [r.id, r]));
      return Promise.all(
        rows.map(async (row) => ({
          ...(await publicDto(byId.get(row.id)!, locs.get(row.id)!.approximate)),
          distanceMeters: Math.round(row.distance / 100) * 100,
        })),
      );
    },

    /** Owners get the full view; everyone else the public one (open reports only). */
    async get(actor: RequestCtx['actor'] | undefined, reportId: string) {
      const report = await db.lostPetReport.findUnique({ where: { id: reportId }, include: reportInclude });
      if (!report) throw notFound();
      if (actor && report.ownerId === actor.id) return ownerDto(report);
      if (report.status !== 'OPEN') throw notFound();
      return publicDto(report, (await repo.locations([reportId])).get(reportId)!.approximate);
    },

    async mine(ctx: RequestCtx) {
      const rows = await db.lostPetReport.findMany({
        where: { ownerId: ctx.actor.id },
        include: reportInclude,
        orderBy: { createdAt: 'desc' },
        take: 100,
      });
      return Promise.all(rows.map(ownerDto));
    },

    async cancel(ctx: RequestCtx, reportId: string) {
      const report = await ownedReport(ctx, reportId);
      if (report.status !== 'OPEN') throw conflict('conflict', `Report is ${report.status}`);
      await closeReport(deps, reportId, 'CLOSED', ctx.actor.id);
      return ownerDto(await db.lostPetReport.findUniqueOrThrow({ where: { id: reportId }, include: reportInclude }));
    },

    async submitClaim(ctx: RequestCtx, reportId: string, body: { message: string; contactPhone?: string }) {
      const report = await db.lostPetReport.findUnique({
        where: { id: reportId },
        include: { pet: { select: { name: true } } },
      });
      if (!report || report.status !== 'OPEN') throw notFound();
      if (report.ownerId === ctx.actor.id) throw forbidden();
      await requireVerifiedEmail(ctx.actor.id, 'claiming a reward');
      const id = newId();
      try {
        await db.finderClaim.create({
          data: {
            id,
            reportId,
            finderId: ctx.actor.id,
            message: body.message,
            contactPhone: body.contactPhone ?? null,
          },
        });
      } catch (err) {
        if (violatedUniqueIndex(err) === 'FinderClaim_reportId_finderId_key')
          throw conflict('conflict', 'You already submitted a claim for this report');
        throw err;
      }
      await notify(deps, report.ownerId, 'REWARD_CLAIM_RECEIVED', { reportId, claimId: id, petName: report.pet.name });
      return claimDto(
        await db.finderClaim.findUniqueOrThrow({ where: { id }, include: { finder: { select: { firstName: true } } } }),
        false,
      );
    },

    async listClaims(ctx: RequestCtx, reportId: string) {
      await ownedReport(ctx, reportId);
      const rows = await db.finderClaim.findMany({
        where: { reportId },
        include: { finder: { select: { firstName: true } } },
        orderBy: { createdAt: 'asc' },
      });
      return rows.map((c) => claimDto(c, true));
    },

    /**
     * The owner confirms this finder returned the pet. Closes the report and,
     * if the reward is held, schedules its release after the cool-off window.
     */
    async acceptClaim(ctx: RequestCtx, reportId: string, claimId: string) {
      const report = await ownedReport(ctx, reportId);
      if (report.status !== 'OPEN') throw conflict('conflict', `Report is ${report.status}`);
      const claim = await db.finderClaim.findUnique({ where: { id: claimId } });
      if (!claim || claim.reportId !== reportId) throw notFound();
      if (claim.status !== 'SUBMITTED') throw conflict('conflict', `Claim is ${claim.status}`);
      const reward = report.reward;
      await db.$transaction(async (tx) => {
        const { count } = await tx.lostPetReport.updateMany({
          where: { id: reportId, status: 'OPEN' },
          data: { status: 'FOUND', closedAt: new Date() },
        });
        if (count !== 1) throw conflict('conflict', 'Report changed concurrently');
        await tx.finderClaim.update({ where: { id: claimId }, data: { status: 'ACCEPTED', decidedAt: new Date() } });
        await tx.finderClaim.updateMany({
          where: { reportId, status: 'SUBMITTED' },
          data: { status: 'REJECTED', decidedAt: new Date() },
        });
        if (reward?.status === 'HELD') {
          await moveReward(tx, reward, 'CLAIM_ACCEPTED', {
            actorId: ctx.actor.id,
            detail: claimId,
            data: {
              awardedClaimId: claimId,
              releaseEligibleAt: new Date(Date.now() + config.REWARD_COOL_OFF_HOURS * 3600_000),
            },
          });
        } else if (reward?.status === 'AWAITING_PAYMENT') {
          await moveReward(tx, reward, 'CANCELLED_UNFUNDED', {
            actorId: ctx.actor.id,
            detail: 'pet found before payment completed',
          });
        }
      });
      if (reward?.status === 'AWAITING_PAYMENT' && reward.paymentId)
        await payments.cancelPayment({ paymentId: reward.paymentId });
      await notify(deps, claim.finderId, 'REWARD_CLAIM_ACCEPTED', {
        reportId,
        claimId,
        petName: report.pet.name,
        ...(reward?.status === 'HELD' ? { amountAgorot: reward.amountAgorot, currency: 'ILS' } : {}),
      });
      return ownerDto(await db.lostPetReport.findUniqueOrThrow({ where: { id: reportId }, include: reportInclude }));
    },

    async rejectClaim(ctx: RequestCtx, reportId: string, claimId: string) {
      await ownedReport(ctx, reportId);
      const { count } = await db.finderClaim.updateMany({
        where: { id: claimId, reportId, status: 'SUBMITTED' },
        data: { status: 'REJECTED', decidedAt: new Date() },
      });
      if (count === 0) throw notFound();
    },

    async withdrawClaim(ctx: RequestCtx, reportId: string, claimId: string) {
      const { count } = await db.finderClaim.updateMany({
        where: { id: claimId, reportId, finderId: ctx.actor.id, status: 'SUBMITTED' },
        data: { status: 'WITHDRAWN', decidedAt: new Date() },
      });
      if (count === 0) throw notFound();
    },

    async myClaims(ctx: RequestCtx) {
      const rows = await db.finderClaim.findMany({
        where: { finderId: ctx.actor.id },
        include: {
          finder: { select: { firstName: true } },
          report: { include: { pet: { select: { name: true, species: true } }, reward: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      });
      return rows.map((c) => {
        const mine = c.report.reward?.awardedClaimId === c.id;
        return {
          ...claimDto(c, false),
          pet: c.report.pet,
          reward: c.report.reward ? money(c.report.reward.amountAgorot) : null,
          rewardStatus: mine ? (c.report.reward?.status ?? null) : null,
        };
      });
    },

    /** The owner, or anyone who claimed, can freeze a reward that hasn't moved yet. */
    async openDispute(ctx: RequestCtx, rewardId: string, reason: string) {
      const reward = await db.reward.findUnique({
        where: { id: rewardId },
        include: { report: { include: { claims: true } } },
      });
      if (!reward) throw notFound();
      const isOwner = reward.report.ownerId === ctx.actor.id;
      const isClaimant = reward.report.claims.some((c) => c.finderId === ctx.actor.id);
      if (!isOwner && !isClaimant) throw notFound();
      if (reward.status !== 'HELD' && reward.status !== 'RELEASE_PENDING')
        throw conflict('conflict', `Reward is ${reward.status}`);
      const id = newId();
      try {
        await db.$transaction(async (tx) => {
          await tx.rewardDispute.create({ data: { id, rewardId, openedById: ctx.actor.id, reason } });
          await moveReward(tx, reward, 'DISPUTE_OPENED', { actorId: ctx.actor.id, detail: id });
        });
      } catch (err) {
        if (violatedUniqueIndex(err) === 'RewardDispute_one_open')
          throw conflict('conflict', 'A dispute is already open');
        throw err;
      }
      const parties = new Set([reward.report.ownerId, ...reward.report.claims.map((c) => c.finderId)]);
      parties.delete(ctx.actor.id);
      for (const userId of parties)
        await notify(deps, userId, 'REWARD_DISPUTED', { rewardId, reportId: reward.reportId });
      return { id, status: 'OPEN' as const };
    },

    async adminDisputes(status: 'OPEN' | 'RESOLVED_RELEASE' | 'RESOLVED_REFUND' | 'NOTED') {
      const rows = await db.rewardDispute.findMany({
        where: { status },
        include: { reward: { include: { report: { include: { claims: true } } } } },
        orderBy: { createdAt: 'asc' },
        take: 200,
      });
      return rows.map((d) => ({
        id: d.id,
        rewardId: d.rewardId,
        reportId: d.reward.reportId,
        openedBy:
          d.openedById === null
            ? ('PAYMENT_PROVIDER' as const)
            : d.openedById === d.reward.report.ownerId
              ? ('OWNER' as const)
              : ('FINDER' as const),
        reason: d.reason,
        status: d.status,
        rewardStatus: d.reward.status,
        amount: money(d.reward.amountAgorot),
        claims: d.reward.report.claims.map((c) => ({
          id: c.id,
          status: c.status,
          finderId: c.finderId,
          message: c.message,
        })),
        resolutionNote: d.resolutionNote,
        createdAt: d.createdAt.toISOString(),
      }));
    },

    async resolveDispute(
      ctx: RequestCtx,
      disputeId: string,
      body: { outcome: 'RELEASE'; claimId: string; note: string } | { outcome: 'REFUND'; note: string },
    ) {
      const dispute = await db.rewardDispute.findUnique({
        where: { id: disputeId },
        include: { reward: { include: { report: true } } },
      });
      if (!dispute) throw notFound();
      if (dispute.status !== 'OPEN') throw conflict('conflict', `Dispute is ${dispute.status}`);
      const reward = dispute.reward;
      if (body.outcome === 'RELEASE') {
        const claim = await db.finderClaim.findUnique({ where: { id: body.claimId } });
        if (!claim || claim.reportId !== reward.reportId) throw notFound();
        await db.$transaction(async (tx) => {
          await tx.rewardDispute.update({
            where: { id: disputeId },
            data: {
              status: 'RESOLVED_RELEASE',
              resolutionNote: body.note,
              resolvedById: ctx.actor.id,
              resolvedAt: new Date(),
            },
          });
          await tx.finderClaim.updateMany({
            where: { reportId: reward.reportId, status: 'ACCEPTED', NOT: { id: claim.id } },
            data: { status: 'REJECTED', decidedAt: new Date() },
          });
          await tx.finderClaim.update({ where: { id: claim.id }, data: { status: 'ACCEPTED', decidedAt: new Date() } });
          await tx.lostPetReport.updateMany({
            where: { id: reward.reportId, status: 'OPEN' },
            data: { status: 'FOUND', closedAt: new Date() },
          });
          // Admin decision: no further cool-off.
          await moveReward(tx, reward, 'RESOLVED_RELEASE', {
            actorId: ctx.actor.id,
            detail: disputeId,
            data: { awardedClaimId: claim.id, releaseEligibleAt: new Date(), refundEligibleAt: null },
          });
        });
      } else {
        await db.$transaction(async (tx) => {
          await tx.rewardDispute.update({
            where: { id: disputeId },
            data: {
              status: 'RESOLVED_REFUND',
              resolutionNote: body.note,
              resolvedById: ctx.actor.id,
              resolvedAt: new Date(),
            },
          });
          await moveReward(tx, reward, 'RESOLVED_REFUND', { actorId: ctx.actor.id, detail: disputeId });
        });
        await executeRefund(deps, reward.id, ctx.actor.id, 'dispute resolved: refund');
      }
    },

    async adminRewards(status: string | undefined) {
      const rows = await db.reward.findMany({
        where: status ? { status: status as never } : {},
        include: { events: { orderBy: { at: 'asc' } } },
        orderBy: { createdAt: 'desc' },
        take: 200,
      });
      return rows.map((r) => ({
        id: r.id,
        reportId: r.reportId,
        status: r.status,
        amount: money(r.amountAgorot),
        paymentId: r.paymentId,
        transferId: r.transferId,
        refundId: r.refundId,
        releaseEligibleAt: r.releaseEligibleAt?.toISOString() ?? null,
        refundEligibleAt: r.refundEligibleAt?.toISOString() ?? null,
        createdAt: r.createdAt.toISOString(),
        events: r.events.map((e) => ({
          from: e.fromStatus,
          to: e.toStatus,
          event: e.event,
          detail: e.detail,
          at: e.at.toISOString(),
        })),
      }));
    },

    /** Creates (once) the finder's payout account and returns where to finish onboarding. */
    async setupPayoutAccount(ctx: RequestCtx) {
      const user = await db.user.findUniqueOrThrow({ where: { id: ctx.actor.id } });
      let account = await db.payoutAccount.findUnique({ where: { userId: user.id } });
      if (!account) {
        const created = await payments.createPayoutAccount({ userId: user.id, email: user.email, country: 'IL' });
        account = await db.payoutAccount.upsert({
          where: { userId: user.id },
          create: { userId: user.id, provider: payments.name, accountId: created.accountId },
          update: {},
        });
      }
      const link = account.payoutsEnabled
        ? null
        : await payments.onboardingLink({
            accountId: account.accountId,
            returnUrl: `${config.APP_BASE_URL}/payouts/done`,
            refreshUrl: `${config.APP_BASE_URL}/payouts/retry`,
          });
      return {
        provider: account.provider as 'stripe' | 'fake',
        payoutsEnabled: account.payoutsEnabled,
        detailsSubmitted: account.detailsSubmitted,
        onboardingUrl: link?.url ?? null,
      };
    },

    async payoutAccount(ctx: RequestCtx) {
      const account = await db.payoutAccount.findUnique({ where: { userId: ctx.actor.id } });
      if (!account) throw notFound();
      return {
        provider: account.provider as 'stripe' | 'fake',
        payoutsEnabled: account.payoutsEnabled,
        detailsSubmitted: account.detailsSubmitted,
        onboardingUrl: null,
      };
    },
  };
}

function claimDto(
  c: {
    id: string;
    reportId: string;
    status: 'SUBMITTED' | 'ACCEPTED' | 'REJECTED' | 'WITHDRAWN';
    message: string | null;
    contactPhone: string | null;
    createdAt: Date;
    decidedAt: Date | null;
    finder: { firstName: string };
  },
  ownerView: boolean,
) {
  return {
    id: c.id,
    reportId: c.reportId,
    status: c.status,
    message: c.message,
    finder: ownerView ? { firstName: c.finder.firstName, contactPhone: c.contactPhone } : null,
    createdAt: c.createdAt.toISOString(),
    decidedAt: c.decidedAt?.toISOString() ?? null,
  };
}

/** Closes open reports for pets that are going away (pet deleted, account erased). */
export async function closeOpenReportsForPets(
  deps: Pick<Deps, 'db' | 'payments' | 'mailer' | 'logger' | 'config'>,
  petIds: string[],
) {
  const open = await deps.db.lostPetReport.findMany({
    where: { petId: { in: petIds }, status: 'OPEN' },
    select: { id: true },
  });
  for (const r of open) await closeReport(deps, r.id, 'CLOSED', null);
}
