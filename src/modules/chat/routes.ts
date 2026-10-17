import { z } from 'zod';
import type { Deps } from '../../deps.js';
import { perIpLimit } from '../../lib/rate-limit.js';
import type { ApiRouter } from '../../openapi/route.js';
import { Timestamp } from '../../openapi/schemas.js';
import { createChatService } from './service.js';

const MessageSchema = z
  .object({
    id: z.uuid(),
    body: z.string().meta({ description: 'Empty when deleted' }),
    deleted: z.boolean(),
    dir: z.enum(['rtl', 'ltr']).meta({ description: 'Detected from the text; render with this direction' }),
    mine: z.boolean(),
    createdAt: Timestamp,
  })
  .meta({ id: 'ChatMessage' });

const ConversationSchema = z
  .object({
    id: z.uuid(),
    other: z.object({
      id: z.uuid(),
      displayName: z.string().meta({ description: 'First name and last initial' }),
      active: z.boolean().meta({ description: 'False once the other account is suspended or deleted' }),
    }),
    lostReport: z
      .object({ id: z.uuid(), petName: z.string() })
      .nullable()
      .meta({ description: 'The lost-pet report the chat started from, if any' }),
    lastMessage: MessageSchema.nullable(),
    unreadCount: z.number().int(),
    blockedByMe: z.boolean(),
    canSend: z.boolean().meta({ description: 'False if either side blocked the other, or the other account is gone' }),
    createdAt: Timestamp,
  })
  .meta({ id: 'Conversation' });

export function registerChatRoutes(api: ApiRouter, deps: Deps) {
  const chat = createChatService(deps);
  const tags = ['chat'];
  const openLimiter = perIpLimit(deps, 'conversations', 20);
  const messageLimiter = perIpLimit(deps, 'messages', 60);
  const Params = z.object({ conversationId: z.uuid() });

  api.route({
    method: 'get',
    path: '/v1/conversations',
    tags,
    summary: 'My conversations, most recent first',
    description: 'Only conversations with at least one message. Poll this for unread counts.',
    auth: 'user',
    status: 200,
    response: z.object({ items: z.array(ConversationSchema), unreadTotal: z.number().int() }),
    handler: ({ actor }) => chat.list(actor),
  });

  api.route({
    method: 'post',
    path: '/v1/conversations',
    tags,
    summary: 'Start (or reopen) a conversation',
    description:
      'With a user (for example a post author), or with the owner of an open lost-pet report, whose identity ' +
      'is not revealed until the conversation exists. One conversation per pair of users. Requires a verified e-mail.',
    auth: 'user',
    body: z
      .object({ userId: z.uuid().optional(), lostReportId: z.uuid().optional() })
      .refine((b) => (b.userId ? 1 : 0) + (b.lostReportId ? 1 : 0) === 1, {
        message: 'Give exactly one of userId or lostReportId',
      })
      .meta({ id: 'OpenConversationRequest' }),
    status: 200,
    response: ConversationSchema,
    errors: [403, 404, 409],
    middleware: [openLimiter],
    handler: ({ actor, body }) => chat.open(actor, body),
  });

  api.route({
    method: 'get',
    path: '/v1/conversations/:conversationId',
    tags,
    summary: 'One conversation',
    auth: 'user',
    params: Params,
    status: 200,
    response: ConversationSchema,
    errors: [404],
    handler: ({ actor, params }) => chat.get(actor, params.conversationId),
  });

  api.route({
    method: 'get',
    path: '/v1/conversations/:conversationId/messages',
    tags,
    summary: 'Messages, oldest first',
    description:
      'Without cursors: the latest `limit` messages. `before` (a message id) pages back through history; ' +
      '`after` returns only newer messages, for polling.',
    auth: 'user',
    params: Params,
    query: z.object({
      before: z.uuid().optional(),
      after: z.uuid().optional(),
      limit: z.coerce.number().int().min(1).max(100).default(50),
    }),
    status: 200,
    response: z.object({ items: z.array(MessageSchema), hasMore: z.boolean() }),
    errors: [404],
    handler: ({ actor, params, query }) => chat.messages(actor, params.conversationId, query),
  });

  api.route({
    method: 'post',
    path: '/v1/conversations/:conversationId/messages',
    tags,
    summary: 'Send a message',
    auth: 'user',
    params: Params,
    body: z.object({ body: z.string().trim().min(1).max(2000) }).meta({ id: 'SendMessageRequest' }),
    status: 201,
    response: MessageSchema,
    errors: [403, 404],
    middleware: [messageLimiter],
    handler: ({ actor, params, body }) => chat.send(actor, params.conversationId, body.body),
  });

  api.route({
    method: 'post',
    path: '/v1/conversations/:conversationId/read',
    tags,
    summary: 'Mark the conversation as read',
    auth: 'user',
    params: Params,
    status: 204,
    errors: [404],
    handler: ({ actor, params }) => chat.markRead(actor, params.conversationId),
  });

  for (const [action, blocked] of [
    ['block', true],
    ['unblock', false],
  ] as const) {
    api.route({
      method: 'post',
      path: `/v1/conversations/:conversationId/${action}`,
      tags,
      summary: blocked ? 'Block the other person (no messages either way)' : 'Lift my block',
      auth: 'user',
      params: Params,
      status: 200,
      response: ConversationSchema,
      errors: [404],
      handler: ({ actor, params }) => chat.setBlocked(actor, params.conversationId, blocked),
    });
  }
}
