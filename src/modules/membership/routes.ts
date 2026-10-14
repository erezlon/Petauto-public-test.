import { z } from 'zod';
import type { Deps } from '../../deps.js';
import { requestCtx } from '../../lib/request-ctx.js';
import type { ApiRouter } from '../../openapi/route.js';
import { SpeciesSchema } from '../pets/schemas.js';
import {
  CoverageCheckBody,
  CoverageCheckSchema,
  CreatePlanBody,
  EnrollBody,
  MembershipSchema,
  PlanSchema,
  PricingRulesBody,
  QuoteBody,
  QuoteSchema,
  SponsorableSchema,
  SponsorshipSchema,
  UpdatePlanBody,
} from './schemas.js';
import { createMembershipService } from './service.js';

export function registerMembershipRoutes(api: ApiRouter, deps: Deps) {
  const membership = createMembershipService(deps);
  const tags = ['membership'];
  const PlanParams = z.object({ planId: z.uuid() });
  const PetParams = z.object({ petId: z.uuid() });

  api.route({
    method: 'get',
    path: '/v1/membership/plans',
    tags,
    summary: 'Membership plans',
    description:
      'Prices are per pet per interval; multi-pet discounts apply to every membership you pay for (owned or sponsored).',
    auth: 'public',
    query: z.object({ species: SpeciesSchema.optional() }),
    status: 200,
    response: z.object({ items: z.array(PlanSchema) }),
    handler: async ({ query }) => ({ items: await membership.listPlans(query.species) }),
  });

  api.route({
    method: 'get',
    path: '/v1/membership/plans/:planId',
    tags,
    summary: 'One plan with its coverage rules',
    auth: 'public',
    params: PlanParams,
    status: 200,
    response: PlanSchema,
    errors: [404],
    handler: ({ params }) => membership.getPlan(params.planId),
  });

  api.route({
    method: 'post',
    path: '/v1/membership/quote',
    tags,
    summary: 'Price one or more pets on a plan',
    auth: 'user',
    body: QuoteBody,
    status: 200,
    response: QuoteSchema,
    errors: [404],
    handler: ({ actor, body, req }) => membership.quote(requestCtx(req, actor), body.planId, body.petIds),
  });

  api.route({
    method: 'post',
    path: '/v1/membership/coverage-check',
    tags,
    summary: 'Estimate what a plan would cover for a visit',
    description:
      'Illustrative only, from the plan’s published rules. Not a claim decision; claims are handled by the licensed insurer.',
    auth: 'public',
    body: CoverageCheckBody,
    status: 200,
    response: CoverageCheckSchema,
    errors: [404],
    handler: ({ body }) => membership.coverageCheck(body),
  });

  api.route({
    method: 'post',
    path: '/v1/pets/:petId/memberships',
    tags,
    summary: 'Enroll a pet in a plan',
    description:
      'Creates a PENDING membership priced for you (with multi-pet discount). It becomes ACTIVE once billing / the insurance partner binds it.',
    auth: 'user',
    params: PetParams,
    body: EnrollBody,
    status: 201,
    response: MembershipSchema,
    errors: [404, 409],
    handler: ({ actor, params, body, req }) => membership.enroll(requestCtx(req, actor), params.petId, body.planId),
  });

  api.route({
    method: 'get',
    path: '/v1/pets/:petId/memberships',
    tags,
    summary: 'A pet’s memberships',
    auth: 'user',
    params: PetParams,
    status: 200,
    response: z.object({ items: z.array(MembershipSchema) }),
    errors: [404],
    handler: async ({ actor, params, req }) => ({
      items: await membership.listForPet(requestCtx(req, actor), params.petId),
    }),
  });

  api.route({
    method: 'get',
    path: '/v1/me/memberships',
    tags,
    summary: 'Memberships I pay for',
    auth: 'user',
    status: 200,
    response: z.object({ items: z.array(MembershipSchema) }),
    handler: async ({ actor }) => ({ items: await membership.mine(actor) }),
  });

  api.route({
    method: 'post',
    path: '/v1/memberships/:membershipId/cancel',
    tags,
    summary: 'Cancel a membership',
    description: 'Pending memberships end now; active ones stop renewing and run to the end of the paid period.',
    auth: 'user',
    params: z.object({ membershipId: z.uuid() }),
    status: 200,
    response: MembershipSchema,
    errors: [404, 409],
    handler: ({ actor, params, req }) => membership.cancel(requestCtx(req, actor), params.membershipId),
  });

  api.route({
    method: 'get',
    path: '/v1/sponsorships/available',
    tags: ['sponsorship'],
    summary: 'Homeless pets looking for a sponsor',
    description: 'Pets held by verified organizations, listed for sponsorship, without a sponsor yet.',
    auth: 'public',
    query: z.object({
      species: SpeciesSchema.optional(),
      citySlug: z
        .string()
        .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
        .optional(),
      limit: z.coerce.number().int().min(1).max(100).default(30),
    }),
    status: 200,
    response: z.object({ items: z.array(SponsorableSchema) }),
    handler: async ({ query }) => ({ items: await membership.sponsorable(query) }),
  });

  api.route({
    method: 'post',
    path: '/v1/pets/:petId/sponsorships',
    tags: ['sponsorship'],
    summary: 'Sponsor a homeless pet',
    description:
      'Buys the pet a membership on the chosen plan with you as payer. Requires a verified e-mail. One sponsor per pet.',
    auth: 'user',
    params: PetParams,
    body: EnrollBody,
    status: 201,
    response: SponsorshipSchema,
    errors: [403, 404, 409],
    handler: ({ actor, params, body, req }) => membership.sponsor(requestCtx(req, actor), params.petId, body.planId),
  });

  api.route({
    method: 'get',
    path: '/v1/me/sponsorships',
    tags: ['sponsorship'],
    summary: 'Pets I sponsor',
    auth: 'user',
    status: 200,
    response: z.object({ items: z.array(SponsorshipSchema) }),
    handler: async ({ actor }) => ({ items: await membership.mySponsorships(actor) }),
  });

  api.route({
    method: 'post',
    path: '/v1/sponsorships/:sponsorshipId/end',
    tags: ['sponsorship'],
    summary: 'Stop sponsoring',
    description: 'The membership stops renewing (or is cancelled if not yet active).',
    auth: 'user',
    params: z.object({ sponsorshipId: z.uuid() }),
    status: 200,
    response: SponsorshipSchema,
    errors: [404, 409],
    handler: ({ actor, params, req }) => membership.endSponsorship(requestCtx(req, actor), params.sponsorshipId),
  });

  api.route({
    method: 'post',
    path: '/v1/admin/membership/plans',
    tags: ['admin'],
    summary: 'Create a plan',
    auth: 'admin',
    body: CreatePlanBody,
    status: 201,
    response: PlanSchema,
    errors: [409],
    handler: ({ body }) => membership.adminCreatePlan(body),
  });

  api.route({
    method: 'patch',
    path: '/v1/admin/membership/plans/:planId',
    tags: ['admin'],
    summary: 'Update a plan',
    auth: 'admin',
    params: PlanParams,
    body: UpdatePlanBody,
    status: 200,
    response: PlanSchema,
    errors: [404],
    handler: ({ params, body }) => membership.adminUpdatePlan(params.planId, body),
  });

  api.route({
    method: 'put',
    path: '/v1/admin/membership/pricing-rules',
    tags: ['admin'],
    summary: 'Set the multi-pet discount rules',
    auth: 'admin',
    body: PricingRulesBody,
    status: 200,
    response: z.object({
      items: z.array(z.object({ fromCount: z.number().int(), discountPercent: z.number().int() })),
    }),
    handler: async ({ body }) => ({ items: await membership.adminSetPricingRules(body.rules) }),
  });

  api.route({
    method: 'post',
    path: '/v1/admin/memberships/:membershipId/activate',
    tags: ['admin'],
    summary: 'Activate a pending membership (pilot)',
    description: 'Billing is not built yet; this starts one paid period for pilots.',
    auth: 'admin',
    params: z.object({ membershipId: z.uuid() }),
    status: 200,
    response: MembershipSchema,
    errors: [404, 409],
    handler: ({ params }) => membership.adminActivate(params.membershipId),
  });
}
