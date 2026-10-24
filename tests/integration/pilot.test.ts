import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { registerUser, useHarness } from '../helpers/harness.js';

const h = useHarness({ PILOT_MODE: 'true' });

describe('pilot mode', () => {
  it('reports the pilot and leaves the shop, plans and AI unmounted', async () => {
    const cfg = await request(h.app).get('/v1/app-config').expect(200);
    expect(cfg.body).toEqual({
      pilot: true,
      demo: false,
      features: { store: false, plans: false, ai: false },
      policies: { terms: '2026-10', privacy: '2026-10' },
      demoLogin: false,
      demoAccounts: [],
    });

    const owner = await registerUser(h);
    const pet = await request(h.app).post('/v1/pets').set(owner.auth).send({ name: 'Rex', species: 'DOG' }).expect(201);
    await request(h.app).get('/v1/store/products').expect(404);
    await request(h.app).get('/v1/membership/plans').expect(404);
    await request(h.app).get(`/v1/pets/${pet.body.id}/assistant`).set(owner.auth).expect(404);

    // The health file and what supports it still work.
    await request(h.app).get(`/v1/pets/${pet.body.id}/visits`).set(owner.auth).expect(200);
    await request(h.app).get(`/v1/pets/${pet.body.id}/care`).set(owner.auth).expect(200);
    expect(h.openApi.paths?.['/v1/store/products']).toBeUndefined();
  });
});
