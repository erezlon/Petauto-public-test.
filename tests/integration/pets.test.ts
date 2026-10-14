import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { registerUser, useHarness, type TestUser } from '../helpers/harness.js';

const h = useHarness();

const createPet = (user: TestUser, body: Record<string, unknown> = {}) =>
  request(h.app)
    .post('/v1/pets')
    .set(user.auth)
    .send({ name: 'בונבון', species: 'DOG', ...body });

describe('pets CRUD', () => {
  it('creates a pet with defaults', async () => {
    const owner = await registerUser(h);
    const res = await createPet(owner, {
      breed: 'Canaan Dog',
      dateOfBirth: '2021-03-14',
      dobIsEstimate: true,
      microchipNumber: '376098100123456',
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      ownerId: owner.id,
      name: 'בונבון',
      species: 'DOG',
      breed: 'Canaan Dog',
      sex: 'UNKNOWN',
      neutered: null,
      dateOfBirth: '2021-03-14',
      dobIsEstimate: true,
      microchipNumber: '376098100123456',
      photoUrl: null,
    });
  });

  it('lets one owner have many pets, listed oldest first, and only their own', async () => {
    const owner = await registerUser(h);
    const other = await registerUser(h);
    for (const [name, species] of [
      ['Rex', 'DOG'],
      ['Mitzi', 'CAT'],
      ['Shoko', 'RABBIT'],
      ['Tuki', 'BIRD'],
    ] as const) {
      await createPet(owner, { name, species }).expect(201);
    }
    await createPet(other, { name: 'Other' }).expect(201);
    const res = await request(h.app).get('/v1/pets').set(owner.auth).expect(200);
    expect(res.body.items.map((p: { name: string }) => p.name)).toEqual(['Rex', 'Mitzi', 'Shoko', 'Tuki']);
  });

  it('validates input', async () => {
    const owner = await registerUser(h);
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    const res = await createPet(owner, {
      species: 'DRAGON',
      microchipNumber: '12345',
      dateOfBirth: tomorrow,
      name: '',
    });
    expect(res.status).toBe(400);
    const paths = res.body.errors.map((e: { path: string }) => e.path);
    expect(paths).toEqual(
      expect.arrayContaining(['body.species', 'body.microchipNumber', 'body.dateOfBirth', 'body.name']),
    );
  });

  it('rejects a microchip already registered to another pet', async () => {
    const a = await registerUser(h);
    const b = await registerUser(h);
    await createPet(a, { microchipNumber: '376098100123456' }).expect(201);
    const res = await createPet(b, { microchipNumber: '376098100123456' });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('microchip_taken');
  });

  it('updates and clears fields; chip conflicts on update are 409', async () => {
    const owner = await registerUser(h);
    const pet = (await createPet(owner, { breed: 'Mix' })).body;
    await createPet(owner, {
      name: 'Two',
      microchipNumber: '376098100999999',
    }).expect(201);
    const res = await request(h.app)
      .patch(`/v1/pets/${pet.id}`)
      .set(owner.auth)
      .send({ breed: null, neutered: true, sex: 'FEMALE' })
      .expect(200);
    expect(res.body).toMatchObject({
      breed: null,
      neutered: true,
      sex: 'FEMALE',
    });
    const conflict = await request(h.app)
      .patch(`/v1/pets/${pet.id}`)
      .set(owner.auth)
      .send({ microchipNumber: '376098100999999' });
    expect(conflict.status).toBe(409);
  });

  it("hides other owners' pets as 404 for every operation", async () => {
    const owner = await registerUser(h);
    const stranger = await registerUser(h);
    const pet = (await createPet(owner)).body;
    const ops = [
      request(h.app).get(`/v1/pets/${pet.id}`).set(stranger.auth),
      request(h.app).patch(`/v1/pets/${pet.id}`).set(stranger.auth).send({ name: 'Mine now' }),
      request(h.app).delete(`/v1/pets/${pet.id}`).set(stranger.auth),
      request(h.app)
        .post(`/v1/pets/${pet.id}/photo/upload-url`)
        .set(stranger.auth)
        .send({ contentType: 'image/jpeg', sizeBytes: 1000 }),
      request(h.app)
        .put(`/v1/pets/${pet.id}/photo`)
        .set(stranger.auth)
        .send({ key: `pets/${pet.id}/photo/x.jpg` }),
      request(h.app).delete(`/v1/pets/${pet.id}/photo`).set(stranger.auth),
    ];
    for (const res of await Promise.all(ops)) expect(res.status).toBe(404);
  });

  it('soft-deletes, releasing the microchip', async () => {
    const owner = await registerUser(h);
    const pet = (await createPet(owner, { microchipNumber: '376098100123456' })).body;
    await request(h.app).delete(`/v1/pets/${pet.id}`).set(owner.auth).expect(204);
    await request(h.app).get(`/v1/pets/${pet.id}`).set(owner.auth).expect(404);
    expect((await request(h.app).get('/v1/pets').set(owner.auth)).body.items).toHaveLength(0);
    await createPet(owner, { microchipNumber: '376098100123456' }).expect(201);
  });

  it('rejects a non-uuid id with 400', async () => {
    const owner = await registerUser(h);
    expect((await request(h.app).get('/v1/pets/123').set(owner.auth)).status).toBe(400);
  });
});

describe('pet photos', () => {
  it('issues a signed upload, attaches the uploaded object and returns a signed URL', async () => {
    const owner = await registerUser(h);
    const pet = (await createPet(owner)).body;
    const upload = await request(h.app)
      .post(`/v1/pets/${pet.id}/photo/upload-url`)
      .set(owner.auth)
      .send({ contentType: 'image/png', sizeBytes: 2048 })
      .expect(201);
    expect(upload.body.key).toMatch(new RegExp(`^pets/${pet.id}/photo/[0-9a-f-]+\\.png$`));
    expect(upload.body.upload.headers).toEqual({
      'Content-Type': 'image/png',
      'Content-Length': '2048',
    });

    // Attaching before the upload happened fails.
    await request(h.app).put(`/v1/pets/${pet.id}/photo`).set(owner.auth).send({ key: upload.body.key }).expect(400);

    await h.deps.storage.put(upload.body.key, new Uint8Array(2048), 'image/png');
    const attached = await request(h.app)
      .put(`/v1/pets/${pet.id}/photo`)
      .set(owner.auth)
      .send({ key: upload.body.key })
      .expect(200);
    expect(attached.body.photoUrl).toContain(encodeURIComponent(upload.body.key));

    await request(h.app).delete(`/v1/pets/${pet.id}/photo`).set(owner.auth).expect(204);
    expect(h.deps.storage.objects.has(upload.body.key)).toBe(false);
  });

  it('rejects oversize or non-image uploads and keys from another pet', async () => {
    const owner = await registerUser(h);
    const pet = (await createPet(owner)).body;
    const other = (await createPet(owner, { name: 'Other' })).body;
    await request(h.app)
      .post(`/v1/pets/${pet.id}/photo/upload-url`)
      .set(owner.auth)
      .send({ contentType: 'image/png', sizeBytes: 6 * 1024 * 1024 })
      .expect(400);
    await request(h.app)
      .post(`/v1/pets/${pet.id}/photo/upload-url`)
      .set(owner.auth)
      .send({ contentType: 'application/pdf', sizeBytes: 100 })
      .expect(400);

    const otherKey = `pets/${other.id}/photo/x.png`;
    await h.deps.storage.put(otherKey, new Uint8Array(10), 'image/png');
    await request(h.app).put(`/v1/pets/${pet.id}/photo`).set(owner.auth).send({ key: otherKey }).expect(400);

    const wrongType = `pets/${pet.id}/photo/x.png`;
    await h.deps.storage.put(wrongType, new Uint8Array(10), 'text/html');
    await request(h.app).put(`/v1/pets/${pet.id}/photo`).set(owner.auth).send({ key: wrongType }).expect(400);
  });
});
