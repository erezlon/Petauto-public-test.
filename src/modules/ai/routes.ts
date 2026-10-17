import { z } from 'zod';
import type { Deps } from '../../deps.js';
import { InsightsSchema } from '../../lib/ai/provider.js';
import { requestCtx } from '../../lib/request-ctx.js';
import { perIpLimit } from '../../lib/rate-limit.js';
import type { ApiRouter } from '../../openapi/route.js';
import { Timestamp } from '../../openapi/schemas.js';
import { createAiService } from './service.js';

const AiMessageSchema = z
  .object({
    id: z.uuid(),
    role: z.enum(['USER', 'ASSISTANT']),
    kind: z.enum(['chat', 'insights']),
    text: z.string().meta({ description: 'Empty for an insights message' }),
    insights: InsightsSchema.nullable().meta({ id: 'PetInsights' }),
    createdAt: Timestamp,
  })
  .meta({ id: 'AiMessage' });

const LifestyleSchema = z
  .object({
    activity: z.enum(['LOW', 'MODERATE', 'HIGH']).optional(),
    home: z.enum(['APARTMENT', 'HOUSE', 'HOUSE_WITH_YARD', 'FARM']).optional(),
    diet: z.enum(['DRY', 'WET', 'MIXED', 'RAW', 'HOMEMADE']).optional(),
    walksPerDay: z.number().int().min(0).max(10).optional(),
    hoursAlonePerDay: z.number().int().min(0).max(24).optional(),
    livesWith: z
      .array(z.enum(['CHILDREN', 'DOGS', 'CATS', 'OTHER_PETS']))
      .max(4)
      .optional(),
    notes: z.string().trim().max(500).optional(),
  })
  .meta({ id: 'PetLifestyle' });

export function registerAiRoutes(api: ApiRouter, deps: Deps) {
  const ai = createAiService(deps);
  const tags = ['assistant'];
  const limiter = perIpLimit(deps, 'ai', 20);
  const params = z.object({ petId: z.uuid() });

  api.route({
    method: 'get',
    path: '/v1/pets/:petId/assistant',
    tags,
    summary: 'The AI assistant for a pet: availability, consent and conversation',
    auth: 'user',
    params,
    status: 200,
    response: z.object({
      available: z.boolean().meta({ description: 'False when no AI provider is configured on the server' }),
      consented: z.boolean().meta({ description: 'Whether the user gave the AI_ASSISTANT consent' }),
      messages: z.array(AiMessageSchema),
    }),
    errors: [403, 404],
    handler: ({ actor, params, req }) => ai.state(requestCtx(req, actor), params.petId),
  });

  api.route({
    method: 'post',
    path: '/v1/pets/:petId/assistant/insights',
    tags,
    summary: 'Generate "things you should know" for this pet',
    description:
      'Sends the profile, lifestyle and medical record to the AI provider (audited as an export). ' +
      'General guidance, not a diagnosis. Needs the AI_ASSISTANT consent.',
    auth: 'user',
    params,
    status: 201,
    response: AiMessageSchema,
    errors: [403, 404, 422, 429, 502, 503],
    middleware: [limiter],
    handler: ({ actor, params, req }) => ai.insights(requestCtx(req, actor), params.petId),
  });

  api.route({
    method: 'post',
    path: '/v1/pets/:petId/assistant/messages',
    tags,
    summary: 'Ask the assistant a question about this pet',
    auth: 'user',
    params,
    body: z.object({ text: z.string().trim().min(1).max(2000) }).meta({ id: 'AskAssistantRequest' }),
    status: 201,
    response: z.object({ question: AiMessageSchema, answer: AiMessageSchema }),
    errors: [403, 404, 422, 429, 502, 503],
    middleware: [limiter],
    handler: ({ actor, params, body, req }) => ai.ask(requestCtx(req, actor), params.petId, body.text),
  });

  api.route({
    method: 'delete',
    path: '/v1/pets/:petId/assistant',
    tags,
    summary: 'Delete the conversation with the assistant for this pet',
    auth: 'user',
    params,
    status: 204,
    errors: [403, 404],
    handler: ({ actor, params, req }) => ai.clear(requestCtx(req, actor), params.petId),
  });

  api.route({
    method: 'get',
    path: '/v1/pets/:petId/lifestyle',
    tags,
    summary: 'Lifestyle answers used for recommendations',
    auth: 'user',
    params,
    status: 200,
    response: LifestyleSchema,
    errors: [403, 404],
    handler: ({ actor, params, req }) => ai.lifestyle(requestCtx(req, actor), params.petId),
  });

  api.route({
    method: 'put',
    path: '/v1/pets/:petId/lifestyle',
    tags,
    summary: 'Save lifestyle answers',
    auth: 'user',
    params,
    body: LifestyleSchema,
    status: 200,
    response: LifestyleSchema,
    errors: [403, 404],
    handler: ({ actor, params, body, req }) => ai.setLifestyle(requestCtx(req, actor), params.petId, body),
  });
}
