import type { RewardStatus } from '../../generated/prisma/enums.js';

/**
 * Reward state machine. Every change goes through `nextStatus`, so an illegal
 * move (e.g. releasing a refunded reward) is impossible by construction.
 *
 *   AWAITING_PAYMENT ─paid─▶ HELD ─claim accepted─▶ RELEASE_PENDING ─transfer─▶ RELEASED
 *        │ cancel/expire       │ refund due                │
 *        ▼                     ▼                           │ dispute
 *    CANCELLED          REFUND_PENDING ─refunded─▶ REFUNDED │
 *                              ▲                           ▼
 *                              └──── admin: refund ──── DISPUTED ── admin: release ─▶ RELEASE_PENDING
 *   (HELD can also be DISPUTED; a chargeback disputes HELD / RELEASE_PENDING;
 *    a payment that lands after CANCELLED goes to REFUND_PENDING.)
 */
export type RewardEventName =
  | 'PAYMENT_SUCCEEDED'
  | 'CLAIM_ACCEPTED'
  | 'TRANSFER_CREATED'
  | 'DISPUTE_OPENED'
  | 'CHARGEBACK'
  | 'RESOLVED_RELEASE'
  | 'RESOLVED_REFUND'
  | 'REFUND_STARTED'
  | 'REFUND_SUCCEEDED'
  | 'CANCELLED_UNFUNDED'
  | 'LATE_PAYMENT' // a payment that succeeds after the reward was cancelled: refund it
  | 'UNCLAIMED_REFUND'; // the finder never set up payouts within the deadline

const TRANSITIONS: Record<RewardStatus, Partial<Record<RewardEventName, RewardStatus>>> = {
  AWAITING_PAYMENT: { PAYMENT_SUCCEEDED: 'HELD', CANCELLED_UNFUNDED: 'CANCELLED' },
  HELD: {
    CLAIM_ACCEPTED: 'RELEASE_PENDING',
    DISPUTE_OPENED: 'DISPUTED',
    CHARGEBACK: 'DISPUTED',
    REFUND_STARTED: 'REFUND_PENDING',
  },
  RELEASE_PENDING: {
    TRANSFER_CREATED: 'RELEASED',
    DISPUTE_OPENED: 'DISPUTED',
    CHARGEBACK: 'DISPUTED',
    UNCLAIMED_REFUND: 'REFUND_PENDING',
  },
  DISPUTED: { RESOLVED_RELEASE: 'RELEASE_PENDING', RESOLVED_REFUND: 'REFUND_PENDING' },
  REFUND_PENDING: { REFUND_SUCCEEDED: 'REFUNDED' },
  RELEASED: {},
  REFUNDED: {},
  CANCELLED: { LATE_PAYMENT: 'REFUND_PENDING' },
};

export class IllegalTransition extends Error {
  constructor(
    readonly from: RewardStatus,
    readonly event: RewardEventName,
  ) {
    super(`Reward cannot go through ${event} from ${from}`);
  }
}

export function nextStatus(from: RewardStatus, event: RewardEventName): RewardStatus {
  const to = TRANSITIONS[from][event];
  if (!to) throw new IllegalTransition(from, event);
  return to;
}

export const canTransition = (from: RewardStatus, event: RewardEventName) => TRANSITIONS[from][event] !== undefined;

/** No way out. (CANCELLED is final except for refunding a late payment.) */
export const TERMINAL: ReadonlySet<RewardStatus> = new Set(['RELEASED', 'REFUNDED']);

/** Reward amount bounds: ₪50 to ₪10,000 (also enforced by a DB CHECK). */
export const MIN_REWARD_AGOROT = 5_000;
export const MAX_REWARD_AGOROT = 1_000_000;
