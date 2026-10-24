import type { Config } from '../../config/env.js';
import type { LocalizedText } from '../../lib/i18n/index.js';

export const DEMO_ROLES = ['OWNER', 'OWNER_INVOICES', 'VET', 'CLINIC_ADMIN', 'ADMIN'] as const;
export type DemoRole = (typeof DEMO_ROLES)[number];

export interface DemoAccount {
  email: string;
  role: DemoRole;
  /** First name as seeded, in the app's languages; the app adds the role in the user's language. */
  name: LocalizedText;
}

/**
 * The seeded accounts a presenter may log into with one tap (prisma/seed).
 * Empty unless DEMO_MODE and DEMO_LOGIN_ENABLED are both on, so the app
 * shows nothing and POST /v1/auth/demo-login answers 404.
 */
export function demoAccounts(config: Pick<Config, 'DEMO_MODE' | 'DEMO_LOGIN_ENABLED' | 'SEED_ADMIN_EMAIL'>) {
  if (!config.DEMO_MODE || !config.DEMO_LOGIN_ENABLED) return [] as DemoAccount[];
  return [
    { email: 'noa.levi@example.co.il', role: 'OWNER', name: { he: 'נועה', en: 'Noa', ar: 'نوعا' } },
    { email: 'avi.cohen@example.co.il', role: 'OWNER_INVOICES', name: { he: 'אבי', en: 'Avi', ar: 'آفي' } },
    { email: 'yael.barak@example.co.il', role: 'VET', name: { he: 'ד״ר יעל', en: 'Dr Yael', ar: 'د. يائيل' } },
    { email: 'clinic.manager@example.co.il', role: 'CLINIC_ADMIN', name: { he: 'רונית', en: 'Ronit', ar: 'رونيت' } },
    {
      email: config.SEED_ADMIN_EMAIL.trim().toLowerCase(),
      role: 'ADMIN',
      name: { he: 'PetAuto', en: 'PetAuto', ar: 'PetAuto' },
    },
  ] satisfies DemoAccount[];
}
