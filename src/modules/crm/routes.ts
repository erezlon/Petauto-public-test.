import { z } from 'zod';
import type { Deps } from '../../deps.js';
import { requestCtx } from '../../lib/request-ctx.js';
import type { ApiRouter } from '../../openapi/route.js';
import {
  ClinicIdParams,
  ClinicPetParams,
  CreateNoteBody,
  CreateTaskBody,
  DashboardSchema,
  NoteParams,
  NoteSchema,
  RecallSchema,
  RecallSentSchema,
  RecallsQuery,
  SendRecallBody,
  TaskParams,
  TaskSchema,
  TasksQuery,
  UpdateNoteBody,
  UpdateTaskBody,
} from './schemas.js';
import { createCrmService } from './service.js';

const STAFF = 'For the clinic’s vets and clinic admins.';
const PATIENT = 'Only for pets whose owner currently shares them with the clinic (the patients list).';

/**
 * Clinic CRM: private notes, team tasks, vaccine recalls and the dashboard.
 * Clinic notes are the clinic's own records: owners do not see them, and
 * there is deliberately no owner-facing endpoint that reveals they exist.
 */
export function registerCrmRoutes(api: ApiRouter, deps: Deps) {
  const crm = createCrmService(deps);
  const tags = ['clinic-crm'];
  const items = <T extends z.ZodType>(item: T) => z.object({ items: z.array(item) });

  api.route({
    method: 'get',
    path: '/v1/clinics/:clinicId/pets/:petId/notes',
    tags,
    summary: 'The clinic’s notes on a patient',
    description: `${STAFF} ${PATIENT} Pinned notes first, then newest first. Audited.`,
    auth: 'user',
    params: ClinicPetParams,
    status: 200,
    response: items(NoteSchema),
    errors: [403, 404],
    handler: async ({ actor, params, req }) => ({
      items: await crm.listNotes(requestCtx(req, actor), params.clinicId, params.petId),
    }),
  });

  api.route({
    method: 'post',
    path: '/v1/clinics/:clinicId/pets/:petId/notes',
    tags,
    summary: 'Add a note on a patient',
    description: `${STAFF} ${PATIENT} The body is encrypted under the pet's key.`,
    auth: 'user',
    params: ClinicPetParams,
    body: CreateNoteBody,
    status: 201,
    response: NoteSchema,
    errors: [403, 404],
    handler: ({ actor, params, body, req }) =>
      crm.createNote(requestCtx(req, actor), params.clinicId, params.petId, body),
  });

  api.route({
    method: 'patch',
    path: '/v1/clinics/:clinicId/pets/:petId/notes/:id',
    tags,
    summary: 'Pin or unpin a note',
    auth: 'user',
    params: NoteParams,
    body: UpdateNoteBody,
    status: 200,
    response: NoteSchema,
    errors: [403, 404],
    handler: ({ actor, params, body, req }) =>
      crm.pinNote(requestCtx(req, actor), params.clinicId, params.petId, params.id, body.pinned),
  });

  api.route({
    method: 'delete',
    path: '/v1/clinics/:clinicId/pets/:petId/notes/:id',
    tags,
    summary: 'Delete a note',
    description: 'Soft delete: the note stops being listed but stays in the clinic’s records.',
    auth: 'user',
    params: NoteParams,
    status: 204,
    errors: [403, 404],
    handler: ({ actor, params, req }) =>
      crm.deleteNote(requestCtx(req, actor), params.clinicId, params.petId, params.id),
  });

  api.route({
    method: 'get',
    path: '/v1/clinics/:clinicId/tasks',
    tags,
    summary: 'The clinic’s task list',
    description: `${STAFF} Open tasks first, soonest due first; tasks without a due date last.`,
    auth: 'user',
    params: ClinicIdParams,
    query: TasksQuery,
    status: 200,
    response: items(TaskSchema),
    errors: [403, 404],
    handler: async ({ actor, params, query, req }) => ({
      items: await crm.listTasks(requestCtx(req, actor), params.clinicId, query),
    }),
  });

  api.route({
    method: 'post',
    path: '/v1/clinics/:clinicId/tasks',
    tags,
    summary: 'Create a task',
    description: `${STAFF} Assigning a task to someone else notifies them.`,
    auth: 'user',
    params: ClinicIdParams,
    body: CreateTaskBody,
    status: 201,
    response: TaskSchema,
    errors: [403, 404],
    handler: ({ actor, params, body, req }) => crm.createTask(requestCtx(req, actor), params.clinicId, body),
  });

  api.route({
    method: 'patch',
    path: '/v1/clinics/:clinicId/tasks/:id',
    tags,
    summary: 'Update a task',
    description: 'Any field. Setting status DONE records doneAt; reassigning notifies the new assignee.',
    auth: 'user',
    params: TaskParams,
    body: UpdateTaskBody,
    status: 200,
    response: TaskSchema,
    errors: [403, 404],
    handler: ({ actor, params, body, req }) => crm.updateTask(requestCtx(req, actor), params.clinicId, params.id, body),
  });

  api.route({
    method: 'delete',
    path: '/v1/clinics/:clinicId/tasks/:id',
    tags,
    summary: 'Delete a task',
    auth: 'user',
    params: TaskParams,
    status: 204,
    errors: [403, 404],
    handler: ({ actor, params, req }) => crm.deleteTask(requestCtx(req, actor), params.clinicId, params.id),
  });

  api.route({
    method: 'get',
    path: '/v1/clinics/:clinicId/recalls',
    tags,
    summary: 'Vaccines due soon or overdue among the clinic’s patients',
    description:
      `${STAFF} One row per pet and vaccine, from the latest record of each vaccine in the shared history, ` +
      'soonest first. lastRecallAt shows when the clinic last reminded the owner.',
    auth: 'user',
    params: ClinicIdParams,
    query: RecallsQuery,
    status: 200,
    response: items(RecallSchema),
    errors: [403, 404],
    handler: async ({ actor, params, query, req }) => ({
      items: await crm.recalls(requestCtx(req, actor), params.clinicId, query.days),
    }),
  });

  api.route({
    method: 'post',
    path: '/v1/clinics/:clinicId/recalls',
    tags,
    summary: 'Send a vaccine recall to the owner',
    description:
      `${STAFF} ${PATIENT} Notifies the owner and records the recall as a completed RECALL task. ` +
      'Refused (409) if the same recall went out in the last 14 days.',
    auth: 'user',
    params: ClinicIdParams,
    body: SendRecallBody,
    status: 201,
    response: RecallSentSchema,
    errors: [403, 404, 409],
    handler: ({ actor, params, body, req }) =>
      crm.sendRecall(requestCtx(req, actor), params.clinicId, body.petId, body.vaccineCode),
  });

  api.route({
    method: 'get',
    path: '/v1/clinics/:clinicId/dashboard',
    tags,
    summary: 'The clinic’s day at a glance',
    description: `${STAFF} Counts for today and this month in the clinic’s time zone, plus recent and upcoming items.`,
    auth: 'user',
    params: ClinicIdParams,
    status: 200,
    response: DashboardSchema,
    errors: [403, 404],
    handler: ({ actor, params, req }) => crm.dashboard(requestCtx(req, actor), params.clinicId),
  });
}
