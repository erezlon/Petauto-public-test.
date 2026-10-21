import { ar } from './ar';
import { en } from './en';
import { he } from './he';
import type { LegalTexts } from './types';

export type { LegalBlock, LegalDoc, LegalSection, LegalTexts } from './types';

export const LEGAL = { en, he, ar };

/** The legal texts for a locale: Hebrew and Arabic have their own; everything else reads English. */
export function legalFor(locale: string): LegalTexts {
  if (locale === 'he') return he;
  if (locale === 'ar') return ar;
  return en;
}
