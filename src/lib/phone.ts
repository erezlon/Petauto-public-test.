import { parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js';

/**
 * Normalizes an Israeli phone number (mobile or landline, local "050-1234567"
 * or international "+972 50 123 4567" form) to E.164. Returns null if invalid.
 */
export function normalizeIsraeliPhone(input: string): string | null {
  const parsed = parsePhoneNumberFromString(input, 'IL');
  if (!parsed || !parsed.isValid() || parsed.country !== 'IL') return null;
  return parsed.number;
}

/** "+972501234567" -> "050-123-4567" for display in Israel. */
export function formatIsraeliPhone(e164: string): string {
  return parsePhoneNumberFromString(e164)?.formatNational() ?? e164;
}

/**
 * Normalizes a phone number from anywhere to E.164. Numbers written without a
 * country code are read as numbers of `defaultCountry` (Israel unless given).
 */
export function normalizePhone(input: string, defaultCountry: CountryCode = 'IL'): string | null {
  const parsed = parsePhoneNumberFromString(input, defaultCountry);
  if (!parsed || !parsed.isValid()) return null;
  return parsed.number;
}
