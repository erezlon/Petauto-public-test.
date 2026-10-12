import { describe, expect, it } from 'vitest';
import { israelLocalTime } from './time.js';

describe('israelLocalTime', () => {
  it('converts UTC to Israel winter time (UTC+2)', () => {
    expect(israelLocalTime(new Date('2026-01-15T07:30:00Z'))).toEqual({
      date: '2026-01-15',
      dayOfWeek: 4,
      time: '09:30',
    });
  });

  it('converts UTC to Israel summer time (UTC+3)', () => {
    expect(israelLocalTime(new Date('2026-07-15T07:30:00Z'))).toEqual({
      date: '2026-07-15',
      dayOfWeek: 3,
      time: '10:30',
    });
  });

  it('rolls the local date over before UTC midnight', () => {
    // Saturday 22:30 UTC in October (IDT) is already Sunday 01:30 in Israel.
    expect(israelLocalTime(new Date('2026-10-10T22:30:00Z'))).toEqual({
      date: '2026-10-11',
      dayOfWeek: 0,
      time: '01:30',
    });
  });

  it('uses 00 not 24 for midnight', () => {
    expect(israelLocalTime(new Date('2026-01-14T22:00:00Z')).time).toBe('00:00');
  });
});
