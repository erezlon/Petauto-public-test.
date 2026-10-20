import { describe, expect, it } from 'vitest';
import { formatIsraeliPhone, normalizeIsraeliPhone, normalizePhone } from './phone.js';

describe('normalizeIsraeliPhone', () => {
  it.each([
    ['050-123-4567', '+972501234567'],
    ['0501234567', '+972501234567'],
    ['+972 50 123 4567', '+972501234567'],
    ['02-6251234', '+97226251234'], // Jerusalem landline
    ['04 8123456', '+97248123456'], // Haifa landline
  ])('%s -> %s', (input, expected) => {
    expect(normalizeIsraeliPhone(input)).toBe(expected);
  });

  it.each(['12345', '050-123', '+1 202 555 0143', 'not a phone'])('rejects %s', (input) => {
    expect(normalizeIsraeliPhone(input)).toBeNull();
  });

  it('formats for local display', () => {
    expect(formatIsraeliPhone('+972501234567')).toBe('050-123-4567');
  });
});

describe('normalizePhone', () => {
  it.each([
    ['050-1234567', '+972501234567'], // no country code: read as Israeli
    ['+44 20 7946 0958', '+442079460958'],
    ['+1 (415) 555-2671', '+14155552671'],
    ['+49 30 901820', '+4930901820'],
    ['020 7946 0958', null], // a UK number without +44 is not a valid Israeli one
    ['12345', null],
  ])('%s -> %s', (input, expected) => {
    expect(normalizePhone(input)).toBe(expected);
  });

  it('reads local numbers in the given country', () => {
    expect(normalizePhone('020 7946 0958', 'GB')).toBe('+442079460958');
  });
});
