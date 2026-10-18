import type { Deps } from '../../deps.js';
import { AppError, notFound } from '../../lib/errors.js';
import { distanceKm } from '../../lib/distance.js';
import type { LatLng } from '../../lib/geo.js';
import { detectDirection } from '../../lib/i18n/index.js';
import { newId } from '../../lib/ids.js';
import type { Actor } from '../../middleware/authenticate.js';
import { displayName } from '../social/service.js';

type GroupRow = {
  id: string;
  kind: 'COMMUNITY' | 'DOG_PARK';
  name: string;
  description: string | null;
  citySlug: string | null;
  lat: number | null;
  lng: number | null;
  lastMessageAt: Date | null;
  createdAt: Date;
};
type MessageRow = {
  id: string;
  senderId: string;
  body: string;
  createdAt: Date;
  deletedAt: Date | null;
  sender: { firstName: string; lastName: string };
};

const MAX_PAGE = 50;

/**
 * Group chats: community groups any verified user can start, and one chat per
 * dog park, found by distance. Anyone can read a group's description; only
 * members read and send messages. Clients poll, as with private messages.
 */
export function createGroupsService({ db }: Pick<Deps, 'db'>) {
  async function requireVerified(userId: string) {
    const u = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { emailVerified: true } });
    if (!u.emailVerified) throw new AppError(403, 'forbidden', 'Verify your e-mail address before joining groups');
  }

  async function load(id: string) {
    const g = await db.chatGroup.findUnique({ where: { id } });
    if (!g) throw notFound();
    return g;
  }

  async function membership(groupId: string, userId: string) {
    return db.chatGroupMember.findUnique({ where: { groupId_userId: { groupId, userId } } });
  }

  async function requireMember(groupId: string, userId: string) {
    await load(groupId);
    const m = await membership(groupId, userId);
    if (!m) throw new AppError(403, 'forbidden', 'Join the group to see its messages');
    return m;
  }

  /** Summaries with member counts, my membership and my unread count. */
  async function summaries(groups: GroupRow[], me: string, from?: LatLng) {
    if (!groups.length) return [];
    const ids = groups.map((g) => g.id);
    const [counts, mine] = await Promise.all([
      db.chatGroupMember.groupBy({ by: ['groupId'], where: { groupId: { in: ids } }, _count: { _all: true } }),
      db.chatGroupMember.findMany({ where: { groupId: { in: ids }, userId: me } }),
    ]);
    const countOf = new Map(counts.map((c) => [c.groupId, c._count._all]));
    const mineOf = new Map(mine.map((m) => [m.groupId, m]));
    return Promise.all(
      groups.map(async (g) => {
        const m = mineOf.get(g.id);
        const unreadCount = m
          ? await db.chatGroupMessage.count({
              where: {
                groupId: g.id,
                deletedAt: null,
                senderId: { not: me },
                ...(m.lastReadAt ? { createdAt: { gt: m.lastReadAt } } : { createdAt: { gt: m.joinedAt } }),
              },
            })
          : 0;
        return {
          id: g.id,
          kind: g.kind,
          name: g.name,
          description: g.description,
          citySlug: g.citySlug,
          location: g.lat !== null && g.lng !== null ? { lat: g.lat, lng: g.lng } : null,
          distanceKm:
            from && g.lat !== null && g.lng !== null
              ? Math.round(distanceKm(from, { lat: g.lat, lng: g.lng }) * 10) / 10
              : null,
          memberCount: countOf.get(g.id) ?? 0,
          joined: !!m,
          unreadCount,
          lastMessageAt: g.lastMessageAt?.toISOString() ?? null,
          createdAt: g.createdAt.toISOString(),
        };
      }),
    );
  }

  const messageDto = (m: MessageRow, me: string) => ({
    id: m.id,
    body: m.deletedAt ? '' : m.body,
    deleted: m.deletedAt !== null,
    dir: detectDirection(m.body),
    mine: m.senderId === me,
    author: { id: m.senderId, displayName: displayName(m.sender) },
    createdAt: m.createdAt.toISOString(),
  });

  return {
    async list(
      actor: Actor,
      q: { kind?: 'COMMUNITY' | 'DOG_PARK' | undefined; q?: string | undefined; near?: LatLng; radiusKm: number },
    ) {
      const groups = await db.chatGroup.findMany({
        where: {
          ...(q.kind ? { kind: q.kind } : {}),
          ...(q.q ? { name: { contains: q.q, mode: 'insensitive' as const } } : {}),
        },
        orderBy: [{ lastMessageAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
        take: 300,
      });
      let items = await summaries(groups, actor.id, q.near);
      if (q.near) {
        // Parks by distance within the radius; community groups keep their activity order.
        items = items.filter((g) => g.distanceKm === null || g.distanceKm <= q.radiusKm);
        items.sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity));
      }
      return { items: items.slice(0, 100) };
    },

    async mine(actor: Actor) {
      const groups = await db.chatGroup.findMany({
        where: { members: { some: { userId: actor.id } } },
        orderBy: [{ lastMessageAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
      });
      const items = await summaries(groups, actor.id);
      return { items, unreadTotal: items.reduce((n, g) => n + g.unreadCount, 0) };
    },

    async get(actor: Actor, id: string) {
      const [g] = await summaries([await load(id)], actor.id);
      return g!;
    },

    async create(
      actor: Actor,
      body: { name: string; description?: string | undefined; citySlug?: string | undefined },
    ) {
      await requireVerified(actor.id);
      const id = newId();
      await db.$transaction([
        db.chatGroup.create({
          data: {
            id,
            kind: 'COMMUNITY',
            name: body.name,
            description: body.description ?? null,
            citySlug: body.citySlug ?? null,
            createdById: actor.id,
          },
        }),
        db.chatGroupMember.create({ data: { groupId: id, userId: actor.id, lastReadAt: new Date() } }),
      ]);
      return this.get(actor, id);
    },

    async join(actor: Actor, id: string) {
      await requireVerified(actor.id);
      await load(id);
      await db.chatGroupMember.upsert({
        where: { groupId_userId: { groupId: id, userId: actor.id } },
        create: { groupId: id, userId: actor.id, lastReadAt: new Date() },
        update: {},
      });
      return this.get(actor, id);
    },

    async leave(actor: Actor, id: string) {
      await load(id);
      await db.chatGroupMember.deleteMany({ where: { groupId: id, userId: actor.id } });
    },

    async messages(
      actor: Actor,
      id: string,
      q: { before?: string | undefined; after?: string | undefined; limit: number },
    ) {
      await requireMember(id, actor.id);
      const limit = Math.min(q.limit, MAX_PAGE);
      const include = { sender: { select: { firstName: true, lastName: true } } } as const;
      if (q.after) {
        const rows = await db.chatGroupMessage.findMany({
          where: { groupId: id, id: { gt: q.after } },
          orderBy: { id: 'asc' },
          take: limit,
          include,
        });
        return { items: rows.map((m) => messageDto(m, actor.id)), hasMore: rows.length === limit };
      }
      const rows = await db.chatGroupMessage.findMany({
        where: { groupId: id, ...(q.before ? { id: { lt: q.before } } : {}) },
        orderBy: { id: 'desc' },
        take: limit + 1,
        include,
      });
      const hasMore = rows.length > limit;
      return {
        items: rows
          .slice(0, limit)
          .reverse()
          .map((m) => messageDto(m, actor.id)),
        hasMore,
      };
    },

    async send(actor: Actor, id: string, body: string) {
      await requireVerified(actor.id);
      await requireMember(id, actor.id);
      const now = new Date();
      const [m] = await db.$transaction([
        db.chatGroupMessage.create({
          data: { id: newId(), groupId: id, senderId: actor.id, body, createdAt: now },
          include: { sender: { select: { firstName: true, lastName: true } } },
        }),
        db.chatGroup.update({ where: { id }, data: { lastMessageAt: now } }),
        db.chatGroupMember.update({
          where: { groupId_userId: { groupId: id, userId: actor.id } },
          data: { lastReadAt: now },
        }),
      ]);
      return messageDto(m, actor.id);
    },

    async markRead(actor: Actor, id: string) {
      await requireMember(id, actor.id);
      await db.chatGroupMember.update({
        where: { groupId_userId: { groupId: id, userId: actor.id } },
        data: { lastReadAt: new Date() },
      });
    },

    async deleteMessage(actor: Actor, id: string, messageId: string) {
      const m = await db.chatGroupMessage.findUnique({ where: { id: messageId } });
      if (!m || m.groupId !== id || m.senderId !== actor.id) throw notFound();
      if (!m.deletedAt) await db.chatGroupMessage.update({ where: { id: messageId }, data: { deletedAt: new Date() } });
    },
  };
}
