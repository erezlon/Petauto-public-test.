import Stripe from 'stripe';
import { describe, expect, it } from 'vitest';
import { createFakePaymentsProvider } from './fake.js';
import { WebhookSignatureError } from './provider.js';
import { createStripePaymentsProvider } from './stripe.js';

const WEBHOOK_SECRET = 'whsec_test_secret';
const provider = createStripePaymentsProvider({ secretKey: 'sk_test_dummy', webhookSecret: WEBHOOK_SECRET });

/** A Stripe-signed webhook built offline with Stripe's own test helper. */
function signed(event: Record<string, unknown>) {
  const payload = JSON.stringify({
    object: 'event',
    api_version: '2026-09-30.endive',
    created: 1,
    livemode: false,
    ...event,
  });
  const header = Stripe.webhooks.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET });
  return { body: Buffer.from(payload), header };
}

describe('Stripe webhook verification and normalization', () => {
  it('maps payment_intent.succeeded with its charge', () => {
    const { body, header } = signed({
      id: 'evt_1',
      type: 'payment_intent.succeeded',
      data: { object: { id: 'pi_1', object: 'payment_intent', latest_charge: 'ch_1' } },
    });
    expect(provider.parseWebhook(body, header)).toEqual({
      id: 'evt_1',
      type: 'payment.succeeded',
      paymentId: 'pi_1',
      chargeId: 'ch_1',
    });
  });

  it('maps refunds, chargebacks and connected-account updates', () => {
    const refund = signed({
      id: 'evt_2',
      type: 'charge.refunded',
      data: { object: { id: 'ch_1', object: 'charge', payment_intent: 'pi_1' } },
    });
    expect(provider.parseWebhook(refund.body, refund.header)).toEqual({
      id: 'evt_2',
      type: 'refund.succeeded',
      paymentId: 'pi_1',
    });
    const dispute = signed({
      id: 'evt_3',
      type: 'charge.dispute.created',
      data: { object: { id: 'dp_1', object: 'dispute', payment_intent: 'pi_1', reason: 'fraudulent' } },
    });
    expect(provider.parseWebhook(dispute.body, dispute.header)).toMatchObject({
      type: 'payment.disputed',
      paymentId: 'pi_1',
      reason: 'chargeback: fraudulent',
    });
    const account = signed({
      id: 'evt_4',
      type: 'account.updated',
      data: { object: { id: 'acct_1', object: 'account', payouts_enabled: true, details_submitted: true } },
    });
    expect(provider.parseWebhook(account.body, account.header)).toEqual({
      id: 'evt_4',
      type: 'payout_account.updated',
      accountId: 'acct_1',
      payoutsEnabled: true,
      detailsSubmitted: true,
    });
  });

  it('ignores unrelated events', () => {
    const { body, header } = signed({
      id: 'evt_5',
      type: 'customer.created',
      data: { object: { id: 'cus_1', object: 'customer' } },
    });
    expect(provider.parseWebhook(body, header)).toEqual({
      id: 'evt_5',
      type: 'ignored',
      providerType: 'customer.created',
    });
  });

  it('rejects bad, missing or tampered signatures', () => {
    const { body, header } = signed({
      id: 'evt_6',
      type: 'payment_intent.succeeded',
      data: { object: { id: 'pi_1' } },
    });
    expect(() => provider.parseWebhook(body, undefined)).toThrow(WebhookSignatureError);
    expect(() => provider.parseWebhook(Buffer.from(body.toString().replace('pi_1', 'pi_2')), header)).toThrow(
      WebhookSignatureError,
    );
    const other = createStripePaymentsProvider({ secretKey: 'sk_test_dummy', webhookSecret: 'whsec_other' });
    expect(() => other.parseWebhook(body, header)).toThrow(WebhookSignatureError);
  });
});

describe('fake provider', () => {
  it('is idempotent per key, like Stripe', async () => {
    const fake = createFakePaymentsProvider();
    const a = await fake.transfer({
      destinationAccountId: 'acct',
      amountAgorot: 100,
      currency: 'ILS',
      sourceChargeId: null,
      metadata: {},
      idempotencyKey: 'k1',
    });
    const b = await fake.transfer({
      destinationAccountId: 'acct',
      amountAgorot: 100,
      currency: 'ILS',
      sourceChargeId: null,
      metadata: {},
      idempotencyKey: 'k1',
    });
    expect(a).toEqual(b);
  });

  it('signs and verifies its webhooks', () => {
    const fake = createFakePaymentsProvider();
    const { body, signature } = fake.webhook({ type: 'payment.failed', paymentId: 'p' });
    expect(fake.parseWebhook(Buffer.from(body), signature)).toMatchObject({ type: 'payment.failed' });
    expect(() => fake.parseWebhook(Buffer.from(body), 'nope')).toThrow(WebhookSignatureError);
  });
});
