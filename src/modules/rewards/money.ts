import type { Deps } from '../../deps.js';
import type { Prisma, Reward } from '../../generated/prisma/client.js';
import type { RewardStatus } from '../../generated/prisma/enums.js';
import { AppError } from '../../lib/errors.js';
import { newId } from '../../lib/ids.js';
import type { NormalizedEvent } from '../../lib/payments/provider.js';
import { notify } from '../notifications/service.js';
import { markInvoicePaidOnline } from '../billing/service.js';
import { markStoreOrderPaid } from '../store/service.js';
import { nextStatus, type RewardEventName } from './state.js';

type MoneyDeps = Pick<Deps, 'db' | 'payments' | 'mailer' | 'logger' | 'config'>;
type Tx = Prisma.TransactionClient;

export class StaleReward extends AppError {
  constructor() {
    super(409, 'conflict', 'The reward changed concurrently; reload and retry');
  }
}

/**
 * The only way a reward's status changes: validates the transition, updates
 * conditionally on the current status (so concurrent actors can't both win),
 * and appends to the ledger.
 */
export async function moveReward(
  tx: Tx,
  reward: Pick<Reward, 'id' | 'status'>,
  event: RewardEventName,
  opts: { actorId?: string | null; detail?: string; data?: Prisma.RewardUncheckedUpdateManyInput } = {},
): Promise<RewardStatus> {
  const to = nextStatus(reward.status, event);
  const { count } = await tx.reward.updateMany({
    where: { id: reward.id, status: reward.status },
    data: { ...opts.data, status: to },
  });
  if (count !== 1) throw new StaleReward();
  await tx.rewardEvent.create({
    data: {
      id: newId(),
      rewardId: reward.id,
      fromStatus: reward.status,
      toStatus: to,
      event,
      actorId: opts.actorId ?? null,
      detail: opts.detail ?? null,
    },
  });
  return to;
}

const rewardContext = (db: Deps['db'], rewardId: string) =>
  db.reward.findUniqueOrThrow({
    where: { id: rewardId },
    include: { report: { include: { pet: { select: { name: true } } } } },
  });

/**
 * Moves money back to the owner. Safe to call repeatedly: the provider call
 * is idempotent per reward, and the state only advances once.
 */
export async function executeRefund(deps: MoneyDeps, rewardId: string, actorId: string | null, why: string) {
  const { db, payments } = deps;
  let reward = await db.reward.findUniqueOrThrow({ where: { id: rewardId } });
  if (reward.status === 'HELD') {
    await db.$transaction((tx) => moveReward(tx, reward, 'REFUND_STARTED', { actorId, detail: why }));
    reward = await db.reward.findUniqueOrThrow({ where: { id: rewardId } });
  }
  if (reward.status !== 'REFUND_PENDING' || !reward.paymentId) return reward.status;
  const refund = await payments.refund({ paymentId: reward.paymentId, idempotencyKey: `reward:${rewardId}:refund` });
  await db.reward.update({ where: { id: rewardId }, data: { refundId: refund.refundId } });
  if (refund.succeeded) await completeRefund(deps, rewardId, null);
  return (await db.reward.findUniqueOrThrow({ where: { id: rewardId } })).status;
}

async function completeRefund(deps: MoneyDeps, rewardId: string, detail: string | null) {
  const { db } = deps;
  const reward = await db.reward.findUniqueOrThrow({ where: { id: rewardId } });
  if (reward.status !== 'REFUND_PENDING') return; // already done (webhook and API raced)
  try {
    await db.$transaction((tx) =>
      moveReward(tx, reward, 'REFUND_SUCCEEDED', { detail: detail ?? undefined, data: { refundedAt: new Date() } }),
    );
  } catch (err) {
    if (err instanceof StaleReward) return;
    throw err;
  }
  const ctx = await rewardContext(db, rewardId);
  await notify(deps, ctx.report.ownerId, 'REWARD_REFUNDED', {
    rewardId,
    reportId: ctx.reportId,
    petName: ctx.report.pet.name,
    amountAgorot: ctx.amountAgorot,
    currency: ctx.currency,
  });
}

/**
 * Pays the finder once the cool-off has passed, no dispute is open and the
 * finder can receive payouts. Returns why it didn't, for the job's report.
 */
export async function executeRelease(
  deps: MoneyDeps,
  rewardId: string,
): Promise<'released' | 'not_due' | 'disputed' | 'payee_not_ready'> {
  const { db, payments } = deps;
  const reward = await db.reward.findUniqueOrThrow({ where: { id: rewardId } });
  if (reward.status !== 'RELEASE_PENDING' || !reward.releaseEligibleAt || reward.releaseEligibleAt > new Date())
    return 'not_due';
  if (await db.rewardDispute.count({ where: { rewardId, status: 'OPEN' } })) return 'disputed';
  const claim = await db.finderClaim.findUniqueOrThrow({ where: { id: reward.awardedClaimId! } });
  const payee = await db.payoutAccount.findUnique({ where: { userId: claim.finderId } });
  if (!payee?.payoutsEnabled) return 'payee_not_ready';

  const transfer = await payments.transfer({
    destinationAccountId: payee.accountId,
    amountAgorot: reward.amountAgorot,
    currency: 'ILS',
    sourceChargeId: reward.chargeId,
    metadata: { rewardId, reportId: reward.reportId, claimId: claim.id },
    idempotencyKey: `reward:${rewardId}:transfer`,
  });
  await db.$transaction((tx) =>
    moveReward(tx, reward, 'TRANSFER_CREATED', {
      detail: transfer.transferId,
      data: { transferId: transfer.transferId, releasedAt: new Date() },
    }),
  );
  const ctx = await rewardContext(db, rewardId);
  await notify(deps, claim.finderId, 'REWARD_RELEASED', {
    rewardId,
    reportId: reward.reportId,
    petName: ctx.report.pet.name,
    amountAgorot: reward.amountAgorot,
    currency: reward.currency,
  });
  return 'released';
}

/** Applies one verified provider webhook event. Idempotent per event id. */
export async function applyPaymentEvent(deps: MoneyDeps, event: NormalizedEvent): Promise<'processed' | 'duplicate'> {
  const { db } = deps;
  const seen = await db.paymentEvent.findUnique({ where: { id: event.id } });
  if (seen?.processedAt) return 'duplicate';
  if (!seen) {
    await db.paymentEvent
      .create({ data: { id: event.id, provider: deps.payments.name, type: event.type } })
      .catch((err) => {
        if ((err as { code?: string }).code !== 'P2002') throw err; // a concurrent delivery got there first
      });
  }
  try {
    await handle(deps, event);
    await db.paymentEvent.update({ where: { id: event.id }, data: { processedAt: new Date(), error: null } });
    return 'processed';
  } catch (err) {
    await db.paymentEvent.update({
      where: { id: event.id },
      data: { error: String((err as Error).message).slice(0, 500) },
    });
    throw err; // non-2xx: the provider will retry
  }
}

async function handle(deps: MoneyDeps, event: NormalizedEvent) {
  const { db } = deps;
  switch (event.type) {
    case 'payment.succeeded': {
      const reward = await db.reward.findUnique({ where: { paymentId: event.paymentId }, include: { report: true } });
      if (!reward) {
        // Not a reward: a clinic invoice paid online, else a store order.
        if (!(await markInvoicePaidOnline(deps, event.paymentId))) await markStoreOrderPaid(db, event.paymentId);
        return;
      }
      if (reward.status === 'CANCELLED') {
        // The owner closed the report while the card payment was still in flight.
        await db.$transaction((tx) =>
          moveReward(tx, reward, 'LATE_PAYMENT', {
            detail: event.id,
            data: { heldAt: new Date(), chargeId: event.chargeId },
          }),
        );
        await executeRefund(deps, reward.id, null, 'payment completed after the reward was cancelled');
        return;
      }
      if (reward.status !== 'AWAITING_PAYMENT') return;
      await db.$transaction((tx) =>
        moveReward(tx, reward, 'PAYMENT_SUCCEEDED', {
          detail: event.id,
          data: { heldAt: new Date(), chargeId: event.chargeId },
        }),
      );
      // Paid after the owner already closed the report (or it expired): send it straight back.
      if (reward.report.status !== 'OPEN') {
        await db.reward.update({ where: { id: reward.id }, data: { refundEligibleAt: new Date() } });
        await executeRefund(deps, reward.id, null, 'paid after report closed');
      }
      return;
    }
    case 'payment.failed':
      deps.logger.info({ paymentId: event.paymentId }, 'reward payment failed; owner may retry');
      return;
    case 'refund.succeeded': {
      const reward = await db.reward.findUnique({ where: { paymentId: event.paymentId } });
      if (reward) await completeRefund(deps, reward.id, event.id);
      return;
    }
    case 'payment.disputed': {
      const reward = await db.reward.findUnique({ where: { paymentId: event.paymentId }, include: { report: true } });
      if (!reward) return;
      const freezable = reward.status === 'HELD' || reward.status === 'RELEASE_PENDING';
      await db.$transaction(async (tx) => {
        await tx.rewardDispute.create({
          data: {
            id: newId(),
            rewardId: reward.id,
            openedById: null,
            reason: event.reason,
            status: freezable ? 'OPEN' : 'NOTED',
          },
        });
        if (freezable) await moveReward(tx, reward, 'CHARGEBACK', { detail: event.id });
      });
      await notify(deps, reward.report.ownerId, 'REWARD_DISPUTED', { rewardId: reward.id, reportId: reward.reportId });
      return;
    }
    case 'payout_account.updated':
      await db.payoutAccount.updateMany({
        where: { accountId: event.accountId },
        data: { payoutsEnabled: event.payoutsEnabled, detailsSubmitted: event.detailsSubmitted },
      });
      return;
    case 'ignored':
      return;
  }
}

/**
 * Scheduled job body: expire reports, run due refunds, run due releases.
 * Every step is idempotent, so overlapping or repeated runs are safe.
 */
export async function processDueRewards(deps: MoneyDeps) {
  const { db, logger } = deps;
  const out = { expired: 0, refunded: 0, released: 0, waitingForPayee: 0, unclaimedRefunded: 0, failed: 0 };
  const now = new Date();

  const expired = await db.lostPetReport.findMany({
    where: { status: 'OPEN', expiresAt: { lte: now } },
    select: { id: true },
  });
  for (const r of expired) {
    try {
      await closeReport(deps, r.id, 'EXPIRED', null);
      out.expired++;
    } catch (err) {
      out.failed++;
      logger.error({ err, reportId: r.id }, 'report expiry failed');
    }
  }

  const refunds = await db.reward.findMany({
    where: {
      OR: [
        { status: 'HELD', refundEligibleAt: { lte: now }, disputes: { none: { status: 'OPEN' } } },
        { status: 'REFUND_PENDING', refundId: null },
      ],
    },
    select: { id: true },
  });
  for (const r of refunds) {
    try {
      if ((await executeRefund(deps, r.id, null, 'scheduled refund')) === 'REFUNDED') out.refunded++;
    } catch (err) {
      out.failed++;
      logger.error({ err, rewardId: r.id }, 'refund failed; will retry');
    }
  }

  const releases = await db.reward.findMany({
    where: { status: 'RELEASE_PENDING', releaseEligibleAt: { lte: now } },
    select: { id: true },
  });
  for (const r of releases) {
    try {
      const result = await executeRelease(deps, r.id);
      if (result === 'released') out.released++;
      if (result === 'payee_not_ready') {
        if (await handleUnclaimed(deps, r.id)) out.unclaimedRefunded++;
        else out.waitingForPayee++;
      }
    } catch (err) {
      out.failed++;
      logger.error({ err, rewardId: r.id }, 'release failed; will retry');
    }
  }
  return out;
}

/**
 * A release that waits only on the finder's payout setup: remind them once,
 * and after REWARD_UNCLAIMED_REFUND_DAYS refund the owner (with notice to both).
 * Returns true if it refunded.
 */
async function handleUnclaimed(deps: MoneyDeps, rewardId: string): Promise<boolean> {
  const { db, config } = deps;
  const reward = await db.reward.findUniqueOrThrow({
    where: { id: rewardId },
    include: { report: { include: { pet: { select: { name: true } } } } },
  });
  if (reward.status !== 'RELEASE_PENDING' || !reward.awardedClaimId || !reward.releaseEligibleAt) return false;
  const claim = await db.finderClaim.findUniqueOrThrow({ where: { id: reward.awardedClaimId } });
  const data = {
    rewardId,
    reportId: reward.reportId,
    petName: reward.report.pet.name,
    amountAgorot: reward.amountAgorot,
    currency: reward.currency,
  };
  const deadline = new Date(reward.releaseEligibleAt.getTime() + config.REWARD_UNCLAIMED_REFUND_DAYS * 86_400_000);
  if (new Date() < deadline) {
    if (!reward.payeeReminderAt) {
      await db.reward.update({ where: { id: rewardId }, data: { payeeReminderAt: new Date() } });
      await notify(deps, claim.finderId, 'REWARD_PAYOUT_SETUP_NEEDED', { ...data, expiresAt: deadline.toISOString() });
    }
    return false;
  }
  await db.$transaction((tx) =>
    moveReward(tx, reward, 'UNCLAIMED_REFUND', {
      detail: `no payout account after ${config.REWARD_UNCLAIMED_REFUND_DAYS} days`,
    }),
  );
  await notify(deps, claim.finderId, 'REWARD_PAYOUT_EXPIRED', data);
  await executeRefund(deps, rewardId, null, 'unclaimed reward');
  return true;
}

/**
 * Closes an open report (owner cancel, expiry, pet deleted, account erased).
 * An unfunded reward is cancelled. A held reward is refunded, but if anyone
 * has claimed to have found the pet, only after the cool-off window, so they
 * can dispute first.
 */
export async function closeReport(
  deps: MoneyDeps,
  reportId: string,
  status: 'CLOSED' | 'EXPIRED',
  actorId: string | null,
) {
  const { db, config } = deps;
  const report = await db.lostPetReport.findUniqueOrThrow({
    where: { id: reportId },
    include: { reward: true, claims: true },
  });
  if (report.status !== 'OPEN') return;
  const pendingClaims = report.claims.some((c) => c.status === 'SUBMITTED');
  const refundAt = new Date(Date.now() + (pendingClaims ? config.REWARD_COOL_OFF_HOURS * 3600_000 : 0));
  await db.$transaction(async (tx) => {
    const { count } = await tx.lostPetReport.updateMany({
      where: { id: reportId, status: 'OPEN' },
      data: { status, closedAt: new Date() },
    });
    if (count !== 1) return;
    await tx.finderClaim.updateMany({
      where: { reportId, status: 'SUBMITTED' },
      data: { status: 'REJECTED', decidedAt: new Date() },
    });
    const reward = report.reward;
    if (reward?.status === 'AWAITING_PAYMENT')
      await moveReward(tx, reward, 'CANCELLED_UNFUNDED', { actorId, detail: `report ${status}` });
    if (reward?.status === 'HELD')
      await tx.reward.update({ where: { id: reward.id }, data: { refundEligibleAt: refundAt } });
  });
  if (report.reward?.status === 'HELD' && !pendingClaims)
    await executeRefund(deps, report.reward.id, actorId, `report ${status}`);
  if (report.reward?.status === 'AWAITING_PAYMENT' && report.reward.paymentId) {
    await deps.payments.cancelPayment({ paymentId: report.reward.paymentId });
  }
}
