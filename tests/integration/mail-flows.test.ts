import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { processDueDataRequests } from '../../src/modules/privacy/processor.js';
import { registerUser, useHarness } from '../helpers/harness.js';

const h = useHarness();

describe('privacy e-mails', () => {
  it('tells users when erasure is scheduled and when their export is ready', async () => {
    const user = await registerUser(h, { locale: 'ar' });
    await request(h.app).post('/v1/me/erasure').set(user.auth).send({ password: user.password }).expect(202);
    const erasure = h.deps.mailer.sent.find((m) => m.template === 'erasure-scheduled');
    expect(erasure).toMatchObject({ to: user.email, locale: 'ar' });
    expect(erasure!.data.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    await request(h.app).post('/v1/me/erasure/cancel').set(user.auth).expect(200);
    await request(h.app).post('/v1/me/data-export').set(user.auth).expect(202);
    await processDueDataRequests(h.deps);
    expect(h.deps.mailer.sent.find((m) => m.template === 'export-ready')).toMatchObject({
      to: user.email,
      locale: 'ar',
    });
  });
});
