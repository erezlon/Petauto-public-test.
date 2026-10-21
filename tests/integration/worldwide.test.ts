import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { localTimeIn } from '../../src/lib/time.js';
import { registerAdmin, registerUser, useHarness } from '../helpers/harness.js';

const h = useHarness();

describe('places', () => {
  it('finds cities in any script, biggest first, and names a point', async () => {
    const london = await request(h.app).get('/v1/places/search?q=London').expect(200);
    expect(london.body.items[0]).toMatchObject({ name: 'London', countryCode: 'GB', timeZone: 'Europe/London' });
    expect(london.body.attribution).toContain('GeoNames');

    const tokyo = await request(h.app)
      .get(`/v1/places/search?q=${encodeURIComponent('東京')}`)
      .expect(200);
    expect(tokyo.body.items[0]).toMatchObject({ countryCode: 'JP', timeZone: 'Asia/Tokyo' });

    const haifa = await request(h.app)
      .get(`/v1/places/search?q=${encodeURIComponent('חיפה')}`)
      .expect(200);
    expect(haifa.body.items[0]).toMatchObject({ countryCode: 'IL' });

    const paris = await request(h.app).get('/v1/places/search?q=paris&country=US').expect(200);
    expect(paris.body.items.every((p: { countryCode: string }) => p.countryCode === 'US')).toBe(true);

    const near = await request(h.app).get('/v1/places/nearest?lat=48.857&lng=2.351').expect(200);
    expect(near.body.place).toMatchObject({ name: 'Paris', countryCode: 'FR' });
    const sea = await request(h.app).get('/v1/places/nearest?lat=0&lng=-140').expect(200);
    expect(sea.body.place).toBeNull();
  });
});

describe('exchange rates', () => {
  it('serves cached ECB rates and null for currencies without one', async () => {
    let calls = 0;
    h.deps.fetch = (async () => {
      calls++;
      return new Response(JSON.stringify({ date: '2026-10-20', rates: { EUR: 0.25, USD: 0.3 } }), { status: 200 });
    }) as typeof fetch;
    // A fresh app so the route picks up the stub.
    const { createApp } = await import('../../src/app.js');
    const app = createApp(h.deps).app;
    const eur = await request(app).get('/v1/fx?to=EUR').expect(200);
    expect(eur.body).toMatchObject({ base: 'ILS', to: 'EUR', rate: 0.25, date: '2026-10-20' });
    expect((await request(app).get('/v1/fx?to=ILS').expect(200)).body.rate).toBe(1);
    expect((await request(app).get('/v1/fx?to=XOF').expect(200)).body.rate).toBeNull();
    expect(calls).toBe(1);
    await request(app).get('/v1/fx?to=NOPE').expect(400);
    h.deps.fetch = undefined;
  });
});

describe('people and clinics outside Israel', () => {
  it('accepts international phones and keeps a country and currency per user', async () => {
    const u = await registerUser(h, { phone: '+44 20 7946 0958' });
    const me = await request(h.app).get('/v1/me').set(u.auth).expect(200);
    expect(me.body).toMatchObject({ phone: '+442079460958', country: 'IL', currency: 'ILS' });
    const upd = await request(h.app).patch('/v1/me').set(u.auth).send({ country: 'GB', currency: 'GBP' }).expect(200);
    expect(upd.body).toMatchObject({ country: 'GB', currency: 'GBP' });
    await request(h.app).patch('/v1/me').set(u.auth).send({ currency: 'XXQ' }).expect(400);
  });

  it('lists a London clinic, open by London time', async () => {
    const admin = await registerAdmin(h);
    const now = localTimeIn(new Date(), 'Europe/London');
    const [hh, mm] = now.time.split(':').map(Number);
    const minus = (m: number) => {
      const t = Math.max(0, hh! * 60 + mm! - m);
      return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
    };
    const plus = (m: number) => {
      const t = Math.min(24 * 60, hh! * 60 + mm! + m);
      return t === 24 * 60
        ? '24:00'
        : `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
    };
    const created = await request(h.app)
      .post('/v1/clinics')
      .set(admin.auth)
      .send({
        name: { he: 'Camden Vets', en: 'Camden Vets' },
        address: { he: '1 Camden High St' },
        citySlug: 'london',
        cityName: { he: 'London', en: 'London' },
        phone: '+44 20 7946 0958',
        location: { lat: 51.539, lng: -0.142 },
        countryCode: 'GB',
        timeZone: 'Europe/London',
        hours: [{ dayOfWeek: now.dayOfWeek, opensAt: minus(30), closesAt: plus(30) }],
      })
      .expect(201);
    expect(created.body).toMatchObject({ countryCode: 'GB', timeZone: 'Europe/London', openNow: true });

    const open = await request(h.app).get('/v1/clinics/near?lat=51.53&lng=-0.13&radiusKm=10&openNow=true').expect(200);
    expect(open.body.items.map((c: { id: string }) => c.id)).toEqual([created.body.id]);

    // An Israeli clinic still has to be in Israel (catches swapped coordinates).
    const swapped = await request(h.app)
      .patch(`/v1/clinics/${created.body.id}`)
      .set(admin.auth)
      .send({ countryCode: 'IL' })
      .expect(400);
    expect(JSON.stringify(swapped.body.errors)).toContain('Israel');
    await request(h.app)
      .patch(`/v1/clinics/${created.body.id}`)
      .set(admin.auth)
      .send({ timeZone: 'Mars/Base' })
      .expect(400);
  });
});
