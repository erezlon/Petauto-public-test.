import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { processDueDataRequests } from '../../src/modules/privacy/processor.js';
import { eraseNow } from '../helpers/erasure.js';
import { registerUser, useHarness, type TestUser } from '../helpers/harness.js';
import { verified } from '../helpers/rewards.js';

const h = useHarness();

const open = (u: TestUser, body: object) => request(h.app).post('/v1/conversations').set(u.auth).send(body);
const send = (u: TestUser, id: string, body: string) =>
  request(h.app).post(`/v1/conversations/${id}/messages`).set(u.auth).send({ body });
const list = async (u: TestUser) => (await request(h.app).get('/v1/conversations').set(u.auth).expect(200)).body;

describe('owner chat', () => {
  it('opens one conversation per pair, tracks unread, and pages messages', async () => {
    const dana = await verified(h, { firstName: 'דנה', lastName: 'לוי' });
    const sam = await verified(h, { firstName: 'Sam', lastName: 'Green' });

    const c = await open(dana, { userId: sam.id }).expect(200);
    expect(c.body).toMatchObject({
      other: { id: sam.id, displayName: 'Sam G.', active: true },
      lastMessage: null,
      unreadCount: 0,
      canSend: true,
    });
    // Empty conversations don't show up in either list yet.
    expect((await list(sam)).items).toEqual([]);
    // Same pair, either direction: the same conversation.
    expect((await open(sam, { userId: dana.id }).expect(200)).body.id).toBe(c.body.id);

    const m1 = await send(dana, c.body.id, 'היי, ראיתי את הפוסט שלך 🐶').expect(201);
    expect(m1.body).toMatchObject({ dir: 'rtl', mine: true, deleted: false });
    await send(dana, c.body.id, 'Is Rex OK?').expect(201);

    let samView = await list(sam);
    expect(samView.unreadTotal).toBe(2);
    expect(samView.items[0]).toMatchObject({
      id: c.body.id,
      other: { displayName: 'דנה ל.' },
      unreadCount: 2,
      lastMessage: { body: 'Is Rex OK?', mine: false, dir: 'ltr' },
    });
    expect((await list(dana)).unreadTotal).toBe(0); // own messages are never unread

    await request(h.app).post(`/v1/conversations/${c.body.id}/read`).set(sam.auth).expect(204);
    samView = await list(sam);
    expect(samView.unreadTotal).toBe(0);
    const reply = await send(sam, c.body.id, 'Yes, thanks!').expect(201);

    const all = await request(h.app).get(`/v1/conversations/${c.body.id}/messages`).set(dana.auth).expect(200);
    expect(all.body.items.map((m: { body: string }) => m.body)).toEqual([
      'היי, ראיתי את הפוסט שלך 🐶',
      'Is Rex OK?',
      'Yes, thanks!',
    ]);
    expect(all.body.items.map((m: { mine: boolean }) => m.mine)).toEqual([true, true, false]);

    // Polling: only what's new after a message id. History: what's before one.
    const newer = await request(h.app)
      .get(`/v1/conversations/${c.body.id}/messages?after=${m1.body.id}`)
      .set(dana.auth)
      .expect(200);
    expect(newer.body.items.map((m: { body: string }) => m.body)).toEqual(['Is Rex OK?', 'Yes, thanks!']);
    const older = await request(h.app)
      .get(`/v1/conversations/${c.body.id}/messages?before=${reply.body.id}&limit=1`)
      .set(dana.auth)
      .expect(200);
    expect(older.body).toMatchObject({ items: [{ body: 'Is Rex OK?' }], hasMore: true });
  });

  it('keeps conversations private and requires a verified e-mail', async () => {
    const dana = await verified(h);
    const sam = await verified(h);
    const eve = await verified(h);
    const unverified = await registerUser(h);

    expect((await open(dana, { userId: dana.id })).status).toBe(400);
    expect((await open(dana, {})).status).toBe(400);
    expect((await open(dana, { userId: sam.id, lostReportId: sam.id })).status).toBe(400);
    expect((await open(unverified, { userId: sam.id })).status).toBe(403);
    expect((await open(dana, { userId: '01900000-0000-7000-8000-000000000000' })).status).toBe(404);

    const c = await open(dana, { userId: sam.id }).expect(200);
    await send(dana, c.body.id, 'hello').expect(201);
    // A third person can neither read nor write it, and can't tell it exists.
    expect((await request(h.app).get(`/v1/conversations/${c.body.id}`).set(eve.auth)).status).toBe(404);
    expect((await request(h.app).get(`/v1/conversations/${c.body.id}/messages`).set(eve.auth)).status).toBe(404);
    expect((await send(eve, c.body.id, 'hi')).status).toBe(404);
  });

  it('lets a finder message the owner of an open lost-pet report', async () => {
    const owner = await verified(h, { firstName: 'Noa', lastName: 'Levi' });
    const finder = await verified(h);
    const pet = await request(h.app).post('/v1/pets').set(owner.auth).send({ name: 'Bamba', species: 'DOG' });
    const report = await request(h.app)
      .post('/v1/lost-reports')
      .set(owner.auth)
      .send({
        petId: pet.body.id,
        lastSeenAt: new Date(Date.now() - 3_600_000).toISOString(),
        location: { lat: 32.0853, lng: 34.7818 },
      })
      .expect(201);
    const reportId = report.body.report.id;

    expect((await open(owner, { lostReportId: reportId })).status).toBe(400); // own report
    const c = await open(finder, { lostReportId: reportId }).expect(200);
    expect(c.body).toMatchObject({
      other: { id: owner.id, displayName: 'Noa L.' },
      lostReport: { id: reportId, petName: 'Bamba' },
    });
    await send(finder, c.body.id, 'I think I saw Bamba near the park').expect(201);
    expect((await list(owner)).items[0]).toMatchObject({ lostReport: { petName: 'Bamba' }, unreadCount: 1 });

    await request(h.app).post(`/v1/lost-reports/${reportId}/cancel`).set(owner.auth).expect(200);
    expect((await open(await verified(h), { lostReportId: reportId })).status).toBe(409);
  });

  it('blocking stops messages both ways until lifted', async () => {
    const dana = await verified(h);
    const sam = await verified(h);
    const c = await open(dana, { userId: sam.id }).expect(200);
    await send(sam, c.body.id, 'buy my stuff').expect(201);

    const blocked = await request(h.app).post(`/v1/conversations/${c.body.id}/block`).set(dana.auth).expect(200);
    expect(blocked.body).toMatchObject({ blockedByMe: true, canSend: false });
    expect((await send(sam, c.body.id, 'hello?')).status).toBe(403);
    expect((await send(dana, c.body.id, 'bye')).status).toBe(403);
    expect((await request(h.app).get(`/v1/conversations/${c.body.id}`).set(sam.auth)).body).toMatchObject({
      blockedByMe: false,
      canSend: false,
    });
    // Only the blocker can lift it.
    await request(h.app).post(`/v1/conversations/${c.body.id}/unblock`).set(sam.auth).expect(200);
    expect((await send(sam, c.body.id, 'still?')).status).toBe(403);
    await request(h.app).post(`/v1/conversations/${c.body.id}/unblock`).set(dana.auth).expect(200);
    await send(sam, c.body.id, 'sorry').expect(201);
  });

  it('exports sent messages and scrubs them on account erasure', async () => {
    const dana = await verified(h);
    const sam = await verified(h);
    const c = await open(dana, { userId: sam.id }).expect(200);
    await send(dana, c.body.id, 'my secret plans').expect(201);
    await send(sam, c.body.id, 'reply').expect(201);

    await request(h.app).post('/v1/me/data-export').set(dana.auth).expect(202);
    await processDueDataRequests(h.deps);
    const [bundleKey] = [...h.deps.storage.objects.keys()];
    const bundle = JSON.parse(new TextDecoder().decode(h.deps.storage.objects.get(bundleKey!)!.body));
    expect(bundle.messagesSent).toMatchObject([{ conversationId: c.body.id, body: 'my secret plans' }]);

    expect(await eraseNow(h, dana)).toEqual({ completed: 1, failed: 0 });
    const msgs = await request(h.app).get(`/v1/conversations/${c.body.id}/messages`).set(sam.auth).expect(200);
    expect(msgs.body.items).toMatchObject([
      { body: '', deleted: true },
      { body: 'reply', deleted: false },
    ]);
    const conv = await request(h.app).get(`/v1/conversations/${c.body.id}`).set(sam.auth).expect(200);
    expect(conv.body).toMatchObject({ other: { active: false }, canSend: false });
    expect(JSON.stringify(await h.deps.db.message.findMany())).not.toContain('my secret plans');
  });
});
