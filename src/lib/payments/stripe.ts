import Stripe from 'stripe';
import { WebhookSignatureError, type NormalizedEvent, type PaymentsProvider } from './provider.js';

/**
 * Stripe Connect implementation (separate charges and transfers).
 *
 * Finders get connected accounts that can only receive transfers, with
 * Stripe-hosted onboarding (KYC is Stripe's). Config refuses live keys
 * unless explicitly allowed. NOTE flag F1: whether the platform and Israeli
 * recipients can use Stripe at all must be confirmed before go-live.
 */
export function createStripePaymentsProvider(opts: { secretKey: string; webhookSecret: string }): PaymentsProvider {
  const stripe = new Stripe(opts.secretKey, { maxNetworkRetries: 2, timeout: 20_000 });

  const id = (x: string | { id: string } | null | undefined) => (x == null ? null : typeof x === 'string' ? x : x.id);

  function normalize(event: Stripe.Event): NormalizedEvent {
    switch (event.type) {
      case 'payment_intent.succeeded': {
        const pi = event.data.object;
        return { id: event.id, type: 'payment.succeeded', paymentId: pi.id, chargeId: id(pi.latest_charge) };
      }
      case 'payment_intent.payment_failed':
        return { id: event.id, type: 'payment.failed', paymentId: event.data.object.id };
      case 'charge.refunded': {
        const paymentId = id(event.data.object.payment_intent);
        return paymentId
          ? { id: event.id, type: 'refund.succeeded', paymentId }
          : { id: event.id, type: 'ignored', providerType: event.type };
      }
      case 'charge.dispute.created': {
        const paymentId = id(event.data.object.payment_intent);
        return paymentId
          ? { id: event.id, type: 'payment.disputed', paymentId, reason: `chargeback: ${event.data.object.reason}` }
          : { id: event.id, type: 'ignored', providerType: event.type };
      }
      case 'account.updated': {
        const a = event.data.object;
        return {
          id: event.id,
          type: 'payout_account.updated',
          accountId: a.id,
          payoutsEnabled: !!a.payouts_enabled,
          detailsSubmitted: !!a.details_submitted,
        };
      }
      default:
        return { id: event.id, type: 'ignored', providerType: event.type };
    }
  }

  return {
    name: 'stripe',
    signatureHeader: 'stripe-signature',

    async createPayment(i) {
      const pi = await stripe.paymentIntents.create(
        {
          amount: i.amountAgorot, // ILS minor units
          currency: 'ils',
          description: i.description,
          metadata: i.metadata,
          transfer_group: i.metadata.rewardId,
          automatic_payment_methods: { enabled: true },
        },
        { idempotencyKey: i.idempotencyKey },
      );
      return { paymentId: pi.id, clientSecret: pi.client_secret! };
    },

    async cancelPayment(i) {
      // Fails harmlessly if the payment already succeeded; the webhook then refunds it.
      await stripe.paymentIntents.cancel(i.paymentId).catch(() => undefined);
    },

    async refund(i) {
      const r = await stripe.refunds.create({ payment_intent: i.paymentId }, { idempotencyKey: i.idempotencyKey });
      return { refundId: r.id, succeeded: r.status === 'succeeded' };
    },

    async transfer(i) {
      const t = await stripe.transfers.create(
        {
          amount: i.amountAgorot,
          currency: 'ils',
          destination: i.destinationAccountId,
          metadata: i.metadata,
          transfer_group: i.metadata.rewardId,
          // Ties the transfer to the original charge so it is funded by it.
          ...(i.sourceChargeId ? { source_transaction: i.sourceChargeId } : {}),
        },
        { idempotencyKey: i.idempotencyKey },
      );
      return { transferId: t.id };
    },

    async createPayoutAccount(i) {
      const account = await stripe.accounts.create(
        {
          country: i.country,
          email: i.email,
          controller: {
            fees: { payer: 'application' },
            losses: { payments: 'application' },
            stripe_dashboard: { type: 'express' },
          },
          capabilities: { transfers: { requested: true } },
          metadata: { userId: i.userId },
        },
        { idempotencyKey: `payout-account:${i.userId}` },
      );
      return { accountId: account.id };
    },

    async onboardingLink(i) {
      const link = await stripe.accountLinks.create({
        account: i.accountId,
        type: 'account_onboarding',
        return_url: i.returnUrl,
        refresh_url: i.refreshUrl,
      });
      return { url: link.url };
    },

    parseWebhook(rawBody, signature) {
      let event: Stripe.Event;
      try {
        event = stripe.webhooks.constructEvent(rawBody, signature ?? '', opts.webhookSecret);
      } catch (err) {
        throw new WebhookSignatureError((err as Error).message);
      }
      return normalize(event);
    },
  };
}
