import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { processDueDataRequests } from '../../src/modules/privacy/processor.js';
import { registerAdmin, registerUser, useHarness } from '../helpers/harness.js';

const h = useHarness();
const runJob = () => processDueDataRequests(h.deps);

describe('data export', () => {
  it('builds a JSON bundle of all my data and offers a signed download', async () => {
    const user = await registerUser(h, { phone: '050-765-4321' });
    await request(h.app).post('/v1/pets').set(user.auth).send({ name: 'Luna', species: 'CAT' }).expect(201);
    const created = await request(h.app).post('/v1/me/data-export').set(user.auth).expect(202);
    expect(created.body).toMatchObject({
      type: 'EXPORT',
      status: 'PENDING',
      downloadUrl: null,
    });
    await request(h.app).post('/v1/me/data-export').set(user.auth).expect(409); // one at a time

    expect(await runJob()).toEqual({ completed: 1, failed: 0 });

    const list = await request(h.app).get('/v1/me/data-requests').set(user.auth).expect(200);
    expect(list.body.items[0]).toMatchObject({ status: 'COMPLETED' });
    expect(list.body.items[0].downloadUrl).toBeTruthy();

    const [key] = [...h.deps.storage.objects.keys()];
    const bundle = JSON.parse(new TextDecoder().decode(h.deps.storage.objects.get(key!)!.body));
    expect(bundle).toMatchObject({
      format: 'petauto-export',
      version: 1,
      account: { id: user.id, email: user.email, phone: '+972507654321' },
      pets: [{ name: 'Luna', species: 'CAT' }],
    });
    expect(bundle.consents.length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(bundle)).not.toContain('argon2');
  });

  it("does not expose other users' requests", async () => {
    const alice = await registerUser(h);
    const bob = await registerUser(h);
    await request(h.app).post('/v1/me/data-export').set(alice.auth).expect(202);
    expect((await request(h.app).get('/v1/me/data-requests').set(bob.auth)).body.items).toHaveLength(0);
  });
});

describe('erasure', () => {
  it('requires the password, schedules after the grace period and can be cancelled', async () => {
    const user = await registerUser(h);
    await request(h.app).post('/v1/me/erasure').set(user.auth).send({ password: 'wrong-password' }).expect(401);
    const res = await request(h.app)
      .post('/v1/me/erasure')
      .set(user.auth)
      .send({ password: user.password })
      .expect(202);
    const days = (new Date(res.body.executeAfter).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(29.9);
    expect((await request(h.app).get('/v1/me').set(user.auth)).body.status).toBe('PENDING_ERASURE');
    await request(h.app).post('/v1/me/erasure').set(user.auth).send({ password: user.password }).expect(409);

    expect(await runJob()).toEqual({ completed: 0, failed: 0 }); // not due yet

    await request(h.app).post('/v1/me/erasure/cancel').set(user.auth).expect(200);
    expect((await request(h.app).get('/v1/me').set(user.auth)).body.status).toBe('ACTIVE');
    await request(h.app).post('/v1/me/erasure/cancel').set(user.auth).expect(409);
  });

  it('erases personal data when due, keeping a tombstone', async () => {
    const user = await registerUser(h, { phone: '050-765-4321' });
    const pet = (
      await request(h.app).post('/v1/pets').set(user.auth).send({
        name: 'Luna',
        species: 'CAT',
        microchipNumber: '376098100123456',
      })
    ).body;
    const photoKey = `pets/${pet.id}/photo/a.png`;
    await h.deps.storage.put(photoKey, new Uint8Array(10), 'image/png');
    await request(h.app).put(`/v1/pets/${pet.id}/photo`).set(user.auth).send({ key: photoKey }).expect(200);

    await request(h.app).post('/v1/me/erasure').set(user.auth).send({ password: user.password }).expect(202);
    await h.deps.db.dataRequest.updateMany({
      where: { userId: user.id },
      data: { executeAfter: new Date(Date.now() - 1000) },
    });
    expect(await runJob()).toEqual({ completed: 1, failed: 0 });

    const row = await h.deps.db.user.findUniqueOrThrow({
      where: { id: user.id },
    });
    expect(row).toMatchObject({
      status: 'ERASED',
      phoneE164: null,
      firstName: '',
      lastName: '',
    });
    expect(row.email).not.toBe(user.email);
    const petRow = await h.deps.db.pet.findUniqueOrThrow({
      where: { id: pet.id },
    });
    expect(petRow).toMatchObject({
      name: '[erased]',
      microchipNumber: null,
      photoKey: null,
    });
    expect(petRow.deletedAt).not.toBeNull();
    expect(h.deps.storage.objects.has(photoKey)).toBe(false);
    expect(await h.deps.db.consent.count({ where: { userId: user.id } })).toBe(0);

    // Every credential is dead.
    await request(h.app).get('/v1/me').set(user.auth).expect(401);
    await request(h.app).post('/v1/auth/refresh').send({ refreshToken: user.refreshToken }).expect(401);
    await request(h.app).post('/v1/auth/login').send({ email: user.email, password: user.password }).expect(401);
    // The e-mail can be registered again as a new account.
    await registerUser(h, { email: user.email });
  });
});

describe('admin data requests', () => {
  it('lists requests for admins only', async () => {
    const admin = await registerAdmin(h);
    const user = await registerUser(h);
    await request(h.app).post('/v1/me/data-export').set(user.auth).expect(202);
    const res = await request(h.app)
      .get('/v1/admin/data-requests')
      .query({ type: 'EXPORT' })
      .set(admin.auth)
      .expect(200);
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0]).toMatchObject({
      userId: user.id,
      status: 'PENDING',
    });
    await request(h.app).get('/v1/admin/data-requests').set(user.auth).expect(403);
  });
});
