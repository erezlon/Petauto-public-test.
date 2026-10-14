import { describe, expect, it } from 'vitest';
import { intervalProblems, isOpenAt, type Schedule } from './hours.js';

// Typical Israeli clinic: split shift Sun-Thu, short Friday, closed Saturday.
const typical: Schedule = {
  is24h: false,
  weekly: [
    ...[0, 1, 2, 3, 4].flatMap((d) => [
      { dayOfWeek: d, opensAt: '09:00', closesAt: '13:00' },
      { dayOfWeek: d, opensAt: '16:00', closesAt: '20:00' },
    ]),
    { dayOfWeek: 5, opensAt: '09:00', closesAt: '13:00' },
  ],
  special: [],
};

const at = (date: string, dayOfWeek: number, time: string) => ({ date, dayOfWeek, time });

describe('isOpenAt', () => {
  it.each([
    ['Sunday morning', at('2026-10-11', 0, '09:00'), true],
    ['Sunday lunch break', at('2026-10-11', 0, '14:30'), false],
    ['closing minute is closed', at('2026-10-11', 0, '13:00'), false],
    ['Sunday evening', at('2026-10-11', 0, '19:59'), true],
    ['Friday afternoon', at('2026-10-16', 5, '13:30'), false],
    ['Saturday', at('2026-10-17', 6, '10:00'), false],
  ])('%s', (_label, when, expected) => {
    expect(isOpenAt(typical, when)).toBe(expected);
  });

  it('special hours replace the weekly schedule for that date', () => {
    const yomKippurEve: Schedule = {
      ...typical,
      special: [{ date: '2026-09-20', closed: false, opensAt: '08:00', closesAt: '12:00' }],
    };
    expect(isOpenAt(yomKippurEve, at('2026-09-20', 0, '08:30'))).toBe(true);
    expect(isOpenAt(yomKippurEve, at('2026-09-20', 0, '17:00'))).toBe(false); // normally open
    expect(isOpenAt(yomKippurEve, at('2026-09-27', 0, '17:00'))).toBe(true); // other dates unaffected
  });

  it('a closed special day overrides a 24h clinic', () => {
    const er: Schedule = {
      is24h: true,
      weekly: [],
      special: [{ date: '2026-09-21', closed: true, opensAt: null, closesAt: null }],
    };
    expect(isOpenAt(er, at('2026-09-21', 1, '03:00'))).toBe(false);
    expect(isOpenAt(er, at('2026-09-22', 2, '03:00'))).toBe(true);
  });

  it('supports closing at 24:00 and overnight as two intervals', () => {
    const late: Schedule = {
      is24h: false,
      weekly: [
        { dayOfWeek: 4, opensAt: '20:00', closesAt: '24:00' },
        { dayOfWeek: 5, opensAt: '00:00', closesAt: '02:00' },
      ],
      special: [],
    };
    expect(isOpenAt(late, at('2026-10-15', 4, '23:59'))).toBe(true);
    expect(isOpenAt(late, at('2026-10-16', 5, '01:30'))).toBe(true);
    expect(isOpenAt(late, at('2026-10-16', 5, '02:00'))).toBe(false);
  });
});

describe('intervalProblems', () => {
  it('accepts a valid split shift', () => {
    expect(
      intervalProblems([
        { opensAt: '16:00', closesAt: '20:00' },
        { opensAt: '09:00', closesAt: '13:00' },
      ]),
    ).toEqual([]);
  });

  it('accepts back-to-back intervals', () => {
    expect(
      intervalProblems([
        { opensAt: '09:00', closesAt: '13:00' },
        { opensAt: '13:00', closesAt: '14:00' },
      ]),
    ).toEqual([]);
  });

  it('flags overlap, inverted intervals and too many intervals', () => {
    expect(
      intervalProblems([
        { opensAt: '09:00', closesAt: '14:00' },
        { opensAt: '13:00', closesAt: '18:00' },
      ])[0],
    ).toMatch(/overlaps/);
    expect(intervalProblems([{ opensAt: '18:00', closesAt: '09:00' }])[0]).toMatch(/before closing/);
    const five = ['00', '02', '04', '06', '08'].map((h) => ({ opensAt: `${h}:00`, closesAt: `${h}:30` }));
    expect(intervalProblems(five)).toContain('At most 4 intervals per day');
  });
});
