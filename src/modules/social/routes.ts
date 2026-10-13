import { z } from 'zod';
import { perIpLimit } from '../../lib/rate-limit.js';
import type { Deps } from '../../deps.js';
import { CursorQuerySchema } from '../../lib/cursor.js';
import { LocaleSchema } from '../../lib/i18n/index.js';
import type { ApiRouter } from '../../openapi/route.js';
import { Timestamp } from '../../openapi/schemas.js';
import { createSocialService } from './service.js';

const Author = z.object({ id: z.uuid(), displayName: z.string().meta({ description: 'First name and last initial' }) });
const Dir = z.enum(['rtl', 'ltr']).meta({ description: 'Detected from the text; render with this direction' });

const PostSchema = z
  .object({
    id: z.uuid(),
    author: Author,
    body: z.string(),
    lang: LocaleSchema.nullable(),
    dir: Dir,
    pet: z.object({ id: z.uuid(), name: z.string(), species: z.string() }).nullable(),
    commentCount: z.number().int(),
    mine: z.boolean(),
    createdAt: Timestamp,
  })
  .meta({ id: 'Post' });

const CommentSchema = z
  .object({
    id: z.uuid(),
    postId: z.uuid(),
    author: Author,
    body: z.string(),
    dir: Dir,
    mine: z.boolean(),
    createdAt: Timestamp,
  })
  .meta({ id: 'Comment' });

const ReportBody = z
  .object({
    reason: z.enum(['SPAM', 'ABUSE', 'ANIMAL_CRUELTY', 'MISINFORMATION', 'OTHER']),
    note: z.string().trim().max(500).optional(),
  })
  .meta({ id: 'ContentReportRequest' });

const PageQuery = z.object({ cursor: CursorQuerySchema, limit: z.coerce.number().int().min(1).max(50).default(20) });

export function registerSocialRoutes(api: ApiRouter, deps: Deps) {
  const social = createSocialService(deps);
  const tags = ['social'];
  const postLimiter = perIpLimit(deps, 'posts', 10);
  const commentLimiter = perIpLimit(deps, 'comments', 30);
  const PostParams = z.object({ postId: z.uuid() });

  api.route({
    method: 'get',
    path: '/v1/feed',
    tags,
    summary: 'Community feed, newest first',
    auth: 'user',
    query: PageQuery,
    status: 200,
    response: z.object({ items: z.array(PostSchema), nextCursor: z.string().nullable() }),
    handler: ({ actor, query }) => social.feed(actor, query),
  });

  api.route({
    method: 'post',
    path: '/v1/posts',
    tags,
    summary: 'Write a post',
    description: 'Requires a verified e-mail. Optionally tag one of your pets.',
    auth: 'user',
    body: z
      .object({ body: z.string().trim().min(1).max(2000), lang: LocaleSchema.optional(), petId: z.uuid().optional() })
      .meta({ id: 'CreatePostRequest' }),
    status: 201,
    response: PostSchema,
    errors: [403],
    middleware: [postLimiter],
    handler: ({ actor, body }) => social.create(actor, body),
  });

  api.route({
    method: 'get',
    path: '/v1/posts/:postId',
    tags,
    summary: 'One post',
    auth: 'user',
    params: PostParams,
    status: 200,
    response: PostSchema,
    errors: [404],
    handler: ({ actor, params }) => social.get(actor, params.postId),
  });

  api.route({
    method: 'delete',
    path: '/v1/posts/:postId',
    tags,
    summary: 'Delete a post (author or admin)',
    auth: 'user',
    params: PostParams,
    status: 204,
    errors: [404],
    handler: ({ actor, params }) => social.remove(actor, params.postId),
  });

  api.route({
    method: 'get',
    path: '/v1/posts/:postId/comments',
    tags,
    summary: 'Comments, oldest first',
    auth: 'user',
    params: PostParams,
    query: PageQuery,
    status: 200,
    response: z.object({ items: z.array(CommentSchema), nextCursor: z.string().nullable() }),
    errors: [404],
    handler: ({ actor, params, query }) => social.comments(actor, params.postId, query),
  });

  api.route({
    method: 'post',
    path: '/v1/posts/:postId/comments',
    tags,
    summary: 'Comment on a post',
    auth: 'user',
    params: PostParams,
    body: z.object({ body: z.string().trim().min(1).max(1000) }).meta({ id: 'CreateCommentRequest' }),
    status: 201,
    response: CommentSchema,
    errors: [403, 404],
    middleware: [commentLimiter],
    handler: ({ actor, params, body }) => social.comment(actor, params.postId, body.body),
  });

  api.route({
    method: 'delete',
    path: '/v1/comments/:commentId',
    tags,
    summary: 'Delete a comment (author or admin)',
    auth: 'user',
    params: z.object({ commentId: z.uuid() }),
    status: 204,
    errors: [404],
    handler: ({ actor, params }) => social.removeComment(actor, params.commentId),
  });

  api.route({
    method: 'post',
    path: '/v1/posts/:postId/report',
    tags,
    summary: 'Report a post',
    description: 'Content reported by 3 different people is hidden until a moderator reviews it.',
    auth: 'user',
    params: PostParams,
    body: ReportBody,
    status: 204,
    errors: [404, 409],
    middleware: [commentLimiter],
    handler: ({ actor, params, body }) => social.report(actor, 'POST', params.postId, body.reason, body.note),
  });

  api.route({
    method: 'post',
    path: '/v1/comments/:commentId/report',
    tags,
    summary: 'Report a comment',
    auth: 'user',
    params: z.object({ commentId: z.uuid() }),
    body: ReportBody,
    status: 204,
    errors: [404, 409],
    middleware: [commentLimiter],
    handler: ({ actor, params, body }) => social.report(actor, 'COMMENT', params.commentId, body.reason, body.note),
  });

  api.route({
    method: 'get',
    path: '/v1/admin/moderation',
    tags: ['admin'],
    summary: 'Reported content awaiting review',
    auth: 'admin',
    status: 200,
    response: z.object({
      items: z.array(
        z.object({
          targetType: z.enum(['POST', 'COMMENT']),
          targetId: z.uuid(),
          reportCount: z.number().int(),
          reasons: z.array(z.string()),
          notes: z.array(z.string()),
          body: z.string(),
          status: z.enum(['VISIBLE', 'HIDDEN']),
          authorId: z.uuid().nullable(),
          firstReportedAt: Timestamp,
        }),
      ),
    }),
    handler: async () => ({ items: await social.moderationQueue() }),
  });

  api.route({
    method: 'post',
    path: '/v1/admin/moderation/resolve',
    tags: ['admin'],
    summary: 'Hide reported content, or dismiss the reports',
    auth: 'admin',
    body: z.object({
      targetType: z.enum(['POST', 'COMMENT']),
      targetId: z.uuid(),
      action: z.enum(['HIDE', 'DISMISS']),
    }),
    status: 204,
    handler: ({ actor, body }) => social.resolve(actor, body.targetType, body.targetId, body.action),
  });
}
