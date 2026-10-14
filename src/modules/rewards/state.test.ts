import { describe, expect, it } from 'vitest';
import type { RewardStatus } from '../../generated/prisma/enums.js';
import { canTransition, IllegalTransition, nextStatus, TERMINAL, type RewardEventName } from './state.js';

describe('reward state machine', () => {
  it.each<[RewardStatus, RewardEventName, RewardStatus]>([
    ['AWAITING_PAYMENT', 'PAYMENT_SUCCEEDED', 'HELD'],
    ['AWAITING_PAYMENT', 'CANCELLED_UNFUNDED', 'CANCELLED'],
    ['HELD', 'CLAIM_ACCEPTED', 'RELEASE_PENDING'],
    ['HELD', 'REFUND_STARTED', 'REFUND_PENDING'],
    ['HELD', 'DISPUTE_OPENED', 'DISPUTED'],
    ['HELD', 'CHARGEBACK', 'DISPUTED'],
    ['RELEASE_PENDING', 'TRANSFER_CREATED', 'RELEASED'],
    ['RELEASE_PENDING', 'DISPUTE_OPENED', 'DISPUTED'],
    ['DISPUTED', 'RESOLVED_RELEASE', 'RELEASE_PENDING'],
    ['DISPUTED', 'RESOLVED_REFUND', 'REFUND_PENDING'],
    ['REFUND_PENDING', 'REFUND_SUCCEEDED', 'REFUNDED'],
    ['CANCELLED', 'LATE_PAYMENT', 'REFUND_PENDING'],
    ['RELEASE_PENDING', 'UNCLAIMED_REFUND', 'REFUND_PENDING'],
  ])('%s --%s--> %s', (from, event, to) => {
    expect(nextStatus(from, event)).toBe(to);
  });

  it.each<[RewardStatus, RewardEventName]>([
    ['AWAITING_PAYMENT', 'TRANSFER_CREATED'], // can't pay out unfunded money
    ['HELD', 'TRANSFER_CREATED'], // must go through an accepted claim and cool-off
    ['DISPUTED', 'TRANSFER_CREATED'], // frozen
    ['DISPUTED', 'REFUND_SUCCEEDED'],
    ['RELEASE_PENDING', 'REFUND_STARTED'], // an accepted claim must be disputed first
    ['REFUND_PENDING', 'TRANSFER_CREATED'],
    ['RELEASED', 'REFUND_STARTED'],
    ['REFUNDED', 'TRANSFER_CREATED'],
    ['CANCELLED', 'TRANSFER_CREATED'], // a late payment can only ever be refunded
    ['CANCELLED', 'PAYMENT_SUCCEEDED'],
  ])('rejects %s --%s', (from, event) => {
    expect(() => nextStatus(from, event)).toThrow(IllegalTransition);
    expect(canTransition(from, event)).toBe(false);
  });

  it('has no way out of terminal states', () => {
    const events: RewardEventName[] = [
      'PAYMENT_SUCCEEDED',
      'CLAIM_ACCEPTED',
      'TRANSFER_CREATED',
      'DISPUTE_OPENED',
      'CHARGEBACK',
      'RESOLVED_RELEASE',
      'RESOLVED_REFUND',
      'REFUND_STARTED',
      'REFUND_SUCCEEDED',
      'CANCELLED_UNFUNDED',
      'LATE_PAYMENT',
      'UNCLAIMED_REFUND',
    ];
    for (const status of TERMINAL) for (const e of events) expect(canTransition(status, e)).toBe(false);
  });
});
