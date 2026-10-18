import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { newId } from '../../src/lib/ids.js';
import { registerUser, useHarness } from '../helpers/harness.js';
import { TEL_AVIV, verified } from '../helpers/rewards.js';

const h = useHarness();

const park = (name: string, lat: number, lng: number) =>
  h.deps.db.chatGroup.create({ data: { id: newId(), kind: 'DOG_PARK', name, lat, lng, citySlug: 'tel-aviv' } });

describe('groups and dog parks', () => {
  it('finds parks by distance, and only members read and send', async () => {
    const dana = await verified(h);
    const sam = await verified(h);
    const near = await park('Yarkon dog park', 32.0985, 34.8085);
    await park('Haifa dog park', 32.794, 34.9896);

    const found = await request(h.app)
      .get(`/v1/groups?kind=DOG_PARK&lat=${TEL_AVIV.lat}&lng=${TEL_AVIV.lng}&radiusKm=10`)
      .set(dana.auth)
      .expect(200);
    expect(found.body.items).toHaveLength(1);
    expect(found.body.items[0]).toMatchObject({ id: near.id, joined: false, memberCount: 0 });
    expect(found.body.items[0].distanceKm).toBeGreaterThan(2);
    expect(found.body.items[0].distanceKm).toBeLessThan(5);

    const base = `/v1/groups/${near.id}`;
    await request(h.app).get(`${base}/messages`).set(dana.auth).expect(403);
    await request(h.app).post(`${base}/messages`).set(dana.auth).send({ body: 'hi' }).expect(403);

    await request(h.app).post(`${base}/join`).set(dana.auth).expect(200);
    await request(h.app).post(`${base}/join`).set(sam.auth).expect(200);
    const m1 = await request(h.app)
      .post(`${base}/messages`)
      .set(dana.auth)
      .send({ body: 'מישהו בפארק עכשיו?' })
      .expect(201);
    expect(m1.body).toMatchObject({ mine: true, dir: 'rtl', author: { id: dana.id } });
    await request(h.app).post(`${base}/messages`).set(dana.auth).send({ body: 'Bringing a ball' }).expect(201);

    let samGroups = (await request(h.app).get('/v1/me/groups').set(sam.auth).expect(200)).body;
    expect(samGroups).toMatchObject({ unreadTotal: 2, items: [{ id: near.id, memberCount: 2, unreadCount: 2 }] });
    await request(h.app).post(`${base}/read`).set(sam.auth).expect(204);
    samGroups = (await request(h.app).get('/v1/me/groups').set(sam.auth).expect(200)).body;
    expect(samGroups.unreadTotal).toBe(0);

    const after = await request(h.app).get(`${base}/messages?after=${m1.body.id}`).set(sam.auth).expect(200);
    expect(after.body.items.map((m: { body: string }) => m.body)).toEqual(['Bringing a ball']);

    // Only the author deletes; deleted text is not returned.
    await request(h.app).delete(`${base}/messages/${m1.body.id}`).set(sam.auth).expect(404);
    await request(h.app).delete(`${base}/messages/${m1.body.id}`).set(dana.auth).expect(204);
    const all = await request(h.app).get(`${base}/messages`).set(sam.auth).expect(200);
    expect(all.body.items[0]).toMatchObject({ deleted: true, body: '' });

    await request(h.app).post(`${base}/leave`).set(sam.auth).expect(204);
    await request(h.app).get(`${base}/messages`).set(sam.auth).expect(403);
  });

  it('lets verified users start community groups', async () => {
    const unverified = await registerUser(h);
    await request(h.app).post('/v1/groups').set(unverified.auth).send({ name: 'Golden retrievers TLV' }).expect(403);
    const dana = await verified(h);
    const g = await request(h.app)
      .post('/v1/groups')
      .set(dana.auth)
      .send({ name: 'Golden retrievers TLV' })
      .expect(201);
    expect(g.body).toMatchObject({ kind: 'COMMUNITY', joined: true, memberCount: 1, location: null });
    const search = await request(h.app).get('/v1/groups?q=golden').set(unverified.auth).expect(200);
    expect(search.body.items.map((x: { id: string }) => x.id)).toEqual([g.body.id]);
  });
});

async function product(over: Record<string, unknown> = {}) {
  return h.deps.db.product.create({
    data: {
      id: newId(),
      sku: `SKU-${Math.random().toString(36).slice(2, 8)}`,
      name: { he: 'כדור לועס', en: 'Chew ball' },
      description: { he: 'כדור גומי עמיד' },
      category: 'TOYS',
      species: ['DOG'],
      priceAgorot: 4_990,
      stock: 5,
      ...over,
    },
  });
}

const shipping = { name: 'Dana Levi', phone: '050-1234567', street: 'Dizengoff 100', city: 'Tel Aviv' };

describe('store', () => {
  it('filters by pet and category, in the reader’s language', async () => {
    await product();
    await product({ name: { he: 'מזון לחתולים', en: 'Cat food' }, category: 'FOOD', species: ['CAT'] });
    await product({ name: { he: 'שמפו', en: 'Shampoo' }, category: 'GROOMING', species: [] });
    await product({ name: { he: 'ישן', en: 'Old' }, active: false });

    const dogs = await request(h.app).get('/v1/store/products?species=DOG').set('Accept-Language', 'en').expect(200);
    expect(dogs.body.items.map((p: { name: string }) => p.name).sort()).toEqual(['Chew ball', 'Shampoo']);
    const food = await request(h.app).get('/v1/store/products?category=FOOD').expect(200);
    expect(food.body.items.map((p: { name: string }) => p.name)).toEqual(['מזון לחתולים']);
    const search = await request(h.app).get('/v1/store/products?q=SHAMP').expect(200);
    expect(search.body.items).toHaveLength(1);
  });

  it('reserves stock, prices shipping and VAT, pays in test mode and cancels', async () => {
    const dana = await registerUser(h);
    const ball = await product({ stock: 3 });
    const big = await product({ priceAgorot: 25_000, stock: 1 });

    const small = await request(h.app)
      .post('/v1/store/orders')
      .set(dana.auth)
      .send({ items: [{ productId: ball.id, quantity: 2 }], shipping })
      .expect(201);
    expect(small.body.testMode).toBe(true);
    expect(small.body.order).toMatchObject({
      status: 'PENDING_PAYMENT',
      subtotal: { amountAgorot: 9_980 },
      shippingFee: { amountAgorot: 2_990 },
      total: { amountAgorot: 12_970 },
      vatIncluded: { amountAgorot: Math.round((12_970 * 18) / 118) },
      shipping: { phone: '+972501234567' },
    });
    expect((await h.deps.db.product.findUniqueOrThrow({ where: { id: ball.id } })).stock).toBe(1);

    // Not enough left.
    const out = await request(h.app)
      .post('/v1/store/orders')
      .set(dana.auth)
      .send({ items: [{ productId: ball.id, quantity: 2 }], shipping })
      .expect(409);
    expect(out.body.code).toBe('out_of_stock');

    const paid = await request(h.app)
      .post(`/v1/store/orders/${small.body.order.id}/test-pay`)
      .set(dana.auth)
      .expect(200);
    expect(paid.body.status).toBe('PAID');
    await request(h.app).post(`/v1/store/orders/${small.body.order.id}/cancel`).set(dana.auth).expect(409);

    const free = await request(h.app)
      .post('/v1/store/orders')
      .set(dana.auth)
      .send({ items: [{ productId: big.id, quantity: 1 }], shipping })
      .expect(201);
    expect(free.body.order.shippingFee.amountAgorot).toBe(0);
    await request(h.app).post(`/v1/store/orders/${free.body.order.id}/cancel`).set(dana.auth).expect(200);
    expect((await h.deps.db.product.findUniqueOrThrow({ where: { id: big.id } })).stock).toBe(1);

    // Orders are private.
    const sam = await registerUser(h);
    await request(h.app).get(`/v1/store/orders/${free.body.order.id}`).set(sam.auth).expect(404);
    const mine = await request(h.app).get('/v1/me/orders').set(dana.auth).expect(200);
    expect(mine.body.items.map((o: { status: string }) => o.status)).toEqual(['CANCELLED', 'PAID']);
  });
});

describe('trainers', () => {
  it('lists trainers nearest first, filtered by specialty', async () => {
    const t = (name: string, lat: number, lng: number, specialties: string[]) =>
      h.deps.db.trainer.create({
        data: { id: newId(), name, citySlug: 'x', lat, lng, phone: '+972501111111', specialties },
      });
    await t('Far', 32.794, 34.9896, ['PUPPY']);
    await t('Near', 32.085, 34.782, ['PUPPY', 'AGILITY']);
    await t('Mid', 32.1, 34.85, ['BEHAVIOR']);
    const res = await request(h.app).get(`/v1/trainers/near?lat=${TEL_AVIV.lat}&lng=${TEL_AVIV.lng}`).expect(200);
    expect(res.body.items.map((x: { name: string }) => x.name)).toEqual(['Near', 'Mid']);
    const puppy = await request(h.app)
      .get(`/v1/trainers/near?lat=${TEL_AVIV.lat}&lng=${TEL_AVIV.lng}&radiusKm=200&specialty=PUPPY`)
      .expect(200);
    expect(puppy.body.items.map((x: { name: string }) => x.name)).toEqual(['Near', 'Far']);
  });
});

describe('care log', () => {
  it('records weights and rolls recurring reminders forward', async () => {
    const dana = await registerUser(h);
    const sam = await registerUser(h);
    const pet = (await request(h.app).post('/v1/pets').set(dana.auth).send({ name: 'Rex', species: 'DOG' }).expect(201))
      .body;
    const base = `/v1/pets/${pet.id}`;

    await request(h.app)
      .post(`${base}/weights`)
      .set(dana.auth)
      .send({ kg: 31.2, measuredAt: '2026-09-01' })
      .expect(201);
    await request(h.app).post(`${base}/weights`).set(dana.auth).send({ kg: 30.4 }).expect(201);
    await request(h.app).post(`${base}/weights`).set(dana.auth).send({ kg: 30, measuredAt: '2099-01-01' }).expect(400);
    const weights = await request(h.app).get(`${base}/weights`).set(dana.auth).expect(200);
    expect(weights.body.items.map((w: { kg: number }) => w.kg)).toEqual([31.2, 30.4]);
    await request(h.app).get(`${base}/weights`).set(sam.auth).expect(404);

    const flea = await request(h.app)
      .post(`${base}/care`)
      .set(dana.auth)
      .send({ kind: 'FLEA_TICK', title: 'Bravecto', everyDays: 90, nextDueAt: '2026-01-01' })
      .expect(201);
    expect(flea.body.overdue).toBe(true);
    const done = await request(h.app).post(`${base}/care/${flea.body.id}/done`).set(dana.auth).expect(200);
    expect(done.body.overdue).toBe(false);
    expect(done.body.lastDoneAt).toBe(new Date().toISOString().slice(0, 10));
    expect(new Date(done.body.nextDueAt).getTime() - new Date(done.body.lastDoneAt).getTime()).toBe(90 * 86_400_000);

    const once = await request(h.app)
      .post(`${base}/care`)
      .set(dana.auth)
      .send({ kind: 'MEDICATION', title: 'Last antibiotic', nextDueAt: '2026-12-01' })
      .expect(201);
    expect((await request(h.app).post(`${base}/care/${once.body.id}/done`).set(dana.auth).expect(200)).body).toBeNull();
    const list = await request(h.app).get(`${base}/care`).set(dana.auth).expect(200);
    expect(list.body.items.map((c: { title: string }) => c.title)).toEqual(['Bravecto']);
  });
});
