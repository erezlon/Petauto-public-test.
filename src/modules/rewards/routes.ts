import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import type { Deps } from '../../deps.js';
import { AppError } from '../../lib/errors.js';
import { WebhookSignatureError } from '../../lib/payments/provider.js';
import { requestCtx } from '../../lib/request-ctx.js';
import type { ApiRouter } from '../../openapi/route.js';
import { applyPaymentEvent } from './money.js';
import {
  AdminRewardSchema,
  ClaimBody,
  ClaimParams,
  ClaimSchema,
  CreatedReportSchema,
  CreateReportBody,
  DisputeBody,
  DisputeSchema,
  MyClaimSchema,
  NearbyReportSchema,
  NearReportsQuery,
  OwnerReportSchema,
  PayoutAccountSchema,
  PublicReportSchema,
  ReportParams,
  ResolveDisputeBody,
} from './schemas.js';
import { createRewardsService } from './service.js';

const limiter = (limit: number) =>
  rateLimit({
    windowMs: 15 * 60_000,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) => next(new AppError(429, 'too_many_requests')),
  });

export function registerRewardRoutes(api: ApiRouter, deps: Deps) {
  const rewards = createRewardsService(deps);
  const tags = ['lost pets'];
  const publicLimiter = limiter(300);
  const claimLimiter = limiter(20);

  api.route({
    method: 'post',
    path: '/v1/lost-reports',
    tags,
    summary: 'Report a lost pet, optionally with a reward',
    description:
      'With a reward, returns a client secret to complete payment; the reward is held by the platform once paid, and ' +
      'released to the finder 48h after you confirm the return (or refunded if the report is closed or expires).',
    auth: 'user',
    body: CreateReportBody,
    status: 201,
    response: CreatedReportSchema,
    errors: [403, 404, 409],
    handler: ({ actor, body, req }) => rewards.createReport(requestCtx(req, actor), body),
  });

  api.route({
    method: 'get',
    path: '/v1/lost-reports/near',
    tags,
    summary: 'Lost pets near a point',
    description: 'Open reports only. Locations are approximate (~300 m) and distances rounded to 100 m.',
    auth: 'public',
    query: NearReportsQuery,
    status: 200,
    response: z.object({ items: z.array(NearbyReportSchema) }),
    middleware: [publicLimiter],
    handler: async ({ query }) => ({ items: await rewards.near(query) }),
  });

  api.route({
    method: 'get',
    path: '/v1/lost-reports/:reportId',
    tags,
    summary: 'A lost-pet report',
    description: 'Owners see the full report; everyone else the public view of open reports.',
    auth: 'optional',
    params: ReportParams,
    status: 200,
    response: z.union([OwnerReportSchema, PublicReportSchema]),
    errors: [404],
    middleware: [publicLimiter],
    handler: ({ actor, params }) => rewards.get(actor, params.reportId),
  });

  api.route({
    method: 'get',
    path: '/v1/me/lost-reports',
    tags,
    summary: 'My lost-pet reports',
    auth: 'user',
    status: 200,
    response: z.object({ items: z.array(OwnerReportSchema) }),
    handler: async ({ actor, req }) => ({ items: await rewards.mine(requestCtx(req, actor)) }),
  });

  api.route({
    method: 'post',
    path: '/v1/lost-reports/:reportId/cancel',
    tags,
    summary: 'Close a report (e.g. the pet came home by itself)',
    description:
      'A held reward is refunded, after 48h if someone has claimed to have found the pet (so they can dispute).',
    auth: 'user',
    params: ReportParams,
    status: 200,
    response: OwnerReportSchema,
    errors: [404, 409],
    handler: ({ actor, params, req }) => rewards.cancel(requestCtx(req, actor), params.reportId),
  });

  api.route({
    method: 'post',
    path: '/v1/lost-reports/:reportId/claims',
    tags,
    summary: 'I found this pet',
    description: 'Requires a verified e-mail. Your phone (optional) is shared with the owner only.',
    auth: 'user',
    params: ReportParams,
    body: ClaimBody,
    status: 201,
    response: ClaimSchema,
    errors: [403, 404, 409],
    middleware: [claimLimiter],
    handler: ({ actor, params, body, req }) => rewards.submitClaim(requestCtx(req, actor), params.reportId, body),
  });

  api.route({
    method: 'get',
    path: '/v1/lost-reports/:reportId/claims',
    tags,
    summary: 'Claims on my report',
    auth: 'user',
    params: ReportParams,
    status: 200,
    response: z.object({ items: z.array(ClaimSchema) }),
    errors: [404],
    handler: async ({ actor, params, req }) => ({
      items: await rewards.listClaims(requestCtx(req, actor), params.reportId),
    }),
  });

  api.route({
    method: 'post',
    path: '/v1/lost-reports/:reportId/claims/:claimId/accept',
    tags,
    summary: 'Confirm this finder returned my pet',
    description: 'Closes the report. A held reward is released to the finder after a 48h cool-off, unless disputed.',
    auth: 'user',
    params: ClaimParams,
    status: 200,
    response: OwnerReportSchema,
    errors: [404, 409],
    handler: ({ actor, params, req }) => rewards.acceptClaim(requestCtx(req, actor), params.reportId, params.claimId),
  });

  api.route({
    method: 'post',
    path: '/v1/lost-reports/:reportId/claims/:claimId/reject',
    tags,
    summary: 'Reject a claim',
    auth: 'user',
    params: ClaimParams,
    status: 204,
    errors: [404],
    handler: ({ actor, params, req }) => rewards.rejectClaim(requestCtx(req, actor), params.reportId, params.claimId),
  });

  api.route({
    method: 'post',
    path: '/v1/lost-reports/:reportId/claims/:claimId/withdraw',
    tags,
    summary: 'Withdraw my claim',
    auth: 'user',
    params: ClaimParams,
    status: 204,
    errors: [404],
    handler: ({ actor, params, req }) => rewards.withdrawClaim(requestCtx(req, actor), params.reportId, params.claimId),
  });

  api.route({
    method: 'get',
    path: '/v1/me/claims',
    tags,
    summary: 'My finder claims',
    auth: 'user',
    status: 200,
    response: z.object({ items: z.array(MyClaimSchema) }),
    handler: async ({ actor, req }) => ({ items: await rewards.myClaims(requestCtx(req, actor)) }),
  });

  api.route({
    method: 'post',
    path: '/v1/rewards/:rewardId/disputes',
    tags,
    summary: 'Dispute a reward before it is paid out or refunded',
    description: 'For the owner or anyone who claimed. Freezes the reward until an admin resolves it.',
    auth: 'user',
    params: z.object({ rewardId: z.uuid() }),
    body: DisputeBody,
    status: 201,
    response: z.object({ id: z.uuid(), status: z.literal('OPEN') }),
    errors: [404, 409],
    handler: ({ actor, params, body, req }) =>
      rewards.openDispute(requestCtx(req, actor), params.rewardId, body.reason),
  });

  api.route({
    method: 'post',
    path: '/v1/me/payout-account',
    tags: ['lost pets', 'payments'],
    summary: 'Set up receiving reward payouts',
    description:
      'Creates your payout account once and returns a provider-hosted onboarding link (identity checks happen there).',
    auth: 'user',
    status: 200,
    response: PayoutAccountSchema,
    handler: ({ actor, req }) => rewards.setupPayoutAccount(requestCtx(req, actor)),
  });

  api.route({
    method: 'get',
    path: '/v1/me/payout-account',
    tags: ['lost pets', 'payments'],
    summary: 'My payout account status',
    auth: 'user',
    status: 200,
    response: PayoutAccountSchema,
    errors: [404],
    handler: ({ actor, req }) => rewards.payoutAccount(requestCtx(req, actor)),
  });

  api.route({
    method: 'get',
    path: '/v1/admin/disputes',
    tags: ['admin'],
    summary: 'Reward disputes',
    auth: 'admin',
    query: z.object({ status: z.enum(['OPEN', 'RESOLVED_RELEASE', 'RESOLVED_REFUND', 'NOTED']).default('OPEN') }),
    status: 200,
    response: z.object({ items: z.array(DisputeSchema) }),
    handler: async ({ query }) => ({ items: await rewards.adminDisputes(query.status) }),
  });

  api.route({
    method: 'post',
    path: '/v1/admin/disputes/:disputeId/resolve',
    tags: ['admin'],
    summary: 'Resolve a reward dispute',
    description:
      'RELEASE pays the chosen claim immediately (no further cool-off); REFUND returns the money to the owner.',
    auth: 'admin',
    params: z.object({ disputeId: z.uuid() }),
    body: ResolveDisputeBody,
    status: 204,
    errors: [404, 409],
    handler: ({ actor, params, body, req }) => rewards.resolveDispute(requestCtx(req, actor), params.disputeId, body),
  });

  api.route({
    method: 'get',
    path: '/v1/admin/rewards',
    tags: ['admin'],
    summary: 'Rewards with their full ledger',
    auth: 'admin',
    query: z.object({
      status: z
        .enum([
          'AWAITING_PAYMENT',
          'HELD',
          'RELEASE_PENDING',
          'RELEASED',
          'DISPUTED',
          'REFUND_PENDING',
          'REFUNDED',
          'CANCELLED',
        ])
        .optional(),
    }),
    status: 200,
    response: z.object({ items: z.array(AdminRewardSchema) }),
    handler: async ({ query }) => ({ items: await rewards.adminRewards(query.status) }),
  });

  api.route({
    method: 'post',
    path: '/v1/webhooks/payments',
    tags: ['payments'],
    summary: 'Payment provider webhook',
    description:
      'Called by the payment provider (Stripe: payment_intent.*, charge.refunded, charge.dispute.created, account.updated). ' +
      'The raw body is signature-verified; events are processed idempotently. Non-2xx makes the provider retry.',
    auth: 'public',
    status: 200,
    response: z.object({ received: z.literal(true), result: z.enum(['processed', 'duplicate']) }),
    handler: async ({ req }) => {
      const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      let event;
      try {
        event = deps.payments.parseWebhook(raw, req.header(deps.payments.signatureHeader));
      } catch (err) {
        if (err instanceof WebhookSignatureError)
          throw new AppError(400, 'validation_failed', 'Invalid webhook signature');
        throw err;
      }
      return { received: true as const, result: await applyPaymentEvent(deps, event) };
    },
  });
}
