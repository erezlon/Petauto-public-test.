import { z } from 'zod';
import type { Deps } from '../../deps.js';
import type { ApiRouter } from '../../openapi/route.js';
import { page } from '../../openapi/schemas.js';
import { AdminDataRequestSchema, AdminDataRequestsQuery, DataRequestSchema, ErasureBody } from './schemas.js';
import { createPrivacyService } from './service.js';

export function registerPrivacyRoutes(api: ApiRouter, deps: Deps) {
  const privacy = createPrivacyService(deps);
  const tags = ['privacy'];

  api.route({
    method: 'post',
    path: '/v1/me/data-export',
    tags,
    summary: 'Request a copy of all my data',
    description: 'Processed asynchronously; poll GET /v1/me/data-requests for the download link.',
    auth: 'user',
    status: 202,
    response: DataRequestSchema,
    errors: [409],
    handler: ({ actor }) => privacy.requestExport(actor.id),
  });

  api.route({
    method: 'get',
    path: '/v1/me/data-requests',
    tags,
    summary: 'My export and erasure requests',
    auth: 'user',
    status: 200,
    response: z.object({ items: z.array(DataRequestSchema) }),
    handler: async ({ actor }) => ({ items: await privacy.list(actor.id) }),
  });

  api.route({
    method: 'post',
    path: '/v1/me/erasure',
    tags,
    summary: 'Delete my account',
    description: `Requires the current password. Erasure runs after a ${deps.config.ERASURE_GRACE_DAYS}-day grace period and can be cancelled until then.`,
    auth: 'user',
    body: ErasureBody,
    status: 202,
    response: DataRequestSchema,
    errors: [409],
    handler: ({ actor, body }) => privacy.requestErasure(actor.id, body.password),
  });

  api.route({
    method: 'post',
    path: '/v1/me/erasure/cancel',
    tags,
    summary: 'Cancel a scheduled account deletion',
    auth: 'user',
    status: 200,
    response: DataRequestSchema,
    errors: [409],
    handler: ({ actor }) => privacy.cancelErasure(actor.id),
  });

  api.route({
    method: 'get',
    path: '/v1/admin/data-requests',
    tags: ['admin'],
    summary: 'List privacy requests',
    auth: 'admin',
    query: AdminDataRequestsQuery,
    status: 200,
    response: page(AdminDataRequestSchema),
    handler: ({ query }) => privacy.adminList(query),
  });
}
