import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { registerAdmin, registerUser, useHarness } from '../helpers/harness.js';

const h = useHarness();

describe('/v1/me', () => {
  it('returns my profile without internal fields', async () => {
    const user = await registerUser(h, { phone: '052-555-1234', locale: 'ar' });
    const res = await request(h.app).get('/v1/me').set(user.auth).expect(200);
    expect(res.body).toMatchObject({
      id: user.id,
      email: user.email,
      phone: '+972525551234',
      locale: 'ar',
      platformRole: 'USER',
      status: 'ACTIVE',
      vetProfile: null,
    });
    expect(res.body).not.toHaveProperty('passwordHash');
  });

  it('updates profile fields and clears the phone with null', async () => {
    const user = await registerUser(h, { phone: '052-555-1234' });
    const res = await request(h.app)
      .patch('/v1/me')
      .set(user.auth)
      .send({ firstName: 'سارة', locale: 'en', phone: null })
      .expect(200);
    expect(res.body).toMatchObject({
      firstName: 'سارة',
      locale: 'en',
      phone: null,
    });
  });

  it('rejects unknown fields (no e-mail change), empty patches and taken phones', async () => {
    const alice = await registerUser(h, { phone: '052-555-1234' });
    const bob = await registerUser(h);
    expect((await request(h.app).patch('/v1/me').set(bob.auth).send({ email: 'new@example.co.il' })).status).toBe(400);
    expect((await request(h.app).patch('/v1/me').set(bob.auth).send({})).status).toBe(400);
    const taken = await request(h.app).patch('/v1/me').set(bob.auth).send({ phone: '0525551234' });
    expect(taken.status).toBe(409);
    expect(alice.id).not.toBe(bob.id);
  });

  it('requires authentication', async () => {
    const res = await request(h.app).get('/v1/me');
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('unauthenticated');
  });
});

describe('/v1/me/consents', () => {
  it('lists the current consent per type and records changes as new entries', async () => {
    const user = await registerUser(h);
    await request(h.app).post('/v1/me/consents').set(user.auth).send({ type: 'MARKETING', granted: true }).expect(201);
    await request(h.app)
      .post('/v1/me/consents')
      .set(user.auth)
      .send({ type: 'MEDICAL_DATA_PROCESSING', granted: true })
      .expect(201);
    await request(h.app).post('/v1/me/consents').set(user.auth).send({ type: 'MARKETING', granted: false }).expect(201);

    const res = await request(h.app).get('/v1/me/consents').set(user.auth).expect(200);
    const byType = Object.fromEntries(
      res.body.items.map((c: { type: string; granted: boolean }) => [c.type, c.granted]),
    );
    expect(byType).toEqual({
      MARKETING: false,
      MEDICAL_DATA_PROCESSING: true,
      TERMS_OF_SERVICE: true,
      PRIVACY_POLICY: true,
    });
    expect(
      await h.deps.db.consent.count({
        where: { userId: user.id, type: 'MARKETING' },
      }),
    ).toBe(3); // ledger kept
  });

  it('does not allow withdrawing Terms consent here', async () => {
    const user = await registerUser(h);
    const res = await request(h.app)
      .post('/v1/me/consents')
      .set(user.auth)
      .send({ type: 'TERMS_OF_SERVICE', granted: false });
    expect(res.status).toBe(400);
  });
});

describe('vet applications', () => {
  it('submit -> admin verifies -> visible on profile', async () => {
    const vet = await registerUser(h);
    const admin = await registerAdmin(h);
    const submitted = await request(h.app)
      .post('/v1/me/vet-profile')
      .set(vet.auth)
      .send({
        licenseNumber: 'IL-12345',
        bio: { he: 'וטרינרית בירושלים', ar: 'طبيبة بيطرية في القدس' },
      })
      .expect(201);
    expect(submitted.body.status).toBe('PENDING');

    const pending = await request(h.app).get('/v1/admin/vets').set(admin.auth).expect(200);
    expect(pending.body.items).toHaveLength(1);
    expect(pending.body.items[0]).toMatchObject({
      userId: vet.id,
      licenseNumber: 'IL-12345',
      email: vet.email,
    });

    await request(h.app)
      .post(`/v1/admin/vets/${vet.id}/review`)
      .set(admin.auth)
      .send({ decision: 'VERIFIED' })
      .expect(200);
    const me = await request(h.app).get('/v1/me').set(vet.auth).expect(200);
    expect(me.body.vetProfile).toMatchObject({
      status: 'VERIFIED',
      bio: { he: 'וטרינרית בירושלים' },
    });

    // Already decided: cannot re-review or re-apply.
    await request(h.app)
      .post(`/v1/admin/vets/${vet.id}/review`)
      .set(admin.auth)
      .send({ decision: 'REJECTED' })
      .expect(409);
    await request(h.app).post('/v1/me/vet-profile').set(vet.auth).send({ licenseNumber: 'IL-12345' }).expect(409);
  });

  it('allows re-applying after rejection, but not with someone else’s licence', async () => {
    const vet = await registerUser(h);
    const other = await registerUser(h);
    const admin = await registerAdmin(h);
    await request(h.app).post('/v1/me/vet-profile').set(vet.auth).send({ licenseNumber: 'IL-1' }).expect(201);
    await request(h.app)
      .post(`/v1/admin/vets/${vet.id}/review`)
      .set(admin.auth)
      .send({ decision: 'REJECTED' })
      .expect(200);
    await request(h.app).post('/v1/me/vet-profile').set(vet.auth).send({ licenseNumber: 'IL-2' }).expect(201);
    await request(h.app).post('/v1/me/vet-profile').set(other.auth).send({ licenseNumber: 'IL-2' }).expect(409);
  });
});

describe('admin user management', () => {
  it('is forbidden to regular users', async () => {
    const user = await registerUser(h);
    expect((await request(h.app).get('/v1/admin/users').set(user.auth)).status).toBe(403);
    expect((await request(h.app).get('/v1/admin/vets').set(user.auth)).status).toBe(403);
    expect(
      (await request(h.app).patch(`/v1/admin/users/${user.id}`).set(user.auth).send({ platformRole: 'PLATFORM_ADMIN' }))
        .status,
    ).toBe(403);
  });

  it('searches and paginates users', async () => {
    const admin = await registerAdmin(h);
    for (let i = 0; i < 3; i++) await registerUser(h, { lastName: 'Levi' });
    const first = await request(h.app)
      .get('/v1/admin/users')
      .query({ q: 'levi', limit: 2 })
      .set(admin.auth)
      .expect(200);
    expect(first.body.items).toHaveLength(2);
    expect(first.body.nextCursor).toBeTruthy();
    const second = await request(h.app)
      .get('/v1/admin/users')
      .query({ q: 'levi', limit: 2, cursor: first.body.nextCursor })
      .set(admin.auth)
      .expect(200);
    expect(second.body.items).toHaveLength(1);
    expect(second.body.nextCursor).toBeNull();
  });

  it('suspends a user and revokes their sessions; admins cannot change themselves', async () => {
    const admin = await registerAdmin(h);
    const user = await registerUser(h);
    const res = await request(h.app)
      .patch(`/v1/admin/users/${user.id}`)
      .set(admin.auth)
      .send({ status: 'SUSPENDED' })
      .expect(200);
    expect(res.body.status).toBe('SUSPENDED');
    await request(h.app).post('/v1/auth/refresh').send({ refreshToken: user.refreshToken }).expect(401);
    await request(h.app)
      .patch(`/v1/admin/users/${admin.id}`)
      .set(admin.auth)
      .send({ platformRole: 'USER' })
      .expect(409);
    await request(h.app)
      .patch('/v1/admin/users/00000000-0000-7000-8000-000000000000')
      .set(admin.auth)
      .send({ status: 'ACTIVE' })
      .expect(404);
  });
});

describe('profile photos', () => {
  it('issues a signed upload, attaches the uploaded object, serves a signed URL, and removes it', async () => {
    const user = await registerUser(h);
    const upload = await request(h.app)
      .post('/v1/me/photo/upload-url')
      .set(user.auth)
      .send({ contentType: 'image/jpeg', sizeBytes: 1024 })
      .expect(201);
    expect(upload.body.key).toMatch(new RegExp(`^users/${user.id}/photo/[0-9a-f-]+\\.jpg$`));
    // Before the upload happened, or with someone else's key: refused.
    await request(h.app).put('/v1/me/photo').set(user.auth).send({ key: upload.body.key }).expect(400);
    const other = await registerUser(h);
    await request(h.app).put('/v1/me/photo').set(other.auth).send({ key: upload.body.key }).expect(400);

    await h.deps.storage.put(upload.body.key, new Uint8Array(1024), 'image/jpeg');
    const me = await request(h.app).put('/v1/me/photo').set(user.auth).send({ key: upload.body.key }).expect(200);
    expect(me.body.photoUrl).toContain(encodeURIComponent(upload.body.key));
    expect((await request(h.app).get('/v1/me').set(user.auth)).body.photoUrl).toContain('users%2F');
    expect((await request(h.app).get('/v1/me').set(other.auth)).body.photoUrl).toBeNull();

    await request(h.app).delete('/v1/me/photo').set(user.auth).expect(204);
    expect((await request(h.app).get('/v1/me').set(user.auth)).body.photoUrl).toBeNull();
    expect(await h.deps.storage.head(upload.body.key)).toBeNull();
  });
});
