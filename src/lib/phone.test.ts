import { describe, expect, it } from 'vitest';
import { formatIsraeliPhone, normalizeIsraeliPhone } from './phone.js';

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
