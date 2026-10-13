import { z } from 'zod';
import type { Deps } from '../../deps.js';
import { requestCtx } from '../../lib/request-ctx.js';
import type { ApiRouter } from '../../openapi/route.js';
import {
  AddStaffBody,
  ClinicIdParams,
  ClinicSchema,
  ClinicServicesBody,
  CreateClinicBody,
  MyClinicRoleSchema,
  NearbyClinicSchema,
  NearQuery,
  SearchQuery,
  ServiceSchema,
  SpecialHoursBody,
  StaffParams,
  StaffRoleQuery,
  StaffSchema,
  UpdateClinicBody,
  WeeklyHoursBody,
} from './schemas.js';
import { createClinicsService } from './service.js';

const pageOf = <T extends z.ZodType>(item: T) =>
  z.object({
    items: z.array(item),
    nextCursor: z.string().nullable().meta({ description: 'Pass as cursor for the next page' }),
  });

export function registerClinicRoutes(api: ApiRouter, deps: Deps) {
  const clinics = createClinicsService(deps);
  const tags = ['clinics'];

  api.route({
    method: 'get',
    path: '/v1/clinics/near',
    tags,
    summary: 'Vets near me',
    description:
      'Active clinics within radiusKm (max 50) of a point, nearest first, with geodesic distance. ' +
      'openNow=true filters by Israel local time including holiday hours.',
    auth: 'public',
    query: NearQuery,
    status: 200,
    response: pageOf(NearbyClinicSchema),
    handler: ({ query, req }) => clinics.near(query, req.ctx.locale),
  });

  api.route({
    method: 'get',
    path: '/v1/clinics',
    tags,
    summary: 'Search the clinic directory',
    description:
      'Filter by city slug, free text (name or address in Hebrew, English or Arabic) and service. Sorted by Hebrew name.',
    auth: 'public',
    query: SearchQuery,
    status: 200,
    response: pageOf(ClinicSchema),
    handler: ({ query, req }) => clinics.search(query, req.ctx.locale),
  });

  api.route({
    method: 'get',
    path: '/v1/clinics/:clinicId',
    tags,
    summary: 'Clinic details',
    description: 'Inactive clinics are only visible to their clinic admins and platform admins.',
    auth: 'optional',
    params: ClinicIdParams,
    status: 200,
    response: ClinicSchema,
    errors: [404],
    handler: ({ actor, params, req }) => clinics.get(actor, params.clinicId, req.ctx.locale),
  });

  api.route({
    method: 'get',
    path: '/v1/services',
    tags,
    summary: 'Service catalog',
    auth: 'public',
    status: 200,
    response: z.object({ items: z.array(ServiceSchema) }),
    handler: async () => ({ items: await clinics.listServices() }),
  });

  api.route({
    method: 'post',
    path: '/v1/clinics',
    tags: ['clinics', 'admin'],
    summary: 'Create a clinic',
    auth: 'admin',
    body: CreateClinicBody,
    status: 201,
    response: ClinicSchema,
    handler: ({ body, req }) => clinics.create(body, req.ctx.locale),
  });

  api.route({
    method: 'patch',
    path: '/v1/clinics/:clinicId',
    tags,
    summary: 'Update clinic details',
    auth: 'user',
    params: ClinicIdParams,
    body: UpdateClinicBody,
    status: 200,
    response: ClinicSchema,
    errors: [403, 404],
    handler: ({ actor, params, body, req }) => clinics.update(actor, params.clinicId, body, req.ctx.locale),
  });

  api.route({
    method: 'put',
    path: '/v1/clinics/:clinicId/hours',
    tags,
    summary: 'Replace weekly opening hours',
    auth: 'user',
    params: ClinicIdParams,
    body: WeeklyHoursBody,
    status: 200,
    response: ClinicSchema,
    errors: [403, 404],
    handler: ({ actor, params, body, req }) => clinics.replaceHours(actor, params.clinicId, body.hours, req.ctx.locale),
  });

  api.route({
    method: 'put',
    path: '/v1/clinics/:clinicId/special-hours',
    tags,
    summary: 'Replace upcoming holiday / special hours',
    auth: 'user',
    params: ClinicIdParams,
    body: SpecialHoursBody,
    status: 200,
    response: ClinicSchema,
    errors: [403, 404],
    handler: ({ actor, params, body, req }) =>
      clinics.replaceSpecialHours(actor, params.clinicId, body.days, req.ctx.locale),
  });

  api.route({
    method: 'put',
    path: '/v1/clinics/:clinicId/services',
    tags,
    summary: 'Replace the services a clinic offers',
    auth: 'user',
    params: ClinicIdParams,
    body: ClinicServicesBody,
    status: 200,
    response: ClinicSchema,
    errors: [403, 404],
    handler: ({ actor, params, body, req }) =>
      clinics.replaceServices(actor, params.clinicId, body.services, req.ctx.locale),
  });

  api.route({
    method: 'get',
    path: '/v1/clinics/:clinicId/staff',
    tags,
    summary: 'List clinic staff',
    auth: 'user',
    params: ClinicIdParams,
    status: 200,
    response: z.object({ items: z.array(StaffSchema) }),
    errors: [403, 404],
    handler: async ({ actor, params }) => ({ items: await clinics.listStaff(actor, params.clinicId) }),
  });

  api.route({
    method: 'post',
    path: '/v1/clinics/:clinicId/staff',
    tags,
    summary: 'Add a vet or clinic admin by e-mail',
    auth: 'user',
    params: ClinicIdParams,
    body: AddStaffBody,
    status: 201,
    response: StaffSchema,
    errors: [403, 404, 409],
    handler: ({ actor, params, body, req }) =>
      clinics.addStaff(requestCtx(req, actor), params.clinicId, body.email, body.role),
  });

  api.route({
    method: 'delete',
    path: '/v1/clinics/:clinicId/staff/:userId',
    tags,
    summary: 'Remove a staff role',
    description: 'A clinic admin cannot remove the last clinic admin.',
    auth: 'user',
    params: StaffParams,
    query: StaffRoleQuery,
    status: 204,
    errors: [403, 404, 409],
    handler: ({ actor, params, query, req }) =>
      clinics.removeStaff(requestCtx(req, actor), params.clinicId, params.userId, query.role),
  });

  api.route({
    method: 'get',
    path: '/v1/me/clinics',
    tags: ['users', 'clinics'],
    summary: 'Clinics where I work',
    auth: 'user',
    status: 200,
    response: z.object({ items: z.array(MyClinicRoleSchema) }),
    handler: async ({ actor }) => ({ items: await clinics.myClinics(actor) }),
  });
}
