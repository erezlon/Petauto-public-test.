import type { Deps } from '../../deps.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { AppError, conflict, notFound } from '../../lib/errors.js';
import { detectDirection } from '../../lib/i18n/index.js';
import { newId } from '../../lib/ids.js';
import type { Actor } from '../../middleware/authenticate.js';
import { displayName } from '../social/service.js';

const person = { select: { id: true, firstName: true, lastName: true, status: true } } as const;
const convInclude = {
  userA: person,
  userB: person,
  lostReport: { select: { id: true, pet: { select: { name: true } } } },
} satisfies Prisma.ConversationInclude;
type ConvRow = Prisma.ConversationGetPayload<{ include: typeof convInclude }>;
type MessageRow = { id: string; senderId: string; body: string; createdAt: Date; deletedAt: Date | null };

const forbidden = (msg: string) => new AppError(403, 'forbidden', msg);

/**
 * Private one-to-one messages between users. One conversation per pair of
 * users; either side can block the other. Sending requires a verified e-mail,
 * as posting does. No notifications yet: clients poll and show unread counts.
 */
export function createChatService({ db }: Pick<Deps, 'db'>) {
  async function requireVerified(userId: string) {
    const u = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { emailVerified: true } });
    if (!u.emailVerified) throw forbidden('Verify your e-mail address before sending messages');
  }

  /** The conversation, if the actor is in it; otherwise 404 (no existence leak). */
  async function load(actor: Actor, id: string): Promise<ConvRow> {
    const c = await db.conversation.findUnique({ where: { id }, include: convInclude });
    if (!c || (c.userAId !== actor.id && c.userBId !== actor.id)) throw notFound();
    return c;
  }

  function sides(c: ConvRow, me: string) {
    const isA = c.userAId === me;
    return {
      other: isA ? c.userB : c.userA,
      lastReadAt: isA ? c.userALastReadAt : c.userBLastReadAt,
      blockedByMe: isA ? c.blockedByA : c.blockedByB,
      blockedByThem: isA ? c.blockedByB : c.blockedByA,
    };
  }

  const messageDto = (m: MessageRow, me: string) => ({
    id: m.id,
    body: m.deletedAt ? '' : m.body,
    deleted: m.deletedAt !== null,
    dir: detectDirection(m.body),
    mine: m.senderId === me,
    createdAt: m.createdAt.toISOString(),
  });

  async function summary(c: ConvRow, me: string) {
    const s = sides(c, me);
    const [last, unreadCount] = await Promise.all([
      db.message.findFirst({ where: { conversationId: c.id }, orderBy: { id: 'desc' } }),
      db.message.count({
        where: {
          conversationId: c.id,
          senderId: { not: me },
          deletedAt: null,
          ...(s.lastReadAt ? { createdAt: { gt: s.lastReadAt } } : {}),
        },
      }),
    ]);
    return {
      id: c.id,
      other: { id: s.other.id, displayName: displayName(s.other), active: s.other.status === 'ACTIVE' },
      lostReport: c.lostReport ? { id: c.lostReport.id, petName: c.lostReport.pet.name } : null,
      lastMessage: last ? messageDto(last, me) : null,
      unreadCount,
      blockedByMe: s.blockedByMe,
      canSend: !s.blockedByMe && !s.blockedByThem && s.other.status === 'ACTIVE',
      createdAt: c.createdAt.toISOString(),
    };
  }

  return {
    /** Conversations with at least one message, most recent first. */
    async list(actor: Actor) {
      const rows = await db.conversation.findMany({
        where: { OR: [{ userAId: actor.id }, { userBId: actor.id }], lastMessageAt: { not: null } },
        include: convInclude,
        orderBy: { lastMessageAt: 'desc' },
        take: 100,
      });
      const items = await Promise.all(rows.map((c) => summary(c, actor.id)));
      return { items, unreadTotal: items.reduce((n, c) => n + c.unreadCount, 0) };
    },

    /**
     * Opens (or returns) the conversation with a user, or with the owner of a
     * lost-pet report, without revealing who that owner is beforehand.
     */
    async open(actor: Actor, body: { userId?: string | undefined; lostReportId?: string | undefined }) {
      await requireVerified(actor.id);
      let targetId = body.userId;
      if (body.lostReportId) {
        const report = await db.lostPetReport.findUnique({
          where: { id: body.lostReportId },
          select: { ownerId: true, status: true },
        });
        if (!report) throw notFound();
        if (report.status !== 'OPEN') throw conflict('conflict', 'This report is closed');
        targetId = report.ownerId;
      }
      if (!targetId) throw new AppError(400, 'validation_failed', 'Give userId or lostReportId');
      if (targetId === actor.id) throw new AppError(400, 'validation_failed', 'You cannot message yourself');
      const target = await db.user.findUnique({ where: { id: targetId }, select: { status: true } });
      if (!target || target.status !== 'ACTIVE') throw notFound();

      const [userAId, userBId] = actor.id < targetId ? [actor.id, targetId] : [targetId, actor.id];
      const context = body.lostReportId ? { lostReportId: body.lostReportId } : {};
      const c = await db.conversation.upsert({
        where: { userAId_userBId: { userAId, userBId } },
        create: { id: newId(), userAId, userBId, ...context },
        update: context,
        include: convInclude,
      });
      return summary(c, actor.id);
    },

    get: async (actor: Actor, id: string) => summary(await load(actor, id), actor.id),

    /**
     * Messages oldest-first. Without cursors: the latest `limit`. `before` pages
     * back through history; `after` fetches only newer ones (polling).
     */
    async messages(
      actor: Actor,
      id: string,
      q: { before?: string | undefined; after?: string | undefined; limit: number },
    ) {
      await load(actor, id);
      if (q.after) {
        const rows = await db.message.findMany({
          where: { conversationId: id, id: { gt: q.after } },
          orderBy: { id: 'asc' },
          take: q.limit + 1,
        });
        return { items: rows.slice(0, q.limit).map((m) => messageDto(m, actor.id)), hasMore: rows.length > q.limit };
      }
      const rows = await db.message.findMany({
        where: { conversationId: id, ...(q.before ? { id: { lt: q.before } } : {}) },
        orderBy: { id: 'desc' }, // UUIDv7: newest first, reversed below
        take: q.limit + 1,
      });
      return {
        items: rows
          .slice(0, q.limit)
          .reverse()
          .map((m) => messageDto(m, actor.id)),
        hasMore: rows.length > q.limit,
      };
    },

    async send(actor: Actor, id: string, body: string) {
      await requireVerified(actor.id);
      const c = await load(actor, id);
      const s = sides(c, actor.id);
      if (s.blockedByMe || s.blockedByThem || s.other.status !== 'ACTIVE')
        throw forbidden("You can't send messages in this conversation");
      const now = new Date();
      const isA = c.userAId === actor.id;
      const [m] = await db.$transaction([
        db.message.create({ data: { id: newId(), conversationId: id, senderId: actor.id, body, createdAt: now } }),
        // Sending also means having read everything before it.
        db.conversation.update({
          where: { id },
          data: { lastMessageAt: now, ...(isA ? { userALastReadAt: now } : { userBLastReadAt: now }) },
        }),
      ]);
      return messageDto(m, actor.id);
    },

    async markRead(actor: Actor, id: string) {
      const c = await load(actor, id);
      const now = new Date();
      await db.conversation.update({
        where: { id },
        data: c.userAId === actor.id ? { userALastReadAt: now } : { userBLastReadAt: now },
      });
    },

    /** Blocking stops messages both ways; only the blocker can lift it. */
    async setBlocked(actor: Actor, id: string, blocked: boolean) {
      const c = await load(actor, id);
      const updated = await db.conversation.update({
        where: { id },
        data: c.userAId === actor.id ? { blockedByA: blocked } : { blockedByB: blocked },
        include: convInclude,
      });
      return summary(updated, actor.id);
    },
  };
}
