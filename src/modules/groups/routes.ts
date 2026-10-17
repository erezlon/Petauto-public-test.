import { z } from 'zod';
import type { Deps } from '../../deps.js';
import { LatLngSchema } from '../../lib/geo.js';
import { perIpLimit } from '../../lib/rate-limit.js';
import type { ApiRouter } from '../../openapi/route.js';
import { Timestamp } from '../../openapi/schemas.js';
import { createGroupsService } from './service.js';

const GroupSchema = z
  .object({
    id: z.uuid(),
    kind: z.enum(['COMMUNITY', 'DOG_PARK']),
    name: z.string(),
    description: z.string().nullable(),
    citySlug: z.string().nullable(),
    location: LatLngSchema.nullable().meta({ description: 'Dog parks only' }),
    distanceKm: z.number().nullable().meta({ description: 'From the given location, when one was given' }),
    memberCount: z.number().int(),
    joined: z.boolean(),
    unreadCount: z.number().int(),
    lastMessageAt: Timestamp.nullable(),
    createdAt: Timestamp,
  })
  .meta({ id: 'ChatGroup' });

const GroupMessageSchema = z
  .object({
    id: z.uuid(),
    body: z.string().meta({ description: 'Empty when deleted' }),
    deleted: z.boolean(),
    dir: z.enum(['rtl', 'ltr']),
    mine: z.boolean(),
    author: z.object({ id: z.uuid(), displayName: z.string() }),
    createdAt: Timestamp,
  })
  .meta({ id: 'GroupMessage' });

export function registerGroupRoutes(api: ApiRouter, deps: Deps) {
  const groups = createGroupsService(deps);
  const tags = ['groups'];
  const createLimiter = perIpLimit(deps, 'groups', 10);
  const messageLimiter = perIpLimit(deps, 'group-messages', 60);
  const Params = z.object({ groupId: z.uuid() });

  api.route({
    method: 'get',
    path: '/v1/groups',
    tags,
    summary: 'Find groups and dog parks',
    description: 'With lat/lng, dog parks within `radiusKm` come first, nearest first.',
    auth: 'user',
    query: z.object({
      kind: z.enum(['COMMUNITY', 'DOG_PARK']).optional(),
      q: z.string().trim().min(1).max(100).optional(),
      lat: z.coerce.number().min(-90).max(90).optional(),
      lng: z.coerce.number().min(-180).max(180).optional(),
      radiusKm: z.coerce.number().min(1).max(200).default(15),
    }),
    status: 200,
    response: z.object({ items: z.array(GroupSchema) }),
    handler: ({ actor, query }) =>
      groups.list(actor, {
        kind: query.kind,
        q: query.q,
        radiusKm: query.radiusKm,
        ...(query.lat !== undefined && query.lng !== undefined ? { near: { lat: query.lat, lng: query.lng } } : {}),
      }),
  });

  api.route({
    method: 'get',
    path: '/v1/me/groups',
    tags,
    summary: 'Groups I joined, with unread counts',
    auth: 'user',
    status: 200,
    response: z.object({ items: z.array(GroupSchema), unreadTotal: z.number().int() }),
    handler: ({ actor }) => groups.mine(actor),
  });

  api.route({
    method: 'post',
    path: '/v1/groups',
    tags,
    summary: 'Start a community group',
    description: 'Requires a verified e-mail. The creator joins automatically. Dog parks are added by the team.',
    auth: 'user',
    body: z
      .object({
        name: z.string().trim().min(3).max(80),
        description: z.string().trim().max(500).optional(),
        citySlug: z.string().trim().max(60).optional(),
      })
      .meta({ id: 'CreateGroupRequest' }),
    status: 201,
    response: GroupSchema,
    errors: [403],
    middleware: [createLimiter],
    handler: ({ actor, body }) => groups.create(actor, body),
  });

  api.route({
    method: 'get',
    path: '/v1/groups/:groupId',
    tags,
    summary: 'One group',
    auth: 'user',
    params: Params,
    status: 200,
    response: GroupSchema,
    errors: [404],
    handler: ({ actor, params }) => groups.get(actor, params.groupId),
  });

  api.route({
    method: 'post',
    path: '/v1/groups/:groupId/join',
    tags,
    summary: 'Join a group',
    auth: 'user',
    params: Params,
    status: 200,
    response: GroupSchema,
    errors: [403, 404],
    handler: ({ actor, params }) => groups.join(actor, params.groupId),
  });

  api.route({
    method: 'post',
    path: '/v1/groups/:groupId/leave',
    tags,
    summary: 'Leave a group',
    auth: 'user',
    params: Params,
    status: 204,
    errors: [404],
    handler: ({ actor, params }) => groups.leave(actor, params.groupId),
  });

  api.route({
    method: 'get',
    path: '/v1/groups/:groupId/messages',
    tags,
    summary: 'Messages, oldest first (members only)',
    description: '`before` pages back through history; `after` returns only newer messages, for polling.',
    auth: 'user',
    params: Params,
    query: z.object({
      before: z.uuid().optional(),
      after: z.uuid().optional(),
      limit: z.coerce.number().int().min(1).max(50).default(50),
    }),
    status: 200,
    response: z.object({ items: z.array(GroupMessageSchema), hasMore: z.boolean() }),
    errors: [403, 404],
    handler: ({ actor, params, query }) => groups.messages(actor, params.groupId, query),
  });

  api.route({
    method: 'post',
    path: '/v1/groups/:groupId/messages',
    tags,
    summary: 'Send a message to the group',
    auth: 'user',
    params: Params,
    body: z.object({ body: z.string().trim().min(1).max(2000) }).meta({ id: 'SendGroupMessageRequest' }),
    status: 201,
    response: GroupMessageSchema,
    errors: [403, 404],
    middleware: [messageLimiter],
    handler: ({ actor, params, body }) => groups.send(actor, params.groupId, body.body),
  });

  api.route({
    method: 'post',
    path: '/v1/groups/:groupId/read',
    tags,
    summary: 'Mark the group as read',
    auth: 'user',
    params: Params,
    status: 204,
    errors: [403, 404],
    handler: ({ actor, params }) => groups.markRead(actor, params.groupId),
  });

  api.route({
    method: 'delete',
    path: '/v1/groups/:groupId/messages/:messageId',
    tags,
    summary: 'Delete my message',
    auth: 'user',
    params: z.object({ groupId: z.uuid(), messageId: z.uuid() }),
    status: 204,
    errors: [404],
    handler: ({ actor, params }) => groups.deleteMessage(actor, params.groupId, params.messageId),
  });
}
