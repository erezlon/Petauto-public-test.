import type { Config } from '../../config/env.js';

export const DEMO_ROLES = ['OWNER', 'OWNER_INVOICES', 'VET', 'CLINIC_ADMIN', 'ADMIN'] as const;
export type DemoRole = (typeof DEMO_ROLES)[number];

export interface DemoAccount {
  email: string;
  role: DemoRole;
  name: string;
}

/**
 * The seeded accounts a presenter may log into with one tap (prisma/seed).
 * Empty unless DEMO_MODE and DEMO_LOGIN_ENABLED are both on, so the app
 * shows nothing and POST /v1/auth/demo-login answers 404.
 */
export function demoAccounts(config: Pick<Config, 'DEMO_MODE' | 'DEMO_LOGIN_ENABLED' | 'SEED_ADMIN_EMAIL'>) {
  if (!config.DEMO_MODE || !config.DEMO_LOGIN_ENABLED) return [] as DemoAccount[];
  return [
    { email: 'noa.levi@example.co.il', role: 'OWNER', name: 'Noa, pet owner' },
    { email: 'avi.cohen@example.co.il', role: 'OWNER_INVOICES', name: 'Avi, owner with invoices' },
    { email: 'yael.barak@example.co.il', role: 'VET', name: 'Dr Yael, vet' },
    { email: 'clinic.manager@example.co.il', role: 'CLINIC_ADMIN', name: 'Ronit, clinic admin' },
    { email: config.SEED_ADMIN_EMAIL.toLowerCase(), role: 'ADMIN', name: 'PetAuto admin' },
  ] satisfies DemoAccount[];
}
