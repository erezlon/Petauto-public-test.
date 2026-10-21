import type { Db } from '../../lib/db.js';
import { localTimeIn } from '../../lib/time.js';

/** Start of a local calendar day in a time zone, as an instant. */
export function startOfLocalDay(date: string, timeZone: string): Date {
  let guess = new Date(`${date}T00:00:00Z`);
  // Two passes handle daylight-saving transitions that fall on midnight.
  for (let i = 0; i < 2; i++) {
    const local = localTimeIn(guess, timeZone);
    const asUtc = new Date(`${local.date}T${local.time}:00Z`).getTime();
    guess = new Date(guess.getTime() - (asUtc - new Date(`${date}T00:00:00Z`).getTime()));
  }
  return guess;
}

export const addDays = (date: string, days: number) =>
  new Date(new Date(`${date}T00:00:00Z`).getTime() + days * 86_400_000).toISOString().slice(0, 10);

/** Today, this month and their boundaries in the clinic's time zone. */
export function localPeriods(timeZone: string, now = new Date()) {
  const today = localTimeIn(now, timeZone).date;
  const monthStart = `${today.slice(0, 7)}-01`;
  const [y, m] = today.split('-').map(Number) as [number, number, number];
  const nextMonth = `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}-01`;
  return {
    today,
    todayStart: startOfLocalDay(today, timeZone),
    tomorrowStart: startOfLocalDay(addDays(today, 1), timeZone),
    monthStart: startOfLocalDay(monthStart, timeZone),
    nextMonthStart: startOfLocalDay(nextMonth, timeZone),
  };
}

/** DATE columns come back as midnight UTC; render as YYYY-MM-DD. */
export const dateOnly = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
export const toDateColumn = (date: string) => new Date(`${date}T00:00:00Z`);

export interface LatestVaccination {
  petId: string;
  vaccineCode: string;
  administeredAt: Date;
  nextDueAt: Date | null;
}

/**
 * The latest vaccination per (pet, vaccine code) across all FINAL visits, the
 * record that decides when the next dose is due.
 */
export async function latestVaccinations(db: Db, petIds: string[]): Promise<LatestVaccination[]> {
  if (petIds.length === 0) return [];
  const rows = await db.vaccination.findMany({
    where: { petId: { in: petIds }, visit: { status: 'FINAL' } },
    select: { petId: true, vaccineCode: true, administeredAt: true, nextDueAt: true },
    orderBy: [{ administeredAt: 'desc' }, { id: 'desc' }],
  });
  const seen = new Set<string>();
  const latest: LatestVaccination[] = [];
  for (const r of rows) {
    const key = `${r.petId}:${r.vaccineCode}`;
    if (seen.has(key)) continue;
    seen.add(key);
    latest.push(r);
  }
  return latest;
}

export interface PatientStats {
  lastVisitAt: Date | null;
  nextVaccineDueAt: Date | null;
  openTasks: number;
  balanceDueAgorot: number;
}

/** Per-pet figures for a clinic's patient list: visits and billing at this clinic, vaccines from the shared history. */
export async function patientStats(db: Db, clinicId: string, petIds: string[]): Promise<Map<string, PatientStats>> {
  const stats = new Map<string, PatientStats>();
  for (const id of petIds)
    stats.set(id, { lastVisitAt: null, nextVaccineDueAt: null, openTasks: 0, balanceDueAgorot: 0 });
  if (petIds.length === 0) return stats;
  const [visits, vaccinations, tasks, invoices] = await Promise.all([
    db.visit.groupBy({
      by: ['petId'],
      where: { clinicId, petId: { in: petIds }, status: 'FINAL' },
      _max: { visitedAt: true },
    }),
    latestVaccinations(db, petIds),
    db.clinicTask.groupBy({
      by: ['petId'],
      where: { clinicId, petId: { in: petIds }, status: 'OPEN' },
      _count: { _all: true },
    }),
    db.invoice.groupBy({
      by: ['petId'],
      where: { clinicId, petId: { in: petIds }, status: 'ISSUED' },
      _sum: { totalAgorot: true },
    }),
  ]);
  for (const v of visits) stats.get(v.petId)!.lastVisitAt = v._max.visitedAt;
  for (const v of vaccinations) {
    const s = stats.get(v.petId)!;
    if (v.nextDueAt && (!s.nextVaccineDueAt || v.nextDueAt < s.nextVaccineDueAt)) s.nextVaccineDueAt = v.nextDueAt;
  }
  for (const t of tasks) if (t.petId) stats.get(t.petId)!.openTasks = t._count._all;
  for (const i of invoices) if (i.petId) stats.get(i.petId)!.balanceDueAgorot = i._sum.totalAgorot ?? 0;
  return stats;
}
