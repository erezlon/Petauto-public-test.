import type { LocalTime } from '../../lib/time.js';

export interface Interval {
  opensAt: string; // HH:mm
  closesAt: string; // HH:mm or 24:00
}
export interface WeeklyInterval extends Interval {
  dayOfWeek: number;
}
export interface SpecialDay {
  date: string; // YYYY-MM-DD
  closed: boolean;
  opensAt: string | null;
  closesAt: string | null;
}
export interface Schedule {
  is24h: boolean;
  weekly: WeeklyInterval[];
  special: SpecialDay[];
}

// Zero-padded HH:mm strings compare correctly as text, which is also how the
// SQL "open now" filter compares them (clinics/repository.ts). Keep the two in step.
const within = (time: string, i: Interval) => i.opensAt <= time && time < i.closesAt;

/**
 * Whether a clinic is open at a local Israel time.
 * Rules: special hours for the date replace everything (including is24h);
 * otherwise a 24h clinic is open; otherwise the weekly intervals for the day.
 * Overnight hours are entered as two intervals (20:00-24:00, 00:00-02:00).
 */
export function isOpenAt(schedule: Schedule, at: LocalTime): boolean {
  const special = schedule.special.filter((s) => s.date === at.date);
  if (special.length > 0) {
    return special.some(
      (s) => !s.closed && s.opensAt !== null && s.closesAt !== null && within(at.time, s as Interval),
    );
  }
  if (schedule.is24h) return true;
  return schedule.weekly.some((w) => w.dayOfWeek === at.dayOfWeek && within(at.time, w));
}

/** Problems with a set of intervals that share a day: order, overlap, count. */
export function intervalProblems(intervals: Interval[], maxPerDay = 4): string[] {
  const problems: string[] = [];
  if (intervals.length > maxPerDay) problems.push(`At most ${maxPerDay} intervals per day`);
  const sorted = [...intervals].sort((a, b) => a.opensAt.localeCompare(b.opensAt));
  for (const [i, iv] of sorted.entries()) {
    if (iv.opensAt >= iv.closesAt) problems.push(`${iv.opensAt}-${iv.closesAt}: opening must be before closing`);
    const next = sorted[i + 1];
    if (next && next.opensAt < iv.closesAt)
      problems.push(`${iv.opensAt}-${iv.closesAt} overlaps ${next.opensAt}-${next.closesAt}`);
  }
  return problems;
}
