import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { createRedisRateLimitStore } from '../../src/lib/rate-limit.js';
import { createTestDeps, testConfig } from '../helpers/deps.js';

// Needs a real Redis: CI provides one; locally `redis-server --port 6390`.
const url = process.env.REDIS_URL_TEST ?? 'redis://localhost:6390';
const shared = createRedisRateLimitStore(url);
const dead = createRedisRateLimitStore('redis://localhost:1'); // nothing listens here

afterAll(async () => {
  await shared.redis.quit();
  dead.redis.disconnect();
});

const appWith = async (factory: typeof shared.factory) => {
  const deps = await createTestDeps(testConfig({ AUTH_RATE_LIMIT_MAX: '3' }));
  return { app: createApp({ ...deps, rateLimitStore: factory }).app, deps };
};

const login = (app: Awaited<ReturnType<typeof appWith>>['app']) =>
  request(app)
    .post('/v1/auth/login')
    .set('X-Forwarded-For', '203.0.113.7')
    .send({ email: 'nobody@example.co.il', password: 'wrong-password' });

describe('shared rate limiting (Redis)', () => {
  it('two API instances share one limit', async () => {
    await shared.redis.flushdb();
    const a = await appWith(shared.factory);
    const b = await appWith(shared.factory);
    const statuses = [];
    for (const app of [a.app, b.app, a.app]) statuses.push((await login(app)).status); // 3 attempts across both
    statuses.push((await login(b.app)).status); // 4th on either instance
    expect(statuses).toEqual([401, 401, 401, 429]);
    await Promise.all([a.deps.db.$disconnect(), b.deps.db.$disconnect()]);
  });

  it('fails open when Redis is unreachable', async () => {
    const c = await appWith(dead.factory);
    for (let i = 0; i < 5; i++) expect((await login(c.app)).status).toBe(401); // never 429, never 500
    await c.deps.db.$disconnect();
  });
});
