import express, { type RequestHandler } from 'express';
import { z } from 'zod';
import type { Deps } from '../../deps.js';
import { perIpLimit } from '../../lib/rate-limit.js';
import { requestCtx } from '../../lib/request-ctx.js';
import type { ApiRouter } from '../../openapi/route.js';
import { ActingClinicQuery, PetIdParams } from '../records/schemas.js';
import { CreateTriageBody, TriageNoteSchema, TriageParams } from './schemas.js';
import { createTriageService } from './service.js';

const SENSITIVE = 'Medical data: every call is authorized per pet and recorded in the audit log, including refusals.';

/** Four base64 photos of 1.5 MB plus the description; the API's default JSON limit is far smaller. */
const TRIAGE_BODY_LIMIT = '10mb';
const triageJson = express.json({ limit: TRIAGE_BODY_LIMIT });
const TRIAGE_POST_PATH = /^\/v1\/pets\/[^/]+\/triage\/?$/;

/**
 * Mounted before the app-wide JSON parser (which then skips the already-read
 * body): only the triage request may carry photos.
 */
export const triageBodyParser: RequestHandler = (req, res, next) =>
  req.method === 'POST' && TRIAGE_POST_PATH.test(req.path) ? triageJson(req, res, next) : next();

export function registerTriageRoutes(api: ApiRouter, deps: Deps) {
  const triage = createTriageService(deps);
  const tags = ['triage'];
  const limiter = perIpLimit(deps, 'triage', 20);

  api.route({
    method: 'post',
    path: '/v1/pets/:petId/triage',
    tags,
    summary: 'Ask the triage assistant about a case (vets)',
    description:
      `${SENSITIVE} For verified vets with write access through an owner grant, acting for clinicId. ` +
      'The description, photos and the pet’s record go to the AI provider (audited as an export); the answer is ' +
      'clinical decision support for the vet, never a diagnosis. The note is kept on the pet’s file, where the ' +
      'owner sees it and is notified. Capped per vet per day.',
    auth: 'user',
    params: PetIdParams,
    body: CreateTriageBody,
    status: 201,
    response: TriageNoteSchema,
    errors: [403, 404, 413, 422, 429, 502, 503],
    middleware: [limiter],
    handler: ({ actor, params, body, req }) => triage.create(requestCtx(req, actor), params.petId, body),
  });

  api.route({
    method: 'get',
    path: '/v1/pets/:petId/triage',
    tags,
    summary: 'Triage notes on this pet',
    description: `${SENSITIVE} Newest first, at most 50. Vets pass clinicId; owners see every note on their pet.`,
    auth: 'user',
    params: PetIdParams,
    query: ActingClinicQuery,
    status: 200,
    response: z.object({ items: z.array(TriageNoteSchema) }),
    errors: [404],
    handler: ({ actor, params, query, req }) => triage.list(requestCtx(req, actor), params.petId, query.clinicId),
  });

  api.route({
    method: 'get',
    path: '/v1/pets/:petId/triage/:triageId',
    tags,
    summary: 'One triage note',
    description: SENSITIVE,
    auth: 'user',
    params: TriageParams,
    query: ActingClinicQuery,
    status: 200,
    response: TriageNoteSchema,
    errors: [404],
    handler: ({ actor, params, query, req }) =>
      triage.get(requestCtx(req, actor), params.petId, params.triageId, query.clinicId),
  });
}
