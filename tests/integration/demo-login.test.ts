import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { createTestDeps, testConfig } from '../helpers/deps.js';
import { createClinic } from '../helpers/clinics.js';
import { registerAdmin, registerUser, resetDb, useHarness } from '../helpers/harness.js';

const DEMO_SECRET = 'demo-secret-for-tests-0123456789abcdef';
const h = useHarness({ DEMO_MODE: 'true', DEMO_SECRET, DEMO_LOGIN_ENABLED: 'true' });

/** The seeded owner, created the way prisma/seed does (verified, active). */
const seedOwner = (email: string) => registerUser(h, { email, firstName: 'נועה', lastName: 'לוי' });

describe('demo logins (DEMO_MODE + DEMO_LOGIN_ENABLED)', () => {
  it('lists the five demo accounts in the app config', async () => {
    const res = await request(h.app).get('/v1/app-config').expect(200);
    expect(res.body.demoLogin).toBe(true);
    // First names in the app's languages; the app describes the role itself.
    expect(res.body.demoAccounts).toEqual([
      { email: 'noa.levi@example.co.il', role: 'OWNER', name: { he: 'נועה', en: 'Noa', ar: 'نوعا' } },
      { email: 'avi.cohen@example.co.il', role: 'OWNER_INVOICES', name: { he: 'אבי', en: 'Avi', ar: 'آفي' } },
      { email: 'yael.barak@example.co.il', role: 'VET', name: { he: 'ד״ר יעל', en: 'Dr Yael', ar: 'د. يائيل' } },
      { email: 'clinic.manager@example.co.il', role: 'CLINIC_ADMIN', name: { he: 'רונית', en: 'Ronit', ar: 'رونيت' } },
      { email: 'admin@petauto.local', role: 'ADMIN', name: { he: 'PetAuto', en: 'PetAuto', ar: 'PetAuto' } },
    ]);
  });

  it('issues the same token pair as a password login, and audits it', async () => {
    const owner = await seedOwner('noa.levi@example.co.il');
    const res = await request(h.app).post('/v1/auth/demo-login').send({ email: 'Noa.Levi@example.co.il' }).expect(200);
    expect(res.body).toMatchObject({ tokenType: 'Bearer', accessTokenExpiresIn: 900 });
    expect(typeof res.body.refreshToken).toBe('string');
    const me = await request(h.app).get('/v1/me').set('Authorization', `Bearer ${res.body.accessToken}`).expect(200);
    expect(me.body.id).toBe(owner.id);
    // The refresh token works like one from /login.
    await request(h.app).post('/v1/auth/refresh').send({ refreshToken: res.body.refreshToken }).expect(200);
    const audit = await h.deps.db.auditLog.findFirst({ where: { action: 'LOGIN', resourceType: 'SESSION' } });
    expect(audit).toMatchObject({
      actorId: owner.id,
      actorRole: 'OWNER',
      outcome: 'ALLOWED',
      reason: 'demo login as OWNER',
    });
  });

  it('audits a staff login with the role the account acts in', async () => {
    const vet = await seedOwner('yael.barak@example.co.il');
    const clinic = await createClinic(h, await registerAdmin(h));
    await h.deps.db.clinicStaff.create({ data: { clinicId: clinic.id, userId: vet.id, role: 'VET' } });
    await request(h.app).post('/v1/auth/demo-login').send({ email: vet.email }).expect(200);
    const audit = await h.deps.db.auditLog.findFirst({
      where: { action: 'LOGIN', resourceType: 'SESSION', actorId: vet.id },
    });
    expect(audit).toMatchObject({ actorRole: 'VET', reason: 'demo login as VET' });
  });

  it('answers 404 for any other address, even an existing account', async () => {
    const other = await registerUser(h);
    await request(h.app).post('/v1/auth/demo-login').send({ email: other.email }).expect(404);
    // A listed address that was never seeded is 404 too.
    await request(h.app).post('/v1/auth/demo-login').send({ email: 'yael.barak@example.co.il' }).expect(404);
  });

  it('refuses a suspended demo account', async () => {
    const owner = await seedOwner('avi.cohen@example.co.il');
    await h.deps.db.user.update({ where: { id: owner.id }, data: { status: 'SUSPENDED' } });
    await request(h.app).post('/v1/auth/demo-login').send({ email: owner.email }).expect(404);
  });

  it('validates the body', async () => {
    await request(h.app).post('/v1/auth/demo-login').send({ email: 'not-an-email' }).expect(400);
  });
});

describe('demo logins when switched off', () => {
  // DEMO_MODE without DEMO_LOGIN_ENABLED: the route exists but gives nothing away.
  const off = {} as Awaited<ReturnType<typeof createTestDeps>> & { app: ReturnType<typeof createApp>['app'] };
  beforeAll(async () => {
    const deps = await createTestDeps(testConfig({ DEMO_MODE: 'true', DEMO_SECRET }));
    Object.assign(off, deps, { app: createApp(deps).app });
  });
  afterAll(async () => {
    await off.db?.$disconnect();
  });

  it('hides the accounts and answers 404', async () => {
    await resetDb(h.deps);
    await seedOwner('noa.levi@example.co.il');
    const cfg = await request(off.app).get('/v1/app-config').expect(200);
    expect(cfg.body).toMatchObject({ demoLogin: false, demoAccounts: [] });
    await request(off.app).post('/v1/auth/demo-login').send({ email: 'noa.levi@example.co.il' }).expect(404);
  });

  it('is rejected by the configuration outside DEMO_MODE', () => {
    expect(() => testConfig({ DEMO_LOGIN_ENABLED: 'true' })).toThrow(/DEMO_LOGIN_ENABLED needs DEMO_MODE/);
  });

  it('is rate-limited like /login', async () => {
    const deps = await createTestDeps(testConfig({ DEMO_MODE: 'true', DEMO_SECRET, AUTH_RATE_LIMIT_MAX: '2' }));
    try {
      const app = createApp(deps).app;
      const attempt = () => request(app).post('/v1/auth/demo-login').send({ email: 'x@example.co.il' });
      for (let i = 0; i < 2; i++) expect((await attempt()).status).toBe(404);
      expect((await attempt()).status).toBe(429);
    } finally {
      await deps.db.$disconnect();
    }
  });
});
