import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { createApp, type AppOptions } from '../../src/app.js';
import { createTestDeps, testConfig, type TestDeps } from './deps.js';

export interface Harness {
  app: Express;
  deps: TestDeps;
  openApi: ReturnType<typeof createApp>['openApi'];
}

/**
 * Empties every application table. Keeps the migrations table and tables
 * owned by extensions (PostGIS's spatial_ref_sys holds the SRID definitions).
 */
export async function resetDb(deps: TestDeps) {
  const tables = await deps.db.$queryRaw<{ tablename: string }[]>`
    SELECT c.relname AS tablename
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname <> '_prisma_migrations'
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = c.oid AND d.deptype = 'e')`;
  if (tables.length === 0) return;
  await deps.db.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(', ')} CASCADE`);
}

/**
 * Builds a fresh app per test file and an empty database before every test.
 * Returned object is filled in during beforeAll.
 */
export function useHarness(
  configOverrides: Partial<Record<string, string>> = {},
  appOptions: AppOptions = {},
): Harness {
  const h = {} as Harness;
  beforeAll(async () => {
    h.deps = await createTestDeps(testConfig(configOverrides));
    const built = createApp(h.deps, appOptions);
    h.app = built.app;
    h.openApi = built.openApi;
  });
  beforeEach(async () => {
    await resetDb(h.deps);
    h.deps.mailer.sent.length = 0;
    h.deps.storage.objects.clear();
    h.deps.payments.calls.length = 0;
  });
  afterAll(async () => {
    await h.deps?.db.$disconnect();
  });
  return h;
}

let counter = 0;

export interface TestUser {
  id: string;
  email: string;
  password: string;
  accessToken: string;
  refreshToken: string;
  auth: { Authorization: string };
}

export async function registerUser(h: Harness, overrides: Record<string, unknown> = {}): Promise<TestUser> {
  counter += 1;
  const body = {
    email: `user${counter}-${Date.now()}@example.co.il`,
    password: 'correct horse battery',
    firstName: 'דנה',
    lastName: 'Cohen',
    acceptTerms: true,
    acceptPrivacyPolicy: true,
    ...overrides,
  };
  const res = await request(h.app).post('/v1/auth/register').send(body);
  if (res.status !== 201) throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
  return {
    id: res.body.userId,
    email: String(body.email).toLowerCase(),
    password: String(body.password),
    accessToken: res.body.tokens.accessToken,
    refreshToken: res.body.tokens.refreshToken,
    auth: { Authorization: `Bearer ${res.body.tokens.accessToken}` },
  };
}

export async function registerAdmin(h: Harness): Promise<TestUser> {
  const user = await registerUser(h);
  await h.deps.db.user.update({
    where: { id: user.id },
    data: { platformRole: 'PLATFORM_ADMIN' },
  });
  return user;
}

export const lastMailToken = (h: Harness, template: string): string => {
  const mail = [...h.deps.mailer.sent].reverse().find((m) => m.template === template);
  if (!mail?.data.token) throw new Error(`no ${template} mail sent`);
  return mail.data.token;
};
