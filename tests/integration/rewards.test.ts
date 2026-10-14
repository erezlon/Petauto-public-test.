import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { processDueDataRequests } from '../../src/modules/privacy/processor.js';
import { eraseNow } from '../helpers/erasure.js';
import { useHarness } from '../helpers/harness.js';
import {
  claim,
  enablePayouts,
  pay,
  report,
  rewardStatus,
  rewardWorld,
  runJob,
  skipCoolOff,
  TEL_AVIV,
  verified,
  webhook,
} from '../helpers/rewards.js';

const h = useHarness();

describe('lost-pet reports', () => {
  it('shows the public an approximate location only, and the owner the exact one', async () => {
    const w = await rewardWorld(h);
    const { report: r, payment } = await report(h, w);
    expect(payment).toBeNull();
    expect(r.exactLocation).toEqual(TEL_AVIV);

    const near = await request(h.app)
      .get('/v1/lost-reports/near')
      .query({ lat: 32.08, lng: 34.78, radiusKm: 2 })
      .expect(200);
    const item = near.body.items[0];
    expect(item).toMatchObject({
      id: r.id,
      pet: { name: 'בל', species: 'DOG' },
      description: 'כלבה לבנה, קולר אדום',
      reward: null,
    });
    expect(item).not.toHaveProperty('exactLocation');
    expect(item.approximateLocation).not.toEqual(TEL_AVIV);
    expect(Math.abs(item.approximateLocation.lat - TEL_AVIV.lat)).toBeLessThanOrEqual(0.0015 + 1e-9);
    expect(item.distanceMeters % 100).toBe(0);

    const publicView = await request(h.app).get(`/v1/lost-reports/${r.id}`).expect(200);
    expect(publicView.body).not.toHaveProperty('exactLocation');
    const ownerView = await request(h.app).get(`/v1/lost-reports/${r.id}`).set(w.owner.auth).expect(200);
    expect(ownerView.body.exactLocation).toEqual(TEL_AVIV);
  });

  it('validates: one open report per pet, own pets only, reward bounds, verified e-mail for rewards', async () => {
    const w = await rewardWorld(h);
    await report(h, w);
    const body = { petId: w.petId, lastSeenAt: new Date().toISOString(), location: TEL_AVIV };
    expect((await request(h.app).post('/v1/lost-reports').set(w.owner.auth).send(body)).status).toBe(409);
    expect((await request(h.app).post('/v1/lost-reports').set(w.finder.auth).send(body)).status).toBe(404);
    expect(
      (
        await request(h.app)
          .post('/v1/lost-reports')
          .set(w.owner.auth)
          .send({ ...body, rewardAgorot: 4_999 })
      ).status,
    ).toBe(400);
    expect(
      (
        await request(h.app)
          .post('/v1/lost-reports')
          .set(w.owner.auth)
          .send({ ...body, rewardAgorot: 1_000_001 })
      ).status,
    ).toBe(400);
    expect(
      (
        await request(h.app)
          .post('/v1/lost-reports')
          .set(w.owner.auth)
          .send({ ...body, expiresInDays: 91 })
      ).status,
    ).toBe(400);

    const unverified = await request(h.app).post('/v1/auth/register').send({
      email: 'u@example.co.il',
      password: 'correct horse battery',
      firstName: 'א',
      lastName: 'ב',
      acceptTerms: true,
      acceptPrivacyPolicy: true,
    });
    const auth = { Authorization: `Bearer ${unverified.body.tokens.accessToken}` };
    const pet = await request(h.app).post('/v1/pets').set(auth).send({ name: 'x', species: 'CAT' });
    expect(
      (
        await request(h.app)
          .post('/v1/lost-reports')
          .set(auth)
          .send({ ...body, petId: pet.body.id, rewardAgorot: 20_000 })
      ).status,
    ).toBe(403);
  });
});

describe('reward happy path: pay → claim → accept → cool-off → release', () => {
  it('moves the money exactly once, to the right finder', async () => {
    const w = await rewardWorld(h);
    const { report: r, payment } = await report(h, w, { rewardAgorot: 50_000 });
    expect(payment?.clientSecret).toBeTruthy();
    expect(r.rewardStatus).toBe('AWAITING_PAYMENT');
    const rewardId = r.rewardId!;
    expect(h.deps.payments.calls.find((c) => c.op === 'createPayment')?.input).toMatchObject({
      amountAgorot: 50_000,
      currency: 'ILS',
      idempotencyKey: `reward:${rewardId}:payment`,
    });

    // Not advertised until funds are held.
    expect((await request(h.app).get(`/v1/lost-reports/${r.id}`)).body.reward).toBeNull();
    await pay(h, rewardId);
    expect(await rewardStatus(h, rewardId)).toBe('HELD');
    expect((await request(h.app).get(`/v1/lost-reports/${r.id}`)).body.reward).toEqual({
      amountAgorot: 50_000,
      currency: 'ILS',
    });

    const claimId = await claim(h, w.finder, r.id);
    await claim(h, w.finder2, r.id);
    const claims = await request(h.app).get(`/v1/lost-reports/${r.id}/claims`).set(w.owner.auth).expect(200);
    expect(claims.body.items[0]).toMatchObject({ finder: { firstName: 'Yossi', contactPhone: '+972525551234' } });
    expect((await request(h.app).get('/v1/me/notifications').set(w.owner.auth)).body.items[0].type).toBe(
      'REWARD_CLAIM_RECEIVED',
    );

    const accepted = await request(h.app)
      .post(`/v1/lost-reports/${r.id}/claims/${claimId}/accept`)
      .set(w.owner.auth)
      .expect(200);
    expect(accepted.body).toMatchObject({ status: 'FOUND', rewardStatus: 'RELEASE_PENDING' });
    const hours = (new Date(accepted.body.releaseEligibleAt).getTime() - Date.now()) / 3600_000;
    expect(hours).toBeGreaterThan(47.9);

    expect(await runJob(h)).toMatchObject({ released: 0 }); // cool-off
    await skipCoolOff(h);
    expect(await runJob(h)).toMatchObject({ released: 0, waitingForPayee: 1 }); // finder can't receive yet

    const payout = await enablePayouts(h, w.finder);
    expect(payout.onboardingUrl).toContain('connect.fake/onboard');
    expect(await runJob(h)).toMatchObject({ released: 1 });
    expect(await rewardStatus(h, rewardId)).toBe('RELEASED');

    const transfers = h.deps.payments.calls.filter((c) => c.op === 'transfer');
    const account = await h.deps.db.payoutAccount.findUniqueOrThrow({ where: { userId: w.finder.id } });
    expect(transfers).toHaveLength(1);
    expect(transfers[0]!.input).toMatchObject({
      destinationAccountId: account.accountId,
      amountAgorot: 50_000,
      sourceChargeId: 'ch_fake_1',
      idempotencyKey: `reward:${rewardId}:transfer`,
    });
    expect(await runJob(h)).toMatchObject({ released: 0 });
    expect(h.deps.payments.calls.filter((c) => c.op === 'transfer')).toHaveLength(1);

    const ledger = await h.deps.db.rewardEvent.findMany({ where: { rewardId }, orderBy: { at: 'asc' } });
    expect(ledger.map((e) => `${e.fromStatus}>${e.toStatus}`)).toEqual([
      'AWAITING_PAYMENT>HELD',
      'HELD>RELEASE_PENDING',
      'RELEASE_PENDING>RELEASED',
    ]);
    const mine = await request(h.app).get('/v1/me/claims').set(w.finder.auth).expect(200);
    expect(mine.body.items[0]).toMatchObject({ status: 'ACCEPTED', rewardStatus: 'RELEASED' });
    expect((await request(h.app).get('/v1/me/claims').set(w.finder2.auth)).body.items[0]).toMatchObject({
      status: 'REJECTED',
      rewardStatus: null,
    });
  });
});

describe('refunds, disputes and expiry', () => {
  it('cancelling with no claims refunds at once; paying after cancelling refunds automatically', async () => {
    const w = await rewardWorld(h);
    const { report: r } = await report(h, w, { rewardAgorot: 20_000 });
    await pay(h, r.rewardId!);
    const closed = await request(h.app).post(`/v1/lost-reports/${r.id}/cancel`).set(w.owner.auth).expect(200);
    expect(closed.body).toMatchObject({ status: 'CLOSED', rewardStatus: 'REFUNDED' });
    expect(h.deps.payments.calls.filter((c) => c.op === 'refund')).toHaveLength(1);

    const pet2 = await request(h.app).post('/v1/pets').set(w.owner.auth).send({ name: 'two', species: 'CAT' });
    const { report: r2 } = await report(h, { ...w, petId: pet2.body.id }, { rewardAgorot: 20_000 });
    await request(h.app).post(`/v1/lost-reports/${r2.id}/cancel`).set(w.owner.auth).expect(200);
    expect(await rewardStatus(h, r2.rewardId!)).toBe('CANCELLED');
    expect(h.deps.payments.calls.some((c) => c.op === 'cancelPayment')).toBe(true); // tried to stop the payment
    await pay(h, r2.rewardId!); // card payment completes late
    expect(await rewardStatus(h, r2.rewardId!)).toBe('REFUNDED');
  });

  it('a claimant can dispute an owner who cancels after the pet was found; admin pays the claimant', async () => {
    const w = await rewardWorld(h);
    const { report: r } = await report(h, w, { rewardAgorot: 30_000 });
    await pay(h, r.rewardId!);
    const claimId = await claim(h, w.finder, r.id);
    await request(h.app).post(`/v1/lost-reports/${r.id}/cancel`).set(w.owner.auth).expect(200);
    expect(await rewardStatus(h, r.rewardId!)).toBe('HELD'); // refund waits out the cool-off

    await request(h.app)
      .post(`/v1/rewards/${r.rewardId}/disputes`)
      .set(w.finder.auth)
      .send({ reason: 'I returned the dog in person on Sunday' })
      .expect(201);
    expect(await rewardStatus(h, r.rewardId!)).toBe('DISPUTED');
    await skipCoolOff(h);
    expect(await runJob(h)).toMatchObject({ refunded: 0 });
    expect(h.deps.payments.calls.filter((c) => c.op === 'refund')).toHaveLength(0);

    const disputes = await request(h.app).get('/v1/admin/disputes').set(w.admin.auth).expect(200);
    expect(disputes.body.items[0]).toMatchObject({ openedBy: 'FINDER', rewardStatus: 'DISPUTED' });
    await request(h.app)
      .post(`/v1/admin/disputes/${disputes.body.items[0].id}/resolve`)
      .set(w.admin.auth)
      .send({ outcome: 'RELEASE', claimId, note: 'Owner confirmed by phone' })
      .expect(204);
    await enablePayouts(h, w.finder);
    expect(await runJob(h)).toMatchObject({ released: 1 });
    expect(await rewardStatus(h, r.rewardId!)).toBe('RELEASED');
  });

  it('the owner can dispute during the cool-off; an admin refund means no transfer ever happens', async () => {
    const w = await rewardWorld(h);
    const { report: r } = await report(h, w, { rewardAgorot: 30_000 });
    await pay(h, r.rewardId!);
    const claimId = await claim(h, w.finder, r.id);
    await request(h.app).post(`/v1/lost-reports/${r.id}/claims/${claimId}/accept`).set(w.owner.auth).expect(200);
    await request(h.app)
      .post(`/v1/rewards/${r.rewardId}/disputes`)
      .set(w.owner.auth)
      .send({ reason: 'Accepted the wrong person by mistake' })
      .expect(201);
    await request(h.app)
      .post(`/v1/rewards/${r.rewardId}/disputes`)
      .set(w.owner.auth)
      .send({ reason: 'second dispute attempt' })
      .expect(409);
    await enablePayouts(h, w.finder);
    await skipCoolOff(h);
    expect(await runJob(h)).toMatchObject({ released: 0 });

    const [dispute] = (await request(h.app).get('/v1/admin/disputes').set(w.admin.auth)).body.items;
    await request(h.app)
      .post(`/v1/admin/disputes/${dispute.id}/resolve`)
      .set(w.admin.auth)
      .send({ outcome: 'REFUND', note: 'Agreed by both' })
      .expect(204);
    expect(await rewardStatus(h, r.rewardId!)).toBe('REFUNDED');
    await runJob(h);
    expect(h.deps.payments.calls.filter((c) => c.op === 'transfer')).toHaveLength(0);
    // The DB itself refuses a reward that is both refunded and transferred.
    await expect(
      h.deps.db.reward.update({ where: { id: r.rewardId! }, data: { transferId: 'tr_x' } }),
    ).rejects.toThrow();
  });

  it('strangers cannot dispute; nothing can be disputed once settled', async () => {
    const w = await rewardWorld(h);
    const { report: r } = await report(h, w, { rewardAgorot: 30_000 });
    await pay(h, r.rewardId!);
    expect(
      (
        await request(h.app)
          .post(`/v1/rewards/${r.rewardId}/disputes`)
          .set(w.finder2.auth)
          .send({ reason: 'I am not involved at all' })
      ).status,
    ).toBe(404);
    await request(h.app).post(`/v1/lost-reports/${r.id}/cancel`).set(w.owner.auth).expect(200);
    expect(
      (
        await request(h.app)
          .post(`/v1/rewards/${r.rewardId}/disputes`)
          .set(w.owner.auth)
          .send({ reason: 'too late to dispute this' })
      ).status,
    ).toBe(409);
  });

  it('expired reports refund held rewards and cancel unfunded ones', async () => {
    const w = await rewardWorld(h);
    const { report: r } = await report(h, w, { rewardAgorot: 10_000 });
    await pay(h, r.rewardId!);
    const pet2 = await request(h.app).post('/v1/pets').set(w.owner.auth).send({ name: 'two', species: 'CAT' });
    const { report: r2 } = await report(h, { ...w, petId: pet2.body.id }, { rewardAgorot: 10_000 });
    await h.deps.db.lostPetReport.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await runJob(h)).toMatchObject({ expired: 2 });
    expect(await rewardStatus(h, r.rewardId!)).toBe('REFUNDED');
    expect(await rewardStatus(h, r2.rewardId!)).toBe('CANCELLED');
    expect((await request(h.app).get('/v1/lost-reports/near').query(TEL_AVIV)).body.items).toHaveLength(0);
  });

  it('a chargeback freezes a held reward and is logged as a provider dispute', async () => {
    const w = await rewardWorld(h);
    const { report: r } = await report(h, w, { rewardAgorot: 10_000 });
    await pay(h, r.rewardId!);
    const reward = await h.deps.db.reward.findUniqueOrThrow({ where: { id: r.rewardId! } });
    await webhook(h, {
      type: 'payment.disputed',
      paymentId: reward.paymentId,
      reason: 'chargeback: fraudulent',
    }).expect(200);
    expect(await rewardStatus(h, r.rewardId!)).toBe('DISPUTED');
    const [d] = (await request(h.app).get('/v1/admin/disputes').set(w.admin.auth)).body.items;
    expect(d).toMatchObject({ openedBy: 'PAYMENT_PROVIDER', reason: 'chargeback: fraudulent' });
  });

  it('deleting the pet closes its report and refunds', async () => {
    const w = await rewardWorld(h);
    const { report: r } = await report(h, w, { rewardAgorot: 10_000 });
    await pay(h, r.rewardId!);
    await request(h.app).delete(`/v1/pets/${w.petId}`).set(w.owner.auth).expect(204);
    expect(await rewardStatus(h, r.rewardId!)).toBe('REFUNDED');
  });
});

describe('privacy', () => {
  it('erasing the owner closes open reports and refunds held rewards; exports include reports and claims', async () => {
    const w = await rewardWorld(h);
    const { report: r } = await report(h, w, { rewardAgorot: 10_000 });
    await pay(h, r.rewardId!);
    await claim(h, w.finder, r.id);
    await eraseNow(h, w.finder); // finder's claim text is scrubbed
    expect(await h.deps.db.finderClaim.findFirst({ where: { finderId: w.finder.id } })).toMatchObject({
      message: null,
      contactPhone: null,
    });

    await request(h.app).post('/v1/me/data-export').set(w.owner.auth).expect(202);
    await processDueDataRequests(h.deps);
    const key = [...h.deps.storage.objects.keys()].find((k) => k.startsWith('exports/'))!;
    const bundle = JSON.parse(new TextDecoder().decode(h.deps.storage.objects.get(key)!.body));
    expect(bundle.lostPetReports).toEqual([
      expect.objectContaining({ id: r.id, reward: { amountAgorot: 10_000, currency: 'ILS', status: 'HELD' } }),
    ]);

    await eraseNow(h, w.owner);
    expect(await h.deps.db.lostPetReport.findUniqueOrThrow({ where: { id: r.id } })).toMatchObject({
      status: 'CLOSED',
    });
    await skipCoolOff(h); // a claim existed, so the refund waited out the window
    await runJob(h);
    expect(await rewardStatus(h, r.rewardId!)).toBe('REFUNDED');
  });
});

describe('robustness', () => {
  it('rejects forged webhooks and ignores replays', async () => {
    const w = await rewardWorld(h);
    const { report: r } = await report(h, w, { rewardAgorot: 10_000 });
    const reward = await h.deps.db.reward.findUniqueOrThrow({ where: { id: r.rewardId! } });
    const forged = await request(h.app)
      .post('/v1/webhooks/payments')
      .set('Content-Type', 'application/json')
      .set('x-fake-signature', 'deadbeef')
      .send(JSON.stringify({ id: 'evt_x', type: 'payment.succeeded', paymentId: reward.paymentId }));
    expect(forged.status).toBe(400);
    expect(await rewardStatus(h, r.rewardId!)).toBe('AWAITING_PAYMENT');

    const { body, signature } = h.deps.payments.webhook({
      type: 'payment.succeeded',
      paymentId: reward.paymentId,
      chargeId: null,
    });
    const send = () =>
      request(h.app)
        .post('/v1/webhooks/payments')
        .set('Content-Type', 'application/json')
        .set('x-fake-signature', signature)
        .send(body);
    expect((await send()).body).toEqual({ received: true, result: 'processed' });
    expect((await send()).body).toEqual({ received: true, result: 'duplicate' });
    expect(await h.deps.db.rewardEvent.count({ where: { rewardId: reward.id } })).toBe(1);
  });

  it('a failed transfer is retried by the next run and still pays once', async () => {
    const w = await rewardWorld(h);
    const { report: r } = await report(h, w, { rewardAgorot: 10_000 });
    await pay(h, r.rewardId!);
    const claimId = await claim(h, w.finder, r.id);
    await request(h.app).post(`/v1/lost-reports/${r.id}/claims/${claimId}/accept`).set(w.owner.auth).expect(200);
    await enablePayouts(h, w.finder);
    await skipCoolOff(h);
    h.deps.payments.failNextCall('transfer');
    expect(await runJob(h)).toMatchObject({ released: 0, failed: 1 });
    expect(await rewardStatus(h, r.rewardId!)).toBe('RELEASE_PENDING');
    expect(await runJob(h)).toMatchObject({ released: 1, failed: 0 });
    expect(h.deps.payments.calls.filter((c) => c.op === 'transfer')).toHaveLength(1);
  });

  it('two simultaneous accepts: one wins', async () => {
    const w = await rewardWorld(h);
    const { report: r } = await report(h, w, { rewardAgorot: 10_000 });
    await pay(h, r.rewardId!);
    const c1 = await claim(h, w.finder, r.id);
    const c2 = await claim(h, w.finder2, r.id);
    const results = await Promise.all([
      request(h.app).post(`/v1/lost-reports/${r.id}/claims/${c1}/accept`).set(w.owner.auth),
      request(h.app).post(`/v1/lost-reports/${r.id}/claims/${c2}/accept`).set(w.owner.auth),
    ]);
    expect(results.map((x) => x.status).sort()).toEqual([200, 409]);
    expect(await h.deps.db.finderClaim.count({ where: { reportId: r.id, status: 'ACCEPTED' } })).toBe(1);
  });

  it('claims: not on your own report, verified e-mail required, one per finder, withdrawable', async () => {
    const w = await rewardWorld(h);
    const { report: r } = await report(h, w);
    expect(
      (await request(h.app).post(`/v1/lost-reports/${r.id}/claims`).set(w.owner.auth).send({ message: 'mine' })).status,
    ).toBe(403);
    const fresh = await request(h.app).post('/v1/auth/register').send({
      email: 'n@example.co.il',
      password: 'correct horse battery',
      firstName: 'א',
      lastName: 'ב',
      acceptTerms: true,
      acceptPrivacyPolicy: true,
    });
    expect(
      (
        await request(h.app)
          .post(`/v1/lost-reports/${r.id}/claims`)
          .set({ Authorization: `Bearer ${fresh.body.tokens.accessToken}` })
          .send({ message: 'found' })
      ).status,
    ).toBe(403);
    const id = await claim(h, w.finder, r.id);
    expect(
      (await request(h.app).post(`/v1/lost-reports/${r.id}/claims`).set(w.finder.auth).send({ message: 'again' }))
        .status,
    ).toBe(409);
    await request(h.app).post(`/v1/lost-reports/${r.id}/claims/${id}/withdraw`).set(w.finder.auth).expect(204);
    await request(h.app).post(`/v1/lost-reports/${r.id}/claims/${id}/accept`).set(w.owner.auth).expect(409);
  });

  it('verified finders only for payout setup is not required, but status is per user', async () => {
    const someone = await verified(h);
    await request(h.app).get('/v1/me/payout-account').set(someone.auth).expect(404);
    const first = await request(h.app).post('/v1/me/payout-account').set(someone.auth).expect(200);
    const second = await request(h.app).post('/v1/me/payout-account').set(someone.auth).expect(200);
    expect(first.body.payoutsEnabled).toBe(false);
    expect(second.body.onboardingUrl).toBe(first.body.onboardingUrl); // same account, not a new one
  });
});
