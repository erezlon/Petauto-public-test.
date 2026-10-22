import type { Db } from '../../lib/db.js';
import { localTimeIn } from '../../lib/time.js';
import { startOfLocalDay } from './patient-stats.js';

/** How many calendar months the dashboard's activity history covers. */
export const HISTORY_MONTHS = 6;

export interface MonthActivity {
  /** YYYY-MM in the clinic's time zone */
  month: string;
  /** FINAL visits by visitedAt */
  visits: number;
  /** Access grants created for the clinic that month */
  newPatients: number;
  /** PAID invoices by paidAt */
  revenueAgorot: number;
}

const monthKey = (index: number) => `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;

/** The last `count` calendar months in a time zone as YYYY-MM keys, oldest first. */
export function lastMonths(timeZone: string, count: number, now = new Date()): string[] {
  const [y, m] = localTimeIn(now, timeZone).date.split('-').map(Number) as [number, number];
  const current = y * 12 + (m - 1);
  return Array.from({ length: count }, (_, i) => monthKey(current - (count - 1) + i));
}

const monthStart = (month: string, timeZone: string) => startOfLocalDay(`${month}-01`, timeZone);

/**
 * Visits, new patients and paid revenue per calendar month of the clinic's
 * time zone for the last HISTORY_MONTHS months, oldest first; months with
 * nothing in them are present as zeros. One grouped query per measure.
 */
export async function monthHistory(
  db: Db,
  clinicId: string,
  timeZone: string,
  now = new Date(),
): Promise<MonthActivity[]> {
  const months = lastMonths(timeZone, HISTORY_MONTHS, now);
  const [y, m] = months[months.length - 1]!.split('-').map(Number) as [number, number];
  const from = monthStart(months[0]!, timeZone);
  const to = monthStart(monthKey(y * 12 + m), timeZone);
  type Row = { month: string; n: number };
  const [visits, grants, paid] = await Promise.all([
    db.$queryRaw<Row[]>`
      SELECT to_char("visitedAt" AT TIME ZONE ${timeZone}, 'YYYY-MM') AS month, count(*)::int AS n
      FROM "Visit"
      WHERE "clinicId" = ${clinicId}::uuid AND status = 'FINAL'
        AND "visitedAt" >= ${from}::timestamptz AND "visitedAt" < ${to}::timestamptz
      GROUP BY 1`,
    db.$queryRaw<Row[]>`
      SELECT to_char("createdAt" AT TIME ZONE ${timeZone}, 'YYYY-MM') AS month, count(*)::int AS n
      FROM "PetAccessGrant"
      WHERE "clinicId" = ${clinicId}::uuid
        AND "createdAt" >= ${from}::timestamptz AND "createdAt" < ${to}::timestamptz
      GROUP BY 1`,
    db.$queryRaw<Row[]>`
      SELECT to_char("paidAt" AT TIME ZONE ${timeZone}, 'YYYY-MM') AS month, coalesce(sum("totalAgorot"), 0)::float8 AS n
      FROM "Invoice"
      WHERE "clinicId" = ${clinicId}::uuid AND status = 'PAID'
        AND "paidAt" >= ${from}::timestamptz AND "paidAt" < ${to}::timestamptz
      GROUP BY 1`,
  ]);
  const byMonth = (rows: Row[]) => new Map(rows.map((r) => [r.month, Number(r.n)]));
  const [v, g, p] = [byMonth(visits), byMonth(grants), byMonth(paid)];
  return months.map((month) => ({
    month,
    visits: v.get(month) ?? 0,
    newPatients: g.get(month) ?? 0,
    revenueAgorot: Math.round(p.get(month) ?? 0),
  }));
}
