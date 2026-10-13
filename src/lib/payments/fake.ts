import { createHmac, timingSafeEqual } from 'node:crypto';
import { newId } from '../ids.js';
import { WebhookSignatureError, type NormalizedEvent, type PaymentsProvider } from './provider.js';

/**
 * In-memory provider for tests and local development without Stripe keys.
 * Records every call and signs simulated webhooks with HMAC-SHA256, so the
 * webhook endpoint is exercised exactly as in production. Idempotency keys
 * behave like Stripe's: same key, same result.
 */
export function createFakePaymentsProvider(secret = 'fake-webhook-secret') {
  const byKey = new Map<string, unknown>();
  const calls: { op: string; input: unknown }[] = [];
  let failNext: string | null = null;

  const once = async <T>(op: string, key: string, input: unknown, make: () => T): Promise<T> => {
    if (failNext === op) {
      failNext = null;
      throw new Error(`fake ${op} failure`);
    }
    calls.push({ op, input });
    if (!byKey.has(`${op}:${key}`)) byKey.set(`${op}:${key}`, make());
    return byKey.get(`${op}:${key}`) as T;
  };

  const sign = (body: string) => createHmac('sha256', secret).update(body).digest('hex');

  const provider: PaymentsProvider & {
    calls: typeof calls;
    failNextCall(op: string): void;
    /** Builds a signed webhook request for an event. */
    webhook(event: Record<string, unknown> & { type: string }): { body: string; signature: string };
  } = {
    name: 'fake',
    signatureHeader: 'x-fake-signature',
    calls,
    failNextCall: (op) => void (failNext = op),
    createPayment: (i) =>
      once('createPayment', i.idempotencyKey, i, () => ({
        paymentId: `pi_fake_${newId()}`,
        clientSecret: `secret_${newId()}`,
      })),
    cancelPayment: async (i) => void calls.push({ op: 'cancelPayment', input: i }),
    refund: (i) => once('refund', i.idempotencyKey, i, () => ({ refundId: `re_fake_${newId()}`, succeeded: true })),
    transfer: (i) => once('transfer', i.idempotencyKey, i, () => ({ transferId: `tr_fake_${newId()}` })),
    createPayoutAccount: (i) => once('createPayoutAccount', i.userId, i, () => ({ accountId: `acct_fake_${newId()}` })),
    onboardingLink: async (i) => ({ url: `https://connect.fake/onboard/${i.accountId}` }),
    webhook(event) {
      const body = JSON.stringify({ id: `evt_fake_${newId()}`, ...event });
      return { body, signature: sign(body) };
    },
    parseWebhook(rawBody, signature) {
      const expected = Buffer.from(sign(rawBody.toString('utf8')));
      const given = Buffer.from(signature ?? '');
      if (given.length !== expected.length || !timingSafeEqual(given, expected))
        throw new WebhookSignatureError('bad signature');
      return JSON.parse(rawBody.toString('utf8')) as NormalizedEvent;
    },
  };
  return provider;
}

export type FakePaymentsProvider = ReturnType<typeof createFakePaymentsProvider>;
