import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { isOpenAt, type Schedule } from '../../src/modules/clinics/hours.js';
import { createClinicsRepository } from '../../src/modules/clinics/repository.js';
import { createClinic, haversineMeters, JAFFA_GATE, north, seedAll, seedServices } from '../helpers/clinics.js';
import { registerAdmin, useHarness } from '../helpers/harness.js';
import { israelLocalTime } from '../../src/lib/time.js';

const h = useHarness();

describe('GET /v1/clinics/near', () => {
  it('returns clinics within the radius, nearest first, with accurate distances', async () => {
    const admin = await registerAdmin(h);
    const far = await createClinic(h, admin, { location: north(JAFFA_GATE, 4000) });
    const near = await createClinic(h, admin, { location: north(JAFFA_GATE, 500) });
    const mid = await createClinic(h, admin, { location: north(JAFFA_GATE, 2000) });
    await createClinic(h, admin, { location: north(JAFFA_GATE, 12_000) }); // outside 10 km

    const res = await request(h.app)
      .get('/v1/clinics/near')
      .query({ ...JAFFA_GATE, radiusKm: 10 })
      .expect(200);
    expect(res.body.items.map((c: { id: string }) => c.id)).toEqual([near.id, mid.id, far.id]);
    for (const [i, expected] of [500, 2000, 4000].entries()) {
      // PostGIS uses the WGS84 spheroid; within 1% of the spherical estimate.
      expect(res.body.items[i].distanceMeters).toBeGreaterThan(expected * 0.99);
      expect(res.body.items[i].distanceMeters).toBeLessThan(expected * 1.01);
    }
    expect(res.body.nextCursor).toBeNull();
  });

  it('agrees with a haversine cross-check across a city', async () => {
    const admin = await registerAdmin(h);
    const telAviv = { lat: 32.09, lng: 34.779 };
    await createClinic(h, admin, { location: telAviv, citySlug: 'tel-aviv-yafo' });
    const res = await request(h.app)
      .get('/v1/clinics/near')
      .query({ lat: 32.0853, lng: 34.7818, radiusKm: 5 })
      .expect(200);
    const expected = haversineMeters({ lat: 32.0853, lng: 34.7818 }, telAviv);
    expect(Math.abs(res.body.items[0].distanceMeters - expected)).toBeLessThan(expected * 0.01 + 1);
  });

  it('paginates with an opaque cursor without gaps or duplicates', async () => {
    const admin = await registerAdmin(h);
    const ids = [];
    for (let i = 1; i <= 5; i++) ids.push((await createClinic(h, admin, { location: north(JAFFA_GATE, i * 300) })).id);
    // Two clinics at exactly the same spot: the id tie-breaker keeps paging stable.
    ids.push((await createClinic(h, admin, { location: north(JAFFA_GATE, 1500) })).id);

    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const res = await request(h.app)
        .get('/v1/clinics/near')
        .query({ ...JAFFA_GATE, limit: 2, ...(cursor ? { cursor } : {}) })
        .expect(200);
      seen.push(...res.body.items.map((c: { id: string }) => c.id));
      cursor = res.body.nextCursor ?? undefined;
    } while (cursor);
    expect(seen).toHaveLength(6);
    expect(new Set(seen)).toEqual(new Set(ids));
  });

  it('filters by service and by open now, and hides inactive clinics', async () => {
    await seedServices(h);
    const admin = await registerAdmin(h);
    const er = await createClinic(h, admin, { is24h: true, services: [{ code: 'EMERGENCY', priceFromAgorot: null }] });
    const allDay = await createClinic(h, admin, {
      hours: [0, 1, 2, 3, 4, 5, 6].map((d) => ({ dayOfWeek: d, opensAt: '00:00', closesAt: '24:00' })),
    });
    const noHours = await createClinic(h, admin);
    const inactive = await createClinic(h, admin, { is24h: true });
    await request(h.app).patch(`/v1/clinics/${inactive.id}`).set(admin.auth).send({ status: 'INACTIVE' }).expect(200);

    const ids = async (query: Record<string, unknown>) =>
      (
        await request(h.app)
          .get('/v1/clinics/near')
          .query({ ...JAFFA_GATE, ...query })
          .expect(200)
      ).body.items
        .map((c: { id: string }) => c.id)
        .sort();

    expect(await ids({})).toEqual([er.id, allDay.id, noHours.id].sort());
    expect(await ids({ service: 'EMERGENCY' })).toEqual([er.id]);
    expect(await ids({ openNow: 'true' })).toEqual([er.id, allDay.id].sort());
    expect(await ids({ openNow: 'false' })).toEqual([er.id, allDay.id, noHours.id].sort());
  });

  it('applies today’s special hours in the open-now filter', async () => {
    const admin = await registerAdmin(h);
    const today = israelLocalTime(new Date()).date;
    const closedToday = await createClinic(h, admin, { is24h: true });
    const openOnlyToday = await createClinic(h, admin);
    await request(h.app)
      .put(`/v1/clinics/${closedToday.id}/special-hours`)
      .set(admin.auth)
      .send({ days: [{ date: today, closed: true, note: { he: 'סגור לרגל החג' } }] })
      .expect(200);
    await request(h.app)
      .put(`/v1/clinics/${openOnlyToday.id}/special-hours`)
      .set(admin.auth)
      .send({ days: [{ date: today, closed: false, opensAt: '00:00', closesAt: '24:00' }] })
      .expect(200);

    const res = await request(h.app)
      .get('/v1/clinics/near')
      .query({ ...JAFFA_GATE, openNow: 'true' })
      .expect(200);
    expect(res.body.items.map((c: { id: string }) => c.id)).toEqual([openOnlyToday.id]);
    const detail = await request(h.app).get(`/v1/clinics/${closedToday.id}`).expect(200);
    expect(detail.body.openNow).toBe(false);
    expect(detail.body.specialHours[0]).toMatchObject({ date: today, closed: true, note: { he: 'סגור לרגל החג' } });
  });

  it('validates the query', async () => {
    expect((await request(h.app).get('/v1/clinics/near').query({ lat: 31.7, lng: 35.2, radiusKm: 51 })).status).toBe(
      400,
    );
    expect((await request(h.app).get('/v1/clinics/near').query({ lat: 91, lng: 35.2 })).status).toBe(400);
    expect((await request(h.app).get('/v1/clinics/near').query({ lng: 35.2 })).status).toBe(400);
    expect(
      (
        await request(h.app)
          .get('/v1/clinics/near')
          .query({ ...JAFFA_GATE, cursor: 'garbage' })
      ).status,
    ).toBe(400);
  });
});

describe('SQL open-now filter matches hours.isOpenAt', () => {
  it('on the same schedules and times', async () => {
    const admin = await registerAdmin(h);
    const split = [0, 1, 2, 3, 4].flatMap((d) => [
      { dayOfWeek: d, opensAt: '09:00', closesAt: '13:00' },
      { dayOfWeek: d, opensAt: '16:00', closesAt: '20:00' },
    ]);
    const futureDate = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10);
    const futureDow = new Date(`${futureDate}T12:00:00Z`).getUTCDay();

    const schedules: {
      body: Record<string, unknown>;
      special: Schedule['special'];
      schedule: Omit<Schedule, 'special'>;
    }[] = [
      { body: { hours: split }, special: [], schedule: { is24h: false, weekly: split } },
      { body: { is24h: true }, special: [], schedule: { is24h: true, weekly: [] } },
      {
        body: { is24h: true },
        special: [{ date: futureDate, closed: true, opensAt: null, closesAt: null }],
        schedule: { is24h: true, weekly: [] },
      },
      {
        body: { hours: split },
        special: [{ date: futureDate, closed: false, opensAt: '08:00', closesAt: '10:00' }],
        schedule: { is24h: false, weekly: split },
      },
    ];
    const created: { id: string; schedule: Schedule }[] = [];
    for (const s of schedules) {
      const clinic = await createClinic(h, admin, s.body);
      if (s.special.length) {
        await request(h.app)
          .put(`/v1/clinics/${clinic.id}/special-hours`)
          .set(admin.auth)
          .send({
            days: s.special.map((d) =>
              d.closed
                ? { date: d.date, closed: true }
                : { date: d.date, closed: false, opensAt: d.opensAt, closesAt: d.closesAt },
            ),
          })
          .expect(200);
      }
      created.push({ id: clinic.id, schedule: { ...s.schedule, special: s.special } });
    }

    const repo = createClinicsRepository(h.deps.db);
    const times = ['00:00', '08:59', '09:00', '09:30', '12:59', '13:00', '14:00', '16:00', '19:59', '20:00', '23:59'];
    const days = [
      { date: futureDate, dayOfWeek: futureDow },
      { date: '2030-01-05', dayOfWeek: 6 }, // a Saturday with no special hours
      { date: '2030-01-06', dayOfWeek: 0 },
    ];
    for (const day of days) {
      for (const time of times) {
        const at = { ...day, time };
        const sqlOpen = new Set(
          (await repo.near({ origin: JAFFA_GATE, radiusMeters: 1000, openAt: at, limit: 100 })).map((r) => r.id),
        );
        for (const c of created) {
          expect({ at, clinic: c.id, open: sqlOpen.has(c.id) }).toEqual({
            at,
            clinic: c.id,
            open: isOpenAt(c.schedule, at),
          });
        }
      }
    }
  });
});

describe('GET /v1/clinics (directory search)', () => {
  it('filters by city and matches text in Hebrew, English and Arabic', async () => {
    await seedAll(h);
    const search = async (query: Record<string, string>) =>
      (await request(h.app).get('/v1/clinics').query(query).expect(200)).body.items.map(
        (c: { name: { en: string } }) => c.name.en,
      );

    expect(await search({ city: 'haifa' })).toHaveLength(5);
    expect(await search({ q: 'רחביה' })).toEqual(['Alon Veterinary Clinic – Rehavia']);
    expect(await search({ q: 'florentin' })).toEqual(['Shaked Clinic – Florentin']);
    expect(await search({ q: 'وادي النسناس' })).toEqual(['Al-Karmel Clinic – Wadi Nisnas']);
    expect(await search({ q: 'Dizengoff' })).toEqual(['Dekel 24/7 Animal Medical Center']); // address
    expect(await search({ city: 'jerusalem', service: 'EMERGENCY' })).toEqual(['Rimon Veterinary Hospital']);
    expect(await search({ q: '%%' })).toEqual([]); // LIKE wildcards are escaped
  });

  it('pages through the full directory sorted by Hebrew name', async () => {
    await seedAll(h);
    const names: string[] = [];
    let cursor: string | undefined;
    do {
      const res = await request(h.app)
        .get('/v1/clinics')
        .query({ limit: 5, ...(cursor ? { cursor } : {}) })
        .expect(200);
      names.push(...res.body.items.map((c: { name: { he: string } }) => c.name.he));
      cursor = res.body.nextCursor ?? undefined;
    } while (cursor);
    expect(names).toHaveLength(16);
    expect(new Set(names).size).toBe(16);
  });

  it('returns display text in the request language with direction', async () => {
    await seedAll(h);
    const ar = await request(h.app).get('/v1/clinics').query({ q: 'רחביה' }).set('Accept-Language', 'ar').expect(200);
    expect(ar.body.items[0].display.name).toEqual({ value: 'عيادة ألون البيطرية – رحافيا', locale: 'ar', dir: 'rtl' });
    const en = await request(h.app).get('/v1/clinics').query({ q: 'רחביה' }).set('Accept-Language', 'en').expect(200);
    expect(en.body.items[0].display.city).toEqual({ value: 'Jerusalem', locale: 'en', dir: 'ltr' });
  });
});

describe('seed directory', () => {
  it('is valid, idempotent and spans three cities', async () => {
    expect(await seedAll(h)).toEqual({ services: 12, clinicsCreated: 16 });
    expect(await seedAll(h)).toEqual({ services: 12, clinicsCreated: 0 });
    const res = await request(h.app)
      .get('/v1/clinics/near')
      .query({ ...JAFFA_GATE, radiusKm: 5 })
      .expect(200);
    expect(res.body.items[0].name.en).toBe('Alon Veterinary Clinic – Rehavia');
    expect(res.body.items.every((c: { city: { slug: string } }) => c.city.slug === 'jerusalem')).toBe(true);
  });
});

describe('GET /v1/services', () => {
  it('lists the catalog', async () => {
    await seedServices(h);
    const res = await request(h.app).get('/v1/services').expect(200);
    expect(res.body.items).toHaveLength(12);
    expect(res.body.items.find((s: { code: string }) => s.code === 'VACCINATION')).toMatchObject({
      category: 'PREVENTIVE',
      name: { he: 'חיסונים', en: 'Vaccinations', ar: 'تطعيمات' },
    });
  });
});
