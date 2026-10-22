import { z } from 'zod';
import type { Deps } from '../../deps.js';
import { CursorQuerySchema } from '../../lib/cursor.js';
import { perIpLimit } from '../../lib/rate-limit.js';
import { requestCtx } from '../../lib/request-ctx.js';
import type { ApiRouter } from '../../openapi/route.js';
import { Timestamp } from '../../openapi/schemas.js';
import { createAttachmentsService } from './attachments.service.js';
import { createEmergencyAccessService } from './emergency.service.js';
import { createGrantsService } from './grants.service.js';
import { createOversightService } from './oversight.service.js';
import {
  AccessLogEntrySchema,
  AccessLogQuery,
  ActingClinicBody,
  ActingClinicQuery,
  AmendVisitBody,
  AttachmentParams,
  AttachmentSchema,
  AttachmentUploadBody,
  AttachmentUploadSchema,
  AttachmentVisitParams,
  ChipLookupQuery,
  ChipLookupSchema,
  CreateVisitBody,
  EmergencyAccessBody,
  EmergencyAccessSchema,
  EmergencyReviewBody,
  EmergencyReviewItemSchema,
  DownloadUrlSchema,
  GrantBody,
  GrantParams,
  GrantSchema,
  ListVisitsQuery,
  MarkInErrorBody,
  PatientSchema,
  PatientsQuery,
  PetIdParams,
  VaccinationSchema,
  VisitPageSchema,
  VisitParams,
  VisitSchema,
} from './schemas.js';
import { createVisitsService } from './visits.service.js';

const SENSITIVE = 'Medical data: every call is authorized per pet and recorded in the audit log, including refusals.';

export function registerRecordRoutes(api: ApiRouter, deps: Deps) {
  const visits = createVisitsService(deps);
  const grants = createGrantsService(deps);
  const attachments = createAttachmentsService(deps);
  const oversight = createOversightService(deps);
  const emergency = createEmergencyAccessService(deps);
  const tags = ['records'];
  const lookupLimiter = perIpLimit(deps, 'chip-lookup', 60);

  // Registered before /v1/pets/:petId so "lookup" is not parsed as an id.
  api.route({
    method: 'get',
    path: '/v1/pets/lookup',
    tags: ['pets', 'records'],
    summary: 'Look up a pet by microchip or member number',
    description:
      'For verified vets (acting for a clinic) and platform admins. By 15-digit microchip (`chip`) or by the ' +
      '8-character PetAuto member number printed on the card (`member`). Minimal result with no owner details. Audited.',
    auth: 'user',
    query: ChipLookupQuery,
    status: 200,
    response: ChipLookupSchema,
    errors: [403, 404],
    middleware: [lookupLimiter],
    handler: ({ actor, query, req }) =>
      oversight.lookupChip(requestCtx(req, actor), { chip: query.chip, member: query.member }, query.clinicId),
  });

  api.route({
    method: 'get',
    path: '/v1/pets/:petId/access-grants',
    tags,
    summary: 'Clinics I have given access to this pet’s records',
    auth: 'user',
    params: PetIdParams,
    status: 200,
    response: z.object({ items: z.array(GrantSchema) }),
    errors: [404],
    handler: async ({ actor, params, req }) => ({ items: await grants.list(requestCtx(req, actor), params.petId) }),
  });

  api.route({
    method: 'post',
    path: '/v1/pets/:petId/access-grants',
    tags,
    summary: 'Give a clinic access to this pet’s records',
    description:
      'Lets the clinic’s verified vets see the pet’s full history and, if canWrite, add records. ' +
      'Requires MEDICAL_DATA_PROCESSING consent. One active grant per clinic.',
    auth: 'user',
    params: PetIdParams,
    body: GrantBody,
    status: 201,
    response: GrantSchema,
    errors: [404, 409],
    handler: ({ actor, params, body, req }) => grants.grant(requestCtx(req, actor), params.petId, body),
  });

  api.route({
    method: 'delete',
    path: '/v1/pets/:petId/access-grants/:grantId',
    tags,
    summary: 'Revoke a clinic’s access',
    description: 'The clinic keeps read access to records it wrote itself (its own clinical record).',
    auth: 'user',
    params: GrantParams,
    status: 204,
    errors: [404],
    handler: ({ actor, params, req }) => grants.revoke(requestCtx(req, actor), params.petId, params.grantId),
  });

  api.route({
    method: 'get',
    path: '/v1/pets/:petId/access-log',
    tags,
    summary: 'Who accessed this pet’s records',
    description: 'The owner’s view of the audit log for their pet.',
    auth: 'user',
    params: PetIdParams,
    query: AccessLogQuery,
    status: 200,
    response: z.object({ items: z.array(AccessLogEntrySchema), nextCursor: z.string().nullable() }),
    errors: [404],
    handler: ({ actor, params, query, req }) => oversight.accessLog(requestCtx(req, actor), params.petId, query),
  });

  api.route({
    method: 'get',
    path: '/v1/pets/:petId/visits',
    tags,
    summary: 'Medical history',
    description: `${SENSITIVE} Newest first. Vets pass clinicId.`,
    auth: 'user',
    params: PetIdParams,
    query: ListVisitsQuery,
    status: 200,
    response: VisitPageSchema,
    errors: [404],
    handler: ({ actor, params, query, req }) => visits.list(requestCtx(req, actor), params.petId, query),
  });

  api.route({
    method: 'post',
    path: '/v1/pets/:petId/visits',
    tags,
    summary: 'Record a visit',
    description: `${SENSITIVE} Vets with write access through an owner grant.`,
    auth: 'user',
    params: PetIdParams,
    body: CreateVisitBody,
    status: 201,
    response: VisitSchema,
    errors: [403, 404],
    handler: ({ actor, params, body, req }) => visits.create(requestCtx(req, actor), params.petId, body),
  });

  api.route({
    method: 'get',
    path: '/v1/pets/:petId/visits/:visitId',
    tags,
    summary: 'One visit',
    description: SENSITIVE,
    auth: 'user',
    params: VisitParams,
    query: ActingClinicQuery,
    status: 200,
    response: VisitSchema,
    errors: [404],
    handler: ({ actor, params, query, req }) =>
      visits.get(requestCtx(req, actor), params.petId, params.visitId, query.clinicId),
  });

  api.route({
    method: 'post',
    path: '/v1/pets/:petId/visits/:visitId/amend',
    tags,
    summary: 'Correct a visit (creates a new version)',
    description: `${SENSITIVE} Records are never edited in place. Only the clinic that wrote the visit can amend it.`,
    auth: 'user',
    params: VisitParams,
    body: AmendVisitBody,
    status: 201,
    response: VisitSchema,
    errors: [403, 404, 409],
    handler: ({ actor, params, body, req }) => visits.amend(requestCtx(req, actor), params.petId, params.visitId, body),
  });

  api.route({
    method: 'post',
    path: '/v1/pets/:petId/visits/:visitId/entered-in-error',
    tags,
    summary: 'Retract a visit recorded by mistake',
    description: `${SENSITIVE} The visit stays in the history, marked as entered in error, with the reason.`,
    auth: 'user',
    params: VisitParams,
    body: MarkInErrorBody,
    status: 200,
    response: VisitSchema,
    errors: [403, 404, 409],
    handler: ({ actor, params, body, req }) =>
      visits.markInError(requestCtx(req, actor), params.petId, params.visitId, body.clinicId, body.reason),
  });

  api.route({
    method: 'get',
    path: '/v1/pets/:petId/vaccinations',
    tags,
    summary: 'Vaccination record',
    description: `${SENSITIVE} From current visit versions, newest first, with next due dates.`,
    auth: 'user',
    params: PetIdParams,
    query: ActingClinicQuery,
    status: 200,
    response: z.object({ items: z.array(VaccinationSchema) }),
    errors: [404],
    handler: async ({ actor, params, query, req }) => ({
      items: await visits.vaccinations(requestCtx(req, actor), params.petId, query.clinicId),
    }),
  });

  api.route({
    method: 'post',
    path: '/v1/visits/:visitId/attachments',
    tags,
    summary: 'Get a signed URL to upload an attachment',
    description: `${SENSITIVE} PDF, images or DICOM up to 25 MB. Upload with PUT, then call …/complete.`,
    auth: 'user',
    params: AttachmentVisitParams,
    body: AttachmentUploadBody,
    status: 201,
    response: AttachmentUploadSchema,
    errors: [403, 404, 409],
    handler: ({ actor, params, body, req }) => attachments.createUpload(requestCtx(req, actor), params.visitId, body),
  });

  api.route({
    method: 'post',
    path: '/v1/visits/:visitId/attachments/:attachmentId/complete',
    tags,
    summary: 'Confirm an attachment upload',
    description: 'The stored object must match the declared type and exact size, otherwise it is rejected and deleted.',
    auth: 'user',
    params: AttachmentParams,
    body: ActingClinicBody,
    status: 200,
    response: AttachmentSchema,
    errors: [403, 404, 409],
    handler: ({ actor, params, body, req }) =>
      attachments.complete(requestCtx(req, actor), params.visitId, params.attachmentId, body.clinicId),
  });

  api.route({
    method: 'get',
    path: '/v1/visits/:visitId/attachments/:attachmentId/download-url',
    tags,
    summary: 'Get a short-lived download URL',
    description: `${SENSITIVE} Valid for 5 minutes.`,
    auth: 'user',
    params: AttachmentParams,
    query: ActingClinicQuery,
    status: 200,
    response: DownloadUrlSchema,
    errors: [404],
    handler: ({ actor, params, query, req }) =>
      attachments.downloadUrl(requestCtx(req, actor), params.visitId, params.attachmentId, query.clinicId),
  });

  api.route({
    method: 'get',
    path: '/v1/clinics/:clinicId/patients',
    tags: ['clinics', 'records'],
    summary: 'Pets whose owners gave this clinic access',
    description: 'For the clinic’s vets and clinic admins. Includes owner contact details. Audited.',
    auth: 'user',
    params: z.object({ clinicId: z.uuid() }),
    query: PatientsQuery,
    status: 200,
    response: z.object({ items: z.array(PatientSchema) }),
    errors: [403],
    handler: async ({ actor, params, query, req }) => ({
      items: await grants.patients(requestCtx(req, actor), params.clinicId, query),
    }),
  });

  api.route({
    method: 'post',
    path: '/v1/pets/:petId/emergency-access',
    tags,
    summary: 'Open a pet’s records in an emergency (break-glass)',
    description:
      'For verified vets when the owner can’t be reached. Gives the clinic full read/write access for 24 hours. ' +
      'The owner is notified immediately and can revoke it; every use is reviewed by an admin; owners can opt a pet out; ' +
      'each vet is capped per day.',
    auth: 'user',
    params: PetIdParams,
    body: EmergencyAccessBody,
    status: 201,
    response: EmergencyAccessSchema,
    errors: [403, 404, 409, 429],
    handler: ({ actor, params, body, req }) =>
      emergency.open(requestCtx(req, actor), params.petId, body.clinicId, body.reason),
  });

  api.route({
    method: 'get',
    path: '/v1/admin/emergency-access',
    tags: ['admin'],
    summary: 'Emergency access review queue',
    auth: 'admin',
    query: z.object({ status: z.enum(['PENDING_REVIEW', 'REVIEWED']).default('PENDING_REVIEW') }),
    status: 200,
    response: z.object({ items: z.array(EmergencyReviewItemSchema) }),
    handler: async ({ actor, query, req }) => ({
      items: await emergency.adminList(requestCtx(req, actor), query.status),
    }),
  });

  api.route({
    method: 'post',
    path: '/v1/admin/emergency-access/:grantId/review',
    tags: ['admin'],
    summary: 'Review an emergency access',
    auth: 'admin',
    params: z.object({ grantId: z.uuid() }),
    body: EmergencyReviewBody,
    status: 204,
    errors: [404, 409],
    handler: ({ actor, params, body, req }) =>
      emergency.review(requestCtx(req, actor), params.grantId, body.outcome, body.note),
  });

  api.route({
    method: 'get',
    path: '/v1/admin/audit',
    tags: ['admin'],
    summary: 'Query the audit log',
    description: 'Metadata only (never medical content). This query is itself audited.',
    auth: 'admin',
    query: z.object({
      petId: z.uuid().optional(),
      actorId: z.uuid().optional(),
      from: z.iso.datetime({ offset: true }).optional(),
      to: z.iso.datetime({ offset: true }).optional(),
      cursor: CursorQuerySchema,
      limit: z.coerce.number().int().min(1).max(200).default(50),
    }),
    status: 200,
    response: z.object({
      items: z.array(
        z
          .object({
            id: z.string(),
            at: Timestamp,
            actorId: z.uuid().nullable(),
            actorRole: z.string(),
            action: z.string(),
            outcome: z.enum(['ALLOWED', 'DENIED']),
            resourceType: z.string(),
            resourceId: z.string().nullable(),
            petId: z.uuid().nullable(),
            clinicId: z.uuid().nullable(),
            requestId: z.string().nullable(),
            ip: z.string().nullable(),
            reason: z.string().nullable(),
            hash: z.string(),
          })
          .meta({ id: 'AuditEntry' }),
      ),
      nextCursor: z.string().nullable(),
    }),
    handler: ({ actor, query, req }) => oversight.adminAudit(requestCtx(req, actor), query),
  });
}
