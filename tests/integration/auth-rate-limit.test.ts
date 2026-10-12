import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { useHarness } from '../helpers/harness.js';

const h = useHarness({ AUTH_RATE_LIMIT_MAX: '3' });

describe('auth rate limiting', () => {
  it('returns 429 problem+json after the per-IP limit', async () => {
    const attempt = () =>
      request(h.app).post('/v1/auth/login').send({ email: 'x@example.co.il', password: 'whatever-pass' });
    for (let i = 0; i < 3; i++) expect((await attempt()).status).toBe(401);
    const res = await attempt();
    expect(res.status).toBe(429);
    expect(res.body.code).toBe('too_many_requests');
  });
});
