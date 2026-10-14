import request from 'supertest';
import { processDueRewards } from '../../src/modules/rewards/money.js';
import { registerAdmin, registerUser, type Harness, type TestUser } from './harness.js';

export const TEL_AVIV = { lat: 32.0809, lng: 34.7806 };

export async function verified(h: Harness, overrides: Record<string, unknown> = {}): Promise<TestUser> {
  const user = await registerUser(h, overrides);
  await h.deps.db.user.update({ where: { id: user.id }, data: { emailVerified: new Date() } });
  return user;
}

export interface RewardWorld {
  owner: TestUser;
  finder: TestUser;
  finder2: TestUser;
  admin: TestUser;
  petId: string;
}

export async function rewardWorld(h: Harness): Promise<RewardWorld> {
  const owner = await verified(h);
  const finder = await verified(h, { firstName: 'Yossi' });
  const finder2 = await verified(h, { firstName: 'Lina' });
  const admin = await registerAdmin(h);
  const pet = await request(h.app).post('/v1/pets').set(owner.auth).send({ name: 'בל', species: 'DOG' });
  return { owner, finder, finder2, admin, petId: pet.body.id };
}

export async function report(h: Harness, w: RewardWorld, body: Record<string, unknown> = {}) {
  const res = await request(h.app)
    .post('/v1/lost-reports')
    .set(w.owner.auth)
    .send({
      petId: w.petId,
      lastSeenAt: new Date(Date.now() - 3600_000).toISOString(),
      location: TEL_AVIV,
      description: 'כלבה לבנה, קולר אדום',
      ...body,
    });
  if (res.status !== 201) throw new Error(`report failed ${res.status} ${JSON.stringify(res.body)}`);
  return res.body as {
    report: { id: string; rewardId: string | null } & Record<string, unknown>;
    payment: { clientSecret: string } | null;
  };
}

/** Sends a provider-signed webhook through the real endpoint. */
export function webhook(h: Harness, event: Record<string, unknown> & { type: string }) {
  const { body, signature } = h.deps.payments.webhook(event);
  return request(h.app)
    .post('/v1/webhooks/payments')
    .set('Content-Type', 'application/json')
    .set('x-fake-signature', signature)
    .send(body);
}

export async function pay(h: Harness, rewardId: string) {
  const reward = await h.deps.db.reward.findUniqueOrThrow({ where: { id: rewardId } });
  await webhook(h, { type: 'payment.succeeded', paymentId: reward.paymentId, chargeId: 'ch_fake_1' }).expect(200);
}

export async function claim(h: Harness, finder: TestUser, reportId: string) {
  const res = await request(h.app)
    .post(`/v1/lost-reports/${reportId}/claims`)
    .set(finder.auth)
    .send({ message: 'Found her near Dizengoff Square', contactPhone: '052-555-1234' });
  if (res.status !== 201) throw new Error(`claim failed ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.id as string;
}

export async function enablePayouts(h: Harness, user: TestUser) {
  const res = await request(h.app).post('/v1/me/payout-account').set(user.auth).expect(200);
  const account = await h.deps.db.payoutAccount.findUniqueOrThrow({ where: { userId: user.id } });
  await webhook(h, {
    type: 'payout_account.updated',
    accountId: account.accountId,
    payoutsEnabled: true,
    detailsSubmitted: true,
  }).expect(200);
  return res.body;
}

export const rewardStatus = async (h: Harness, rewardId: string) =>
  (await h.deps.db.reward.findUniqueOrThrow({ where: { id: rewardId } })).status;

export const runJob = (h: Harness) => processDueRewards(h.deps);

/** Moves every pending cool-off into the past. */
export const skipCoolOff = (h: Harness) =>
  Promise.all([
    h.deps.db.reward.updateMany({
      where: { releaseEligibleAt: { not: null } },
      data: { releaseEligibleAt: new Date(Date.now() - 1000) },
    }),
    h.deps.db.reward.updateMany({
      where: { refundEligibleAt: { not: null } },
      data: { refundEligibleAt: new Date(Date.now() - 1000) },
    }),
  ]);
