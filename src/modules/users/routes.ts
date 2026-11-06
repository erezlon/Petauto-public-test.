import { z } from 'zod';
import type { Deps } from '../../deps.js';
import type { ApiRouter } from '../../openapi/route.js';
import { page } from '../../openapi/schemas.js';
import {
  AdminUpdateUserBody,
  AdminUserSchema,
  AdminUsersQuery,
  AdminVetSchema,
  AdminVetsQuery,
  ConsentSchema,
  ConsentUpdateBody,
  MeSchema,
  UpdateMeBody,
  VetProfileBody,
  VetProfileSchema,
  VetReviewBody,
} from './schemas.js';
import { PhotoUploadBody, PhotoUploadSchema, SetPhotoBody } from '../pets/schemas.js';
import { createUsersService } from './service.js';
import { AdminDashboardSchema } from '../crm/schemas.js';
import { createCrmService } from '../crm/service.js';

export function registerUserRoutes(api: ApiRouter, deps: Deps) {
  const users = createUsersService(deps);
  const crm = createCrmService(deps);
  const UserIdParams = z.object({ userId: z.uuid() });

  api.route({
    method: 'get',
    path: '/v1/me',
    tags: ['users'],
    summary: 'My profile',
    auth: 'user',
    status: 200,
    response: MeSchema,
    handler: ({ actor }) => users.getMe(actor.id),
  });

  api.route({
    method: 'post',
    path: '/v1/me/photo/upload-url',
    tags: ['users'],
    summary: 'Get a signed URL to upload my profile photo',
    description: 'Upload with PUT and the returned headers, then call PUT /v1/me/photo.',
    auth: 'user',
    body: PhotoUploadBody,
    status: 201,
    response: PhotoUploadSchema,
    handler: ({ actor, body }) => users.createPhotoUpload(actor.id, body.contentType, body.sizeBytes),
  });

  api.route({
    method: 'put',
    path: '/v1/me/photo',
    tags: ['users'],
    summary: 'Attach my uploaded profile photo',
    auth: 'user',
    body: SetPhotoBody,
    status: 200,
    response: MeSchema,
    errors: [400],
    handler: ({ actor, body }) => users.setPhoto(actor.id, body.key),
  });

  api.route({
    method: 'delete',
    path: '/v1/me/photo',
    tags: ['users'],
    summary: 'Remove my profile photo',
    auth: 'user',
    status: 204,
    handler: ({ actor }) => users.removePhoto(actor.id),
  });

  api.route({
    method: 'patch',
    path: '/v1/me',
    tags: ['users'],
    summary: 'Update my profile',
    auth: 'user',
    body: UpdateMeBody,
    status: 200,
    response: MeSchema,
    errors: [409],
    handler: ({ actor, body }) => users.updateMe(actor.id, body),
  });

  api.route({
    method: 'get',
    path: '/v1/me/consents',
    tags: ['users'],
    summary: 'My current consents',
    auth: 'user',
    status: 200,
    response: z.object({ items: z.array(ConsentSchema) }),
    handler: async ({ actor }) => ({
      items: await users.listConsents(actor.id),
    }),
  });

  api.route({
    method: 'post',
    path: '/v1/me/consents',
    tags: ['users'],
    summary: 'Grant or withdraw an optional consent',
    auth: 'user',
    body: ConsentUpdateBody,
    status: 201,
    response: ConsentSchema,
    handler: ({ actor, body }) => users.recordConsent(actor.id, body.type, body.granted),
  });

  api.route({
    method: 'post',
    path: '/v1/me/vet-profile',
    tags: ['users'],
    summary: 'Apply to be listed as a veterinarian',
    description: 'A platform admin verifies the licence manually before the user gets any vet capability.',
    auth: 'user',
    body: VetProfileBody,
    status: 201,
    response: VetProfileSchema,
    errors: [409],
    handler: ({ actor, body }) => users.submitVetProfile(actor.id, body),
  });

  api.route({
    method: 'get',
    path: '/v1/admin/dashboard',
    tags: ['admin'],
    summary: 'Platform counts for the admin home screen',
    auth: 'admin',
    status: 200,
    response: AdminDashboardSchema,
    handler: ({ actor }) => crm.adminDashboard(actor),
  });

  api.route({
    method: 'get',
    path: '/v1/admin/users',
    tags: ['admin'],
    summary: 'List users',
    auth: 'admin',
    query: AdminUsersQuery,
    status: 200,
    response: page(AdminUserSchema),
    handler: ({ query }) => users.adminListUsers(query),
  });

  api.route({
    method: 'patch',
    path: '/v1/admin/users/:userId',
    tags: ['admin'],
    summary: 'Suspend/reactivate a user or change their platform role',
    description: 'Suspending revokes all of the user’s sessions immediately.',
    auth: 'admin',
    params: UserIdParams,
    body: AdminUpdateUserBody,
    status: 200,
    response: AdminUserSchema,
    errors: [404, 409],
    handler: ({ actor, params, body }) => users.adminUpdateUser(actor.id, params.userId, body),
  });

  api.route({
    method: 'get',
    path: '/v1/admin/vets',
    tags: ['admin'],
    summary: 'List vet applications',
    auth: 'admin',
    query: AdminVetsQuery,
    status: 200,
    response: page(AdminVetSchema),
    handler: ({ query }) => users.adminListVets(query),
  });

  api.route({
    method: 'post',
    path: '/v1/admin/vets/:userId/review',
    tags: ['admin'],
    summary: 'Verify or reject a vet licence',
    auth: 'admin',
    params: UserIdParams,
    body: VetReviewBody,
    status: 200,
    response: VetProfileSchema,
    errors: [404, 409],
    handler: ({ actor, params, body }) => users.adminReviewVet(actor.id, params.userId, body.decision),
  });
}
