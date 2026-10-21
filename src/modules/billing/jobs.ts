import type { Deps } from '../../deps.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { notify } from '../notifications/service.js';

const DAY_MS = 86_400_000;

/**
 * Reminds owners of issued invoices past their due date, at most once a week
 * per invoice. Idempotent: remindedAt gates the next reminder.
 */
export async function remindUnpaidInvoices(
  deps: Pick<Deps, 'db' | 'mailer' | 'logger' | 'config'>,
  now = new Date(),
): Promise<{ reminded: number }> {
  const { db } = deps;
  const today = new Date(`${now.toISOString().slice(0, 10)}T00:00:00Z`);
  const weekAgo = new Date(now.getTime() - 7 * DAY_MS);
  const due = await db.invoice.findMany({
    where: {
      status: 'ISSUED',
      ownerId: { not: null },
      dueAt: { lt: today },
      OR: [{ remindedAt: null }, { remindedAt: { lt: weekAgo } }],
    },
    include: { clinic: { select: { name: true } } },
    orderBy: { dueAt: 'asc' },
    take: 500,
  });
  let reminded = 0;
  for (const inv of due) {
    // Claim the reminder first, so a concurrent run can't send it twice.
    const { count } = await db.invoice.updateMany({
      where: { id: inv.id, status: 'ISSUED', OR: [{ remindedAt: null }, { remindedAt: { lt: weekAgo } }] },
      data: { remindedAt: now },
    });
    if (count !== 1) continue;
    await notify(deps, inv.ownerId!, 'INVOICE_REMINDER', {
      invoiceId: inv.id,
      clinicId: inv.clinicId,
      clinicName: inv.clinic.name as Prisma.InputJsonObject,
      totalAgorot: inv.totalAgorot,
    });
    reminded++;
  }
  return { reminded };
}
