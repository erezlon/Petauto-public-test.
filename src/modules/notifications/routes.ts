import { z } from 'zod';
import type { Deps } from '../../deps.js';
import { CursorQuerySchema } from '../../lib/cursor.js';
import type { ApiRouter } from '../../openapi/route.js';
import { Timestamp } from '../../openapi/schemas.js';
import { createNotificationsService, NOTIFICATION_TYPES } from './service.js';

const NotificationSchema = z
  .object({
    id: z.uuid(),
    type: z.enum(NOTIFICATION_TYPES),
    data: z.record(z.string(), z.unknown()).meta({ description: 'Ids and display names; never medical content' }),
    read: z.boolean(),
    createdAt: Timestamp,
  })
  .meta({ id: 'Notification' });

export function registerNotificationRoutes(api: ApiRouter, deps: Deps) {
  const notifications = createNotificationsService(deps);
  const tags = ['notifications'];

  api.route({
    method: 'get',
    path: '/v1/me/notifications',
    tags,
    summary: 'My notifications, newest first',
    auth: 'user',
    query: z.object({
      unreadOnly: z
        .enum(['true', 'false'])
        .transform((v) => v === 'true')
        .optional(),
      cursor: CursorQuerySchema,
      limit: z.coerce.number().int().min(1).max(100).default(30),
    }),
    status: 200,
    response: z.object({
      items: z.array(NotificationSchema),
      unreadCount: z.number().int(),
      nextCursor: z.string().nullable(),
    }),
    handler: ({ actor, query }) => notifications.list(actor.id, query),
  });

  api.route({
    method: 'post',
    path: '/v1/me/notifications/:notificationId/read',
    tags,
    summary: 'Mark a notification as read',
    auth: 'user',
    params: z.object({ notificationId: z.uuid() }),
    status: 204,
    errors: [404],
    handler: ({ actor, params }) => notifications.markRead(actor.id, params.notificationId),
  });

  api.route({
    method: 'post',
    path: '/v1/me/notifications/read-all',
    tags,
    summary: 'Mark all notifications as read',
    auth: 'user',
    status: 204,
    handler: ({ actor }) => notifications.markAllRead(actor.id),
  });
}
