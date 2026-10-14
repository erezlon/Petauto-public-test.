import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { lastMailToken, registerUser, useHarness } from '../helpers/harness.js';

const h = useHarness();

const validBody = {
  email: 'Dana.Cohen@Example.co.il',
  password: 'correct horse battery',
  firstName: 'דנה',
  lastName: 'כהן',
  phone: '050-123-4567',
  locale: 'he',
  acceptTerms: true,
  acceptPrivacyPolicy: true,
};

describe('POST /v1/auth/register', () => {
  it('creates the user, normalizes email and phone, records consents and sends verification', async () => {
    const res = await request(h.app).post('/v1/auth/register').send(validBody);
    expect(res.status).toBe(201);
    expect(res.body.tokens).toMatchObject({
      tokenType: 'Bearer',
      accessTokenExpiresIn: 900,
    });

    const user = await h.deps.db.user.findUniqueOrThrow({
      where: { id: res.body.userId },
      include: { consents: true },
    });
    expect(user.email).toBe('dana.cohen@example.co.il');
    expect(user.phoneE164).toBe('+972501234567');
    expect(user.passwordHash).toMatch(/^\$argon2id\$/);
    expect(user.consents.map((c) => [c.type, c.granted]).sort()).toEqual([
      ['MARKETING', false],
      ['PRIVACY_POLICY', true],
      ['TERMS_OF_SERVICE', true],
    ]);
    expect(h.deps.mailer.sent).toHaveLength(1);
    expect(h.deps.mailer.sent[0]).toMatchObject({
      template: 'verify-email',
      locale: 'he',
      to: 'dana.cohen@example.co.il',
    });
  });

  it('rejects a duplicate e-mail (case-insensitive) and a duplicate phone with 409', async () => {
    await request(h.app).post('/v1/auth/register').send(validBody).expect(201);
    const dupEmail = await request(h.app)
      .post('/v1/auth/register')
      .send({
        ...validBody,
        email: 'DANA.cohen@example.co.il',
        phone: undefined,
      });
    expect(dupEmail.status).toBe(409);
    expect(dupEmail.body.code).toBe('email_taken');
    const dupPhone = await request(h.app)
      .post('/v1/auth/register')
      .send({
        ...validBody,
        email: 'other@example.co.il',
        phone: '+972501234567',
      });
    expect(dupPhone.body.code).toBe('phone_taken');
  });

  it('requires consent, a long enough password and a valid Israeli phone', async () => {
    const res = await request(h.app)
      .post('/v1/auth/register')
      .send({
        ...validBody,
        acceptTerms: false,
        password: 'short',
        phone: '+1 202 555 0143',
      });
    expect(res.status).toBe(400);
    expect(res.headers['content-type']).toContain('application/problem+json');
    const paths = res.body.errors.map((e: { path: string }) => e.path);
    expect(paths).toEqual(expect.arrayContaining(['body.acceptTerms', 'body.password', 'body.phone']));
  });
});

describe('POST /v1/auth/login', () => {
  it('returns tokens for valid credentials', async () => {
    const user = await registerUser(h);
    const res = await request(h.app)
      .post('/v1/auth/login')
      .send({ email: user.email.toUpperCase(), password: user.password });
    expect(res.status).toBe(200);
    expect(res.body.accessToken).toBeTypeOf('string');
  });

  it('gives the same 401 for an unknown e-mail and a wrong password', async () => {
    const user = await registerUser(h);
    const wrong = await request(h.app).post('/v1/auth/login').send({ email: user.email, password: 'nope-nope-nope' });
    const unknown = await request(h.app)
      .post('/v1/auth/login')
      .send({ email: 'ghost@example.co.il', password: 'nope-nope-nope' });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.code).toBe('invalid_credentials');
    expect(unknown.body.code).toBe('invalid_credentials');
  });

  it('blocks suspended accounts with 403 only after a correct password', async () => {
    const user = await registerUser(h);
    await h.deps.db.user.update({
      where: { id: user.id },
      data: { status: 'SUSPENDED' },
    });
    expect(
      (await request(h.app).post('/v1/auth/login').send({ email: user.email, password: 'wrong-password' })).status,
    ).toBe(401);
    const res = await request(h.app).post('/v1/auth/login').send({ email: user.email, password: user.password });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('account_suspended');
  });
});

describe('POST /v1/auth/refresh', () => {
  it('rotates the refresh token', async () => {
    const user = await registerUser(h);
    const res = await request(h.app).post('/v1/auth/refresh').send({ refreshToken: user.refreshToken });
    expect(res.status).toBe(200);
    expect(res.body.refreshToken).not.toBe(user.refreshToken);
  });

  it('revokes the whole family when a rotated token is replayed', async () => {
    const user = await registerUser(h);
    const first = await request(h.app).post('/v1/auth/refresh').send({ refreshToken: user.refreshToken }).expect(200);
    // Attacker replays the original token...
    await request(h.app).post('/v1/auth/refresh').send({ refreshToken: user.refreshToken }).expect(401);
    // ...and the legitimate, newer token is now dead too.
    await request(h.app).post('/v1/auth/refresh').send({ refreshToken: first.body.refreshToken }).expect(401);
  });

  it('rejects unknown and expired tokens', async () => {
    const user = await registerUser(h);
    await request(h.app)
      .post('/v1/auth/refresh')
      .send({ refreshToken: 'x'.repeat(43) })
      .expect(401);
    await h.deps.db.refreshToken.updateMany({
      where: { userId: user.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await request(h.app).post('/v1/auth/refresh').send({ refreshToken: user.refreshToken }).expect(401);
  });
});

describe('POST /v1/auth/logout', () => {
  it('revokes the session', async () => {
    const user = await registerUser(h);
    await request(h.app).post('/v1/auth/logout').set(user.auth).send({ refreshToken: user.refreshToken }).expect(204);
    await request(h.app).post('/v1/auth/refresh').send({ refreshToken: user.refreshToken }).expect(401);
  });

  it("cannot revoke another user's session", async () => {
    const alice = await registerUser(h);
    const bob = await registerUser(h);
    await request(h.app).post('/v1/auth/logout').set(bob.auth).send({ refreshToken: alice.refreshToken }).expect(204);
    await request(h.app).post('/v1/auth/refresh').send({ refreshToken: alice.refreshToken }).expect(200);
  });

  it('requires authentication', async () => {
    const res = await request(h.app)
      .post('/v1/auth/logout')
      .send({ refreshToken: 'x'.repeat(43) });
    expect(res.status).toBe(401);
  });
});

describe('e-mail verification', () => {
  it('verifies with the mailed token, once', async () => {
    const user = await registerUser(h);
    const token = lastMailToken(h, 'verify-email');
    await request(h.app).post('/v1/auth/verify-email').send({ token }).expect(204);
    const me = await request(h.app).get('/v1/me').set(user.auth);
    expect(me.body.emailVerified).toBe(true);
    await request(h.app).post('/v1/auth/verify-email').send({ token }).expect(401);
  });

  it('resend invalidates the previous token; 409 once verified', async () => {
    const user = await registerUser(h);
    const oldToken = lastMailToken(h, 'verify-email');
    await request(h.app).post('/v1/auth/resend-verification').set(user.auth).expect(202);
    const newToken = lastMailToken(h, 'verify-email');
    expect(newToken).not.toBe(oldToken);
    await request(h.app).post('/v1/auth/verify-email').send({ token: oldToken }).expect(401);
    await request(h.app).post('/v1/auth/verify-email').send({ token: newToken }).expect(204);
    await request(h.app).post('/v1/auth/resend-verification').set(user.auth).expect(409);
  });
});

describe('password reset', () => {
  it('is 202 whether or not the account exists, and only mails real accounts', async () => {
    const user = await registerUser(h);
    h.deps.mailer.sent.length = 0;
    await request(h.app).post('/v1/auth/password/forgot').send({ email: 'ghost@example.co.il' }).expect(202);
    expect(h.deps.mailer.sent).toHaveLength(0);
    await request(h.app).post('/v1/auth/password/forgot').send({ email: user.email }).expect(202);
    expect(h.deps.mailer.sent).toHaveLength(1);
  });

  it('sets the new password and signs out every session', async () => {
    const user = await registerUser(h);
    await request(h.app).post('/v1/auth/password/forgot').send({ email: user.email }).expect(202);
    const token = lastMailToken(h, 'reset-password');
    await request(h.app)
      .post('/v1/auth/password/reset')
      .send({ token, newPassword: 'a brand new passphrase' })
      .expect(204);

    await request(h.app).post('/v1/auth/refresh').send({ refreshToken: user.refreshToken }).expect(401);
    await request(h.app).post('/v1/auth/login').send({ email: user.email, password: user.password }).expect(401);
    await request(h.app)
      .post('/v1/auth/login')
      .send({ email: user.email, password: 'a brand new passphrase' })
      .expect(200);
    await request(h.app)
      .post('/v1/auth/password/reset')
      .send({ token, newPassword: 'yet another passphrase' })
      .expect(401);
  });

  it('rejects expired reset tokens', async () => {
    const user = await registerUser(h);
    await request(h.app).post('/v1/auth/password/forgot').send({ email: user.email });
    const token = lastMailToken(h, 'reset-password');
    await h.deps.db.emailToken.updateMany({
      where: { userId: user.id },
      data: { expiresAt: new Date(Date.now() - 1) },
    });
    await request(h.app)
      .post('/v1/auth/password/reset')
      .send({ token, newPassword: 'a brand new passphrase' })
      .expect(401);
  });
});

describe('access tokens', () => {
  it('stop working as soon as the account is suspended', async () => {
    const user = await registerUser(h);
    await request(h.app).get('/v1/me').set(user.auth).expect(200);
    await h.deps.db.user.update({
      where: { id: user.id },
      data: { status: 'SUSPENDED' },
    });
    const res = await request(h.app).get('/v1/me').set(user.auth);
    expect(res.status).toBe(403);
  });

  it('rejects malformed and forged tokens', async () => {
    await request(h.app).get('/v1/me').set('Authorization', 'Bearer not-a-jwt').expect(401);
    await request(h.app).get('/v1/me').set('Authorization', 'Basic abc').expect(401);
  });
});
