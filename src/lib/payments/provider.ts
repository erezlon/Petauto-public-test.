/**
 * Payment provider boundary. Rewards use "separate charges and transfers":
 * the owner pays the platform, the platform later transfers to the finder's
 * connected account or refunds the owner. Every money-moving call takes an
 * idempotency key, so retries after a crash never pay twice.
 *
 * Stripe is the first implementation; a local Israeli PSP can replace it
 * behind this interface (flag F1).
 */
export interface PaymentsProvider {
  readonly name: 'stripe' | 'fake';
  /** Header carrying the webhook signature. */
  readonly signatureHeader: string;

  createPayment(input: {
    amountAgorot: number;
    currency: 'ILS';
    description: string;
    metadata: Record<string, string>;
    idempotencyKey: string;
  }): Promise<{ paymentId: string; clientSecret: string }>;

  /** Best-effort: stops a payment that hasn't completed yet. */
  cancelPayment(input: { paymentId: string }): Promise<void>;

  refund(input: { paymentId: string; idempotencyKey: string }): Promise<{ refundId: string; succeeded: boolean }>;

  transfer(input: {
    destinationAccountId: string;
    amountAgorot: number;
    currency: 'ILS';
    sourceChargeId: string | null;
    metadata: Record<string, string>;
    idempotencyKey: string;
  }): Promise<{ transferId: string }>;

  createPayoutAccount(input: { userId: string; email: string; country: string }): Promise<{ accountId: string }>;
  onboardingLink(input: { accountId: string; returnUrl: string; refreshUrl: string }): Promise<{ url: string }>;

  /** Verifies the signature and normalizes the event. Throws on a bad signature. */
  parseWebhook(rawBody: Buffer, signature: string | undefined): NormalizedEvent;
}

export type NormalizedEvent =
  | { id: string; type: 'payment.succeeded'; paymentId: string; chargeId: string | null }
  | { id: string; type: 'payment.failed'; paymentId: string }
  | { id: string; type: 'refund.succeeded'; paymentId: string }
  | { id: string; type: 'payment.disputed'; paymentId: string; reason: string }
  | {
      id: string;
      type: 'payout_account.updated';
      accountId: string;
      payoutsEnabled: boolean;
      detailsSubmitted: boolean;
    }
  | { id: string; type: 'ignored'; providerType: string };

export class WebhookSignatureError extends Error {}
