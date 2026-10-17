import { randomBytes } from 'node:crypto';
import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { createDbStorage } from '../../src/lib/storage/db-storage.js';
import { registerUser, useHarness } from '../helpers/harness.js';

const h = useHarness();
const BASE = 'https://demo.example';

function setup(maxUploadBytes = 1024 * 1024) {
  const storage = createDbStorage({ db: h.deps.db, publicBaseUrl: BASE, signingKey: randomBytes(32), maxUploadBytes });
  const app = express().use('/v1/blobs', storage.router);
  return { storage, app };
}
const path = (url: string) => {
  expect(url.startsWith(`${BASE}/v1/blobs/`)).toBe(true);
  return url.slice(BASE.length);
};

describe('DEMO_MODE database storage', () => {
  it('accepts only the signed type and exact size, then serves the object by signed link', async () => {
    const { storage, app } = setup();
    const bytes = Buffer.from('fake-jpeg-bytes');
    const up = await storage.presignUpload('pets/p1/photo/a.jpg', 'image/jpeg', bytes.length, 600);

    await request(app).put(path(up.url)).set('Content-Type', 'image/png').send(bytes).expect(403);
    await request(app).put(path(up.url)).set('Content-Type', 'image/jpeg').send(Buffer.from('short')).expect(403);
    await request(app)
      .put(`${path(up.url)}x`)
      .set('Content-Type', 'image/jpeg')
      .send(bytes)
      .expect(403);
    expect(await storage.head('pets/p1/photo/a.jpg')).toBeNull();

    await request(app).put(path(up.url)).set('Content-Type', 'image/jpeg').send(bytes).expect(200);
    expect(await storage.head('pets/p1/photo/a.jpg')).toEqual({ sizeBytes: bytes.length, contentType: 'image/jpeg' });

    const url = await storage.presignDownload('pets/p1/photo/a.jpg', 300, 'שוקו.jpg');
    const res = await request(app).get(path(url)).expect(200);
    expect(res.headers['content-type']).toBe('image/jpeg');
    expect(res.headers['access-control-allow-origin']).toBe('*');
    expect(res.headers['content-disposition']).toContain("filename*=UTF-8''");
    expect(Buffer.from(res.body)).toEqual(bytes);

    // A download link can't be used to upload, and vice versa.
    await request(app).put(path(url)).set('Content-Type', 'image/jpeg').send(bytes).expect(403);
    await request(app).get(path(up.url)).expect(403);
  });

  it('rejects expired links, answers CORS preflights, and supports put/get/list/delete', async () => {
    const { storage, app } = setup();
    const expired = await storage.presignUpload('k', 'text/plain', 2, -1);
    await request(app).put(path(expired.url)).set('Content-Type', 'text/plain').send('hi').expect(403);

    const pre = await request(app).options(path(expired.url)).expect(204);
    expect(pre.headers['access-control-allow-methods']).toContain('PUT');

    await storage.put('exports/u1/a.json', '{"a":1}', 'application/json');
    await storage.put('exports/u1/b.json', '{"b":2}', 'application/json');
    expect(await storage.list('exports/u1/')).toEqual(['exports/u1/a.json', 'exports/u1/b.json']);
    expect(new TextDecoder().decode((await storage.get('exports/u1/a.json'))!)).toBe('{"a":1}');
    await storage.delete('exports/u1/a.json');
    expect(await storage.get('exports/u1/a.json')).toBeNull();
    await request(app)
      .get(path(await storage.presignDownload('exports/u1/a.json', 60)))
      .expect(404);
  });

  it('enforces the upload size limit', async () => {
    const { storage, app } = setup(10);
    const up = await storage.presignUpload('big', 'application/octet-stream', 20, 600);
    const res = await request(app)
      .put(path(up.url))
      .set('Content-Type', 'application/octet-stream')
      .send(Buffer.alloc(20));
    expect(res.status).toBe(413);
  });

  it('works end to end for a pet photo through the API', async () => {
    const storage = createDbStorage({
      db: h.deps.db,
      publicBaseUrl: BASE,
      signingKey: randomBytes(32),
      maxUploadBytes: 5 * 1024 * 1024,
    });
    const { app } = createApp({ ...h.deps, storage, routers: [{ path: '/v1/blobs', router: storage.router }] });
    const owner = await registerUser(h);
    const pet = await request(app).post('/v1/pets').set(owner.auth).send({ name: 'Bamba', species: 'DOG' }).expect(201);
    const photo = randomBytes(2048);

    const slot = await request(app)
      .post(`/v1/pets/${pet.body.id}/photo/upload-url`)
      .set(owner.auth)
      .send({ contentType: 'image/jpeg', sizeBytes: photo.length })
      .expect(201);
    await request(app).put(path(slot.body.upload.url)).set('Content-Type', 'image/jpeg').send(photo).expect(200);
    const updated = await request(app)
      .put(`/v1/pets/${pet.body.id}/photo`)
      .set(owner.auth)
      .send({ key: slot.body.key })
      .expect(200);

    const img = await request(app).get(path(updated.body.photoUrl)).expect(200);
    expect(Buffer.from(img.body)).toEqual(photo);
    // Served cross-origin like a bucket: no same-origin resource policy from helmet.
    expect(img.headers['cross-origin-resource-policy']).toBeUndefined();
    expect(img.headers['access-control-allow-origin']).toBe('*');

    // Removing the photo deletes the stored object.
    await request(app).delete(`/v1/pets/${pet.body.id}/photo`).set(owner.auth).expect(204);
    expect(await storage.head(slot.body.key)).toBeNull();
  });
});
