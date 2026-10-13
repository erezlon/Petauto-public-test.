import { z } from 'zod';
import type { Deps } from '../../deps.js';
import { requestCtx } from '../../lib/request-ctx.js';
import type { ApiRouter } from '../../openapi/route.js';
import { CreatePetBody, PetSchema } from '../pets/schemas.js';
import { createPetsService } from '../pets/service.js';
import {
  AdoptBody,
  CreateOrganizationBody,
  MyOrgSchema,
  OrganizationSchema,
  OrgParams,
  OrgPetParams,
  OrgReviewBody,
  OrgStaffBody,
  OrgStaffParams,
  OrgStaffSchema,
} from './schemas.js';
import { createOrganizationsService } from './service.js';

export function registerOrganizationRoutes(api: ApiRouter, deps: Deps) {
  const orgs = createOrganizationsService(deps);
  const pets = createPetsService(deps);
  const tags = ['organizations'];

  api.route({
    method: 'post',
    path: '/v1/organizations',
    tags,
    summary: 'Register a shelter or rescue organization (pending verification)',
    description: 'You become its admin. A platform admin verifies it before it can hold pets or receive sponsorships.',
    auth: 'user',
    body: CreateOrganizationBody,
    status: 201,
    response: OrganizationSchema,
    errors: [403, 409],
    handler: ({ actor, body, req }) => orgs.apply(requestCtx(req, actor), body),
  });

  api.route({
    method: 'get',
    path: '/v1/organizations/:orgId',
    tags,
    summary: 'Organization profile',
    auth: 'optional',
    params: OrgParams,
    status: 200,
    response: OrganizationSchema,
    errors: [404],
    handler: ({ actor, params }) => orgs.get(actor, params.orgId),
  });

  api.route({
    method: 'get',
    path: '/v1/me/organizations',
    tags,
    summary: 'Organizations I belong to',
    auth: 'user',
    status: 200,
    response: z.object({ items: z.array(MyOrgSchema) }),
    handler: async ({ actor }) => ({ items: await orgs.mine(actor) }),
  });

  api.route({
    method: 'get',
    path: '/v1/organizations/:orgId/staff',
    tags,
    summary: 'Organization staff',
    auth: 'user',
    params: OrgParams,
    status: 200,
    response: z.object({ items: z.array(OrgStaffSchema) }),
    errors: [403, 404],
    handler: async ({ actor, params }) => ({ items: await orgs.listStaff(actor, params.orgId) }),
  });

  api.route({
    method: 'post',
    path: '/v1/organizations/:orgId/staff',
    tags,
    summary: 'Add a staff member by e-mail',
    auth: 'user',
    params: OrgParams,
    body: OrgStaffBody,
    status: 201,
    response: OrgStaffSchema,
    errors: [403, 404, 409],
    handler: ({ actor, params, body }) => orgs.addStaff(actor, params.orgId, body.email, body.role),
  });

  api.route({
    method: 'delete',
    path: '/v1/organizations/:orgId/staff/:userId',
    tags,
    summary: 'Remove a staff member',
    auth: 'user',
    params: OrgStaffParams,
    status: 204,
    errors: [403, 404, 409],
    handler: ({ actor, params }) => orgs.removeStaff(actor, params.orgId, params.userId),
  });

  api.route({
    method: 'post',
    path: '/v1/organizations/:orgId/pets',
    tags: ['organizations', 'pets'],
    summary: 'Register a homeless pet in the organization’s care',
    description:
      'Manage it afterwards with the regular /v1/pets/{petId} endpoints; set listedForSponsorship to offer it to sponsors.',
    auth: 'user',
    params: OrgParams,
    body: CreatePetBody,
    status: 201,
    response: PetSchema,
    errors: [403, 404, 409],
    handler: async ({ actor, params, body }) => {
      await orgs.requireStaff(actor, params.orgId);
      return pets.create(actor, body, { organizationId: params.orgId });
    },
  });

  api.route({
    method: 'get',
    path: '/v1/organizations/:orgId/pets',
    tags: ['organizations', 'pets'],
    summary: 'Pets in the organization’s care',
    auth: 'user',
    params: OrgParams,
    status: 200,
    response: z.object({ items: z.array(PetSchema) }),
    errors: [403, 404],
    handler: async ({ actor, params }) => {
      await orgs.requireStaff(actor, params.orgId);
      return { items: await pets.listForOrganization(params.orgId) };
    },
  });

  api.route({
    method: 'post',
    path: '/v1/organizations/:orgId/pets/:petId/adopt',
    tags: ['organizations', 'pets'],
    summary: 'Hand a pet over to its adopter',
    description:
      'Custody moves to the adopter; clinic access is revoked; an active sponsorship ends (its membership runs to the end of the paid period without renewing).',
    auth: 'user',
    params: OrgPetParams,
    body: AdoptBody,
    status: 200,
    response: z.object({ petId: z.uuid(), ownerId: z.uuid() }),
    errors: [403, 404, 409],
    handler: ({ actor, params, body, req }) =>
      orgs.adopt(requestCtx(req, actor), params.orgId, params.petId, body.adopterEmail),
  });

  api.route({
    method: 'get',
    path: '/v1/admin/organizations',
    tags: ['admin'],
    summary: 'Organizations by status',
    auth: 'admin',
    query: z.object({ status: z.enum(['PENDING', 'VERIFIED', 'REJECTED', 'SUSPENDED']).default('PENDING') }),
    status: 200,
    response: z.object({ items: z.array(OrganizationSchema) }),
    handler: async ({ query }) => ({ items: await orgs.adminList(query.status) }),
  });

  api.route({
    method: 'post',
    path: '/v1/admin/organizations/:orgId/review',
    tags: ['admin'],
    summary: 'Verify, reject or suspend an organization',
    description: 'Anything but VERIFIED removes its pets from the sponsorship listing.',
    auth: 'admin',
    params: OrgParams,
    body: OrgReviewBody,
    status: 200,
    response: OrganizationSchema,
    errors: [404],
    handler: ({ actor, params, body, req }) => orgs.adminReview(requestCtx(req, actor), params.orgId, body.decision),
  });
}
