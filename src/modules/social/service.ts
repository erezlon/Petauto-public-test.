import { z } from 'zod';
import type { Deps } from '../../deps.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { ReportReason } from '../../generated/prisma/enums.js';
import { decodeCursor, encodeCursor } from '../../lib/cursor.js';
import { violatedUniqueIndex } from '../../lib/db.js';
import { AppError, conflict, notFound } from '../../lib/errors.js';
import { detectDirection, type Locale } from '../../lib/i18n/index.js';
import { newId } from '../../lib/ids.js';
import type { Actor } from '../../middleware/authenticate.js';

/** Distinct reports that hide content pending moderator review. */
export const AUTO_HIDE_REPORTS = 3;

const Cursor = z.object({ id: z.uuid() });
const author = { select: { id: true, firstName: true, lastName: true } } as const;
const postInclude = {
  author,
  _count: { select: { comments: { where: { status: 'VISIBLE', deletedAt: null } } } },
} satisfies Prisma.PostInclude;
type PostRow = Prisma.PostGetPayload<{ include: typeof postInclude }>;

/** First name and last initial: enough to recognize, not to identify. */
export const displayName = (a: { firstName: string; lastName: string }) =>
  `${a.firstName} ${a.lastName ? `${a.lastName[0]}.` : ''}`.trim();

export function createSocialService({ db }: Pick<Deps, 'db'>) {
  async function requireVerified(userId: string) {
    const u = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { emailVerified: true } });
    if (!u.emailVerified) throw new AppError(403, 'forbidden', 'Verify your e-mail address before posting');
  }

  async function petTags(rows: { petId: string | null }[]) {
    const ids = [...new Set(rows.map((r) => r.petId).filter((x): x is string => !!x))];
    const pets = await db.pet.findMany({
      where: { id: { in: ids }, deletedAt: null },
      select: { id: true, name: true, species: true },
    });
    return new Map(pets.map((p) => [p.id, p]));
  }

  const postDto = (p: PostRow, pets: Map<string, { id: string; name: string; species: string }>, actor?: Actor) => ({
    id: p.id,
    author: { id: p.author.id, displayName: displayName(p.author) },
    body: p.body,
    lang: p.lang,
    dir: detectDirection(p.body),
    pet: p.petId ? (pets.get(p.petId) ?? null) : null,
    commentCount: p._count.comments,
    mine: actor?.id === p.authorId,
    createdAt: p.createdAt.toISOString(),
  });

  async function visiblePost(postId: string) {
    const post = await db.post.findUnique({ where: { id: postId } });
    if (!post || post.deletedAt || post.status !== 'VISIBLE') throw notFound();
    return post;
  }

  return {
    async feed(actor: Actor, q: { cursor?: string; limit: number }) {
      const after = decodeCursor(Cursor, q.cursor);
      const rows = await db.post.findMany({
        where: { status: 'VISIBLE', deletedAt: null, ...(after ? { id: { lt: after.id } } : {}) },
        include: postInclude,
        orderBy: { id: 'desc' }, // UUIDv7: newest first
        take: q.limit + 1,
      });
      const page = rows.slice(0, q.limit);
      const pets = await petTags(page);
      return {
        items: page.map((p) => postDto(p, pets, actor)),
        nextCursor: rows.length > q.limit ? encodeCursor({ id: page.at(-1)!.id }) : null,
      };
    },

    async create(actor: Actor, body: { body: string; lang?: Locale; petId?: string }) {
      await requireVerified(actor.id);
      if (body.petId) {
        const pet = await db.pet.findUnique({ where: { id: body.petId }, select: { ownerId: true, deletedAt: true } });
        if (!pet || pet.deletedAt || pet.ownerId !== actor.id)
          throw new AppError(400, 'validation_failed', 'You can only tag your own pets');
      }
      const id = newId();
      await db.post.create({
        data: { id, authorId: actor.id, body: body.body, lang: body.lang ?? null, petId: body.petId ?? null },
      });
      const row = await db.post.findUniqueOrThrow({ where: { id }, include: postInclude });
      return postDto(row, await petTags([row]), actor);
    },

    async get(actor: Actor, postId: string) {
      await visiblePost(postId);
      const row = await db.post.findUniqueOrThrow({ where: { id: postId }, include: postInclude });
      return postDto(row, await petTags([row]), actor);
    },

    /** Authors delete their own posts; platform admins delete any. The text is scrubbed. */
    async remove(actor: Actor, postId: string) {
      const post = await db.post.findUnique({ where: { id: postId } });
      if (!post || post.deletedAt) throw notFound();
      if (post.authorId !== actor.id && actor.platformRole !== 'PLATFORM_ADMIN') throw notFound();
      await db.post.update({ where: { id: postId }, data: { deletedAt: new Date(), body: '' } });
    },

    async comments(actor: Actor, postId: string, q: { cursor?: string; limit: number }) {
      await visiblePost(postId);
      const after = decodeCursor(Cursor, q.cursor);
      const rows = await db.comment.findMany({
        where: { postId, status: 'VISIBLE', deletedAt: null, ...(after ? { id: { gt: after.id } } : {}) },
        include: { author },
        orderBy: { id: 'asc' }, // oldest first, like a conversation
        take: q.limit + 1,
      });
      const page = rows.slice(0, q.limit);
      return {
        items: page.map((c) => ({
          id: c.id,
          postId: c.postId,
          author: { id: c.author.id, displayName: displayName(c.author) },
          body: c.body,
          dir: detectDirection(c.body),
          mine: c.authorId === actor.id,
          createdAt: c.createdAt.toISOString(),
        })),
        nextCursor: rows.length > q.limit ? encodeCursor({ id: page.at(-1)!.id }) : null,
      };
    },

    async comment(actor: Actor, postId: string, text: string) {
      await requireVerified(actor.id);
      await visiblePost(postId);
      const id = newId();
      const c = await db.comment.create({ data: { id, postId, authorId: actor.id, body: text }, include: { author } });
      return {
        id: c.id,
        postId,
        author: { id: c.author.id, displayName: displayName(c.author) },
        body: c.body,
        dir: detectDirection(c.body),
        mine: true,
        createdAt: c.createdAt.toISOString(),
      };
    },

    async removeComment(actor: Actor, commentId: string) {
      const c = await db.comment.findUnique({ where: { id: commentId } });
      if (!c || c.deletedAt) throw notFound();
      if (c.authorId !== actor.id && actor.platformRole !== 'PLATFORM_ADMIN') throw notFound();
      await db.comment.update({ where: { id: commentId }, data: { deletedAt: new Date(), body: '' } });
    },

    /**
     * One report per user per item. After AUTO_HIDE_REPORTS distinct reports
     * the item is hidden until a moderator decides.
     */
    async report(actor: Actor, targetType: 'POST' | 'COMMENT', targetId: string, reason: ReportReason, note?: string) {
      const target =
        targetType === 'POST'
          ? await db.post.findUnique({
              where: { id: targetId },
              select: { authorId: true, deletedAt: true, status: true },
            })
          : await db.comment.findUnique({
              where: { id: targetId },
              select: { authorId: true, deletedAt: true, status: true },
            });
      if (!target || target.deletedAt || target.status !== 'VISIBLE') throw notFound();
      if (target.authorId === actor.id)
        throw new AppError(400, 'validation_failed', 'You cannot report your own content');
      try {
        await db.contentReport.create({
          data: { id: newId(), targetType, targetId, reporterId: actor.id, reason, note: note ?? null },
        });
      } catch (err) {
        if (violatedUniqueIndex(err) !== null) throw conflict('conflict', 'You already reported this');
        throw err;
      }
      const open = await db.contentReport.count({ where: { targetType, targetId, status: 'OPEN' } });
      if (open >= AUTO_HIDE_REPORTS) {
        if (targetType === 'POST') await db.post.update({ where: { id: targetId }, data: { status: 'HIDDEN' } });
        else await db.comment.update({ where: { id: targetId }, data: { status: 'HIDDEN' } });
      }
    },

    async moderationQueue() {
      const reports = await db.contentReport.findMany({
        where: { status: 'OPEN' },
        orderBy: { createdAt: 'asc' },
        take: 500,
      });
      const grouped = new Map<
        string,
        {
          targetType: 'POST' | 'COMMENT';
          targetId: string;
          reasons: ReportReason[];
          notes: string[];
          firstReportedAt: Date;
        }
      >();
      for (const r of reports) {
        const key = `${r.targetType}:${r.targetId}`;
        const g = grouped.get(key) ?? {
          targetType: r.targetType,
          targetId: r.targetId,
          reasons: [],
          notes: [],
          firstReportedAt: r.createdAt,
        };
        g.reasons.push(r.reason);
        if (r.note) g.notes.push(r.note);
        grouped.set(key, g);
      }
      return Promise.all(
        [...grouped.values()].map(async (g) => {
          const content =
            g.targetType === 'POST'
              ? await db.post.findUnique({
                  where: { id: g.targetId },
                  select: { body: true, status: true, authorId: true },
                })
              : await db.comment.findUnique({
                  where: { id: g.targetId },
                  select: { body: true, status: true, authorId: true },
                });
          return {
            targetType: g.targetType,
            targetId: g.targetId,
            reportCount: g.reasons.length,
            reasons: [...new Set(g.reasons)],
            notes: g.notes,
            body: content?.body ?? '',
            status: content?.status ?? 'HIDDEN',
            authorId: content?.authorId ?? null,
            firstReportedAt: g.firstReportedAt.toISOString(),
          };
        }),
      );
    },

    /** HIDE keeps the content hidden; DISMISS restores it (if it was auto-hidden). Resolves all its open reports. */
    async resolve(actor: Actor, targetType: 'POST' | 'COMMENT', targetId: string, action: 'HIDE' | 'DISMISS') {
      const status = action === 'HIDE' ? ('HIDDEN' as const) : ('VISIBLE' as const);
      await db.$transaction([
        targetType === 'POST'
          ? db.post.updateMany({ where: { id: targetId }, data: { status } })
          : db.comment.updateMany({ where: { id: targetId }, data: { status } }),
        db.contentReport.updateMany({
          where: { targetType, targetId, status: 'OPEN' },
          data: {
            status: action === 'HIDE' ? 'ACTIONED' : 'DISMISSED',
            resolvedById: actor.id,
            resolvedAt: new Date(),
          },
        }),
      ]);
    },
  };
}
