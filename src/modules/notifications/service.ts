import { z } from 'zod';
import type { Deps } from '../../deps.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { decodeCursor, encodeCursor } from '../../lib/cursor.js';
import { notFound } from '../../lib/errors.js';
import { newId } from '../../lib/ids.js';

/**
 * Notification types. Payloads carry ids and display names only, never
 * medical content, because they are also e-mailed.
 */
export const NOTIFICATION_TYPES = [
  'EMERGENCY_ACCESS', // a vet opened the pet's records in an emergency
  'VISIT_RECORDED', // a clinic added a visit to the pet's history
  'TRIAGE_RECORDED', // a vet consulted the triage assistant about the pet
  'REWARD_CLAIM_RECEIVED',
  'REWARD_CLAIM_ACCEPTED',
  'REWARD_RELEASED',
  'REWARD_REFUNDED',
  'REWARD_DISPUTED',
  'REWARD_PAYOUT_SETUP_NEEDED', // the finder's reward waits only on their payout setup
  'REWARD_PAYOUT_EXPIRED', // ...and was refunded to the owner after the deadline
  'SPONSORSHIP_STARTED',
  'PET_ADOPTED',
  'TASK_ASSIGNED', // a clinic colleague assigned a task to the user
  'VACCINE_RECALL', // the clinic reminds the owner a vaccine is due
  'INVOICE_ISSUED', // the clinic issued an invoice to the owner
  'INVOICE_PAID', // ...and it was paid (online or at the desk)
  'INVOICE_REMINDER', // an issued invoice is past its due date
  'APPOINTMENT_REQUESTED', // an owner asked the clinic for an appointment (to its staff)
  'APPOINTMENT_CONFIRMED', // the clinic confirmed (or booked) the owner's appointment
  'APPOINTMENT_CANCELLED', // either side cancelled an appointment
  'APPOINTMENT_REMINDER', // the appointment is tomorrow
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/** Types important enough to also send by e-mail. */
const EMAILED: ReadonlySet<NotificationType> = new Set([
  'EMERGENCY_ACCESS',
  'REWARD_CLAIM_RECEIVED',
  'REWARD_RELEASED',
  'REWARD_REFUNDED',
  'REWARD_DISPUTED',
  'REWARD_PAYOUT_SETUP_NEEDED',
  'REWARD_PAYOUT_EXPIRED',
]);

const SAFE_KEYS = new Set([
  'petId',
  'petName',
  'clinicId',
  'clinicName',
  'grantId',
  'visitId',
  'reportId',
  'rewardId',
  'claimId',
  'amountAgorot',
  'currency',
  'organizationName',
  'expiresAt',
  'invoiceId',
  'totalAgorot',
  'taskId',
  'title',
  'vaccineCode',
  'nextDueAt',
  'appointmentId',
  'startsAt',
]);

/** Sends an in-app notification (and e-mail for important types). Never throws: delivery is best-effort. */
export async function notify(
  deps: Pick<Deps, 'db' | 'mailer' | 'logger' | 'config'>,
  userId: string,
  type: NotificationType,
  data: Record<string, string | number | null | Prisma.InputJsonObject>,
) {
  const unsafe = Object.keys(data).filter((k) => !SAFE_KEYS.has(k));
  if (unsafe.length) throw new Error(`Notification payload has non-allow-listed keys: ${unsafe.join(', ')}`);
  try {
    const user = await deps.db.user.findUnique({
      where: { id: userId },
      select: { email: true, locale: true, status: true },
    });
    if (!user || user.status === 'ERASED') return;
    await deps.db.notification.create({ data: { id: newId(), userId, type, data: data as Prisma.InputJsonObject } });
    if (EMAILED.has(type)) {
      await deps.mailer.send({
        to: user.email,
        template: 'notification',
        locale: user.locale,
        data: { type, link: `${deps.config.APP_BASE_URL}/notifications` },
      });
    }
  } catch (err) {
    deps.logger.error({ err, userId, type }, 'notification delivery failed');
  }
}

const Cursor = z.object({ id: z.uuid() });

export function createNotificationsService({ db }: Pick<Deps, 'db'>) {
  return {
    async list(userId: string, q: { unreadOnly?: boolean; cursor?: string; limit: number }) {
      const after = decodeCursor(Cursor, q.cursor);
      const rows = await db.notification.findMany({
        where: { userId, ...(q.unreadOnly ? { readAt: null } : {}), ...(after ? { id: { lt: after.id } } : {}) },
        orderBy: { id: 'desc' }, // UUIDv7: time-ordered
        take: q.limit + 1,
      });
      const page = rows.slice(0, q.limit);
      return {
        items: page.map((n) => ({
          id: n.id,
          type: n.type as NotificationType,
          data: n.data as Record<string, unknown>,
          read: n.readAt !== null,
          createdAt: n.createdAt.toISOString(),
        })),
        unreadCount: await db.notification.count({ where: { userId, readAt: null } }),
        nextCursor: rows.length > q.limit ? encodeCursor({ id: page.at(-1)!.id }) : null,
      };
    },

    async markRead(userId: string, id: string) {
      const { count } = await db.notification.updateMany({ where: { id, userId }, data: { readAt: new Date() } });
      if (count === 0) throw notFound();
    },

    async markAllRead(userId: string) {
      await db.notification.updateMany({ where: { userId, readAt: null }, data: { readAt: new Date() } });
    },
  };
}
