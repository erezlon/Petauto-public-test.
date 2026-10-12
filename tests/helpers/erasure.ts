import request from 'supertest';
import { processDueDataRequests } from '../../src/modules/privacy/processor.js';
import type { Harness, TestUser } from './harness.js';

/** Requests erasure, fast-forwards the grace period and runs the job. */
export async function eraseNow(h: Harness, user: TestUser) {
  await request(h.app).post('/v1/me/erasure').set(user.auth).send({ password: user.password }).expect(202);
  await h.deps.db.dataRequest.updateMany({
    where: { userId: user.id },
    data: { executeAfter: new Date(Date.now() - 1000) },
  });
  return processDueDataRequests(h.deps);
}
