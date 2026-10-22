import type { Deps } from '../../deps.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { notify } from '../notifications/service.js';

const HOUR_MS = 3_600_000;
/** The reminder goes out roughly a day before: to appointments starting in this window. */
export const REMIND_FROM_HOURS = 20;
export const REMIND_TO_HOURS = 28;

/**
 * Reminds owners of confirmed appointments starting in 20–28 hours, once per
 * appointment. Idempotent: remindedAt is claimed before the notification goes out.
 */
export async function remindAppointments(
  deps: Pick<Deps, 'db' | 'mailer' | 'logger' | 'config'>,
  now = new Date(),
): Promise<{ reminded: number }> {
  const { db } = deps;
  const from = new Date(now.getTime() + REMIND_FROM_HOURS * HOUR_MS);
  const to = new Date(now.getTime() + REMIND_TO_HOURS * HOUR_MS);
  const due = await db.appointment.findMany({
    where: { status: 'CONFIRMED', remindedAt: null, startsAt: { gte: from, lt: to } },
    include: { clinic: { select: { name: true } }, pet: { select: { name: true } } },
    orderBy: { startsAt: 'asc' },
    take: 500,
  });
  let reminded = 0;
  for (const a of due) {
    // Claim first, so a concurrent run can't send it twice.
    const { count } = await db.appointment.updateMany({
      where: { id: a.id, status: 'CONFIRMED', remindedAt: null },
      data: { remindedAt: now },
    });
    if (count !== 1) continue;
    await notify(deps, a.ownerId, 'APPOINTMENT_REMINDER', {
      appointmentId: a.id,
      clinicId: a.clinicId,
      clinicName: a.clinic.name as Prisma.InputJsonObject,
      petId: a.petId,
      petName: a.pet.name,
      startsAt: a.startsAt.toISOString(),
    });
    reminded++;
  }
  return { reminded };
}
