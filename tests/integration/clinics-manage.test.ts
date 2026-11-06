import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { israelLocalTime } from '../../src/lib/time.js';
import { processDueDataRequests } from '../../src/modules/privacy/processor.js';
import { createClinic, JAFFA_GATE, north, seedServices } from '../helpers/clinics.js';
import { registerAdmin, registerUser, useHarness, type Harness, type TestUser } from '../helpers/harness.js';

const h = useHarness();

async function makeVerifiedVet(harness: Harness): Promise<TestUser> {
  const vet = await registerUser(harness);
  await harness.deps.db.vetProfile.create({
    data: { userId: vet.id, licenseNumber: `IL-${vet.id.slice(-6)}`, status: 'VERIFIED' },
  });
  return vet;
}

/** A clinic plus a clinic admin who manages it. */
async function clinicWithAdmin() {
  const platformAdmin = await registerAdmin(h);
  const clinic = await createClinic(h, platformAdmin);
  const clinicAdmin = await registerUser(h);
  await request(h.app)
    .post(`/v1/clinics/${clinic.id}/staff`)
    .set(platformAdmin.auth)
    .send({ email: clinicAdmin.email, role: 'CLINIC_ADMIN' })
    .expect(201);
  return { platformAdmin, clinic, clinicAdmin };
}

describe('POST /v1/clinics', () => {
  it('creates a clinic with hours and services (platform admin only)', async () => {
    await seedServices(h);
    const admin = await registerAdmin(h);
    const res = await request(h.app)
      .post('/v1/clinics')
      .set(admin.auth)
      .send({
        name: { he: 'מרפאת בדיקה', en: 'Test Clinic', ar: 'عيادة اختبار' },
        address: { he: 'יפו 1, ירושלים' },
        citySlug: 'jerusalem',
        cityName: { he: 'ירושלים' },
        phone: '02-500-0001',
        email: 'Clinic@Example.co.il',
        website: 'https://clinic.example.co.il',
        location: JAFFA_GATE,
        hours: [{ dayOfWeek: 0, opensAt: '09:00', closesAt: '13:00' }],
        services: [{ code: 'VACCINATION', priceFromAgorot: 15_000 }],
      })
      .expect(201);
    expect(res.body).toMatchObject({
      phone: '+97225000001',
      email: 'clinic@example.co.il',
      status: 'ACTIVE',
      hours: [{ dayOfWeek: 0, opensAt: '09:00', closesAt: '13:00' }],
      services: [{ code: 'VACCINATION', priceFromAgorot: 15_000, currency: 'ILS' }],
    });
    expect(res.body.location.lat).toBeCloseTo(JAFFA_GATE.lat, 6);
    expect(res.body.location.lng).toBeCloseTo(JAFFA_GATE.lng, 6);

    const user = await registerUser(h);
    expect((await request(h.app).post('/v1/clinics').set(user.auth).send({})).status).toBe(403);
  });

  it('rejects swapped coordinates, overlapping hours, unknown services and plain-http websites', async () => {
    const admin = await registerAdmin(h);
    const base = {
      name: { he: 'א' },
      address: { he: 'ב' },
      citySlug: 'jerusalem',
      cityName: { he: 'ירושלים' },
      phone: '02-500-0001',
      location: JAFFA_GATE,
    };
    const swapped = await request(h.app)
      .post('/v1/clinics')
      .set(admin.auth)
      .send({ ...base, location: { lat: JAFFA_GATE.lng, lng: JAFFA_GATE.lat } });
    expect(swapped.status).toBe(400);
    expect(JSON.stringify(swapped.body.errors)).toContain('swapped');

    const overlap = await request(h.app)
      .post('/v1/clinics')
      .set(admin.auth)
      .send({
        ...base,
        hours: [
          { dayOfWeek: 1, opensAt: '09:00', closesAt: '14:00' },
          { dayOfWeek: 1, opensAt: '13:00', closesAt: '18:00' },
        ],
      });
    expect(overlap.status).toBe(400);
    expect(JSON.stringify(overlap.body.errors)).toContain('overlaps');

    const unknown = await request(h.app)
      .post('/v1/clinics')
      .set(admin.auth)
      .send({ ...base, services: [{ code: 'TELEPORT', priceFromAgorot: null }] });
    expect(unknown.status).toBe(400);
    expect(await h.deps.db.clinic.count()).toBe(0); // transaction rolled back

    expect(
      (
        await request(h.app)
          .post('/v1/clinics')
          .set(admin.auth)
          .send({ ...base, website: 'http://x.co.il' })
      ).status,
    ).toBe(400);
  });
});

describe('managing a clinic', () => {
  it('lets the clinic admin edit details, hours and services, and moves the clinic on the map', async () => {
    await seedServices(h);
    const { clinic, clinicAdmin } = await clinicWithAdmin();
    await request(h.app)
      .patch(`/v1/clinics/${clinic.id}`)
      .set(clinicAdmin.auth)
      .send({ name: { he: 'שם חדש', ar: 'اسم جديد' }, location: north(JAFFA_GATE, 8000), is24h: true })
      .expect(200);
    await request(h.app)
      .put(`/v1/clinics/${clinic.id}/hours`)
      .set(clinicAdmin.auth)
      .send({ hours: [{ dayOfWeek: 6, opensAt: '19:00', closesAt: '23:00' }] })
      .expect(200);
    const res = await request(h.app)
      .put(`/v1/clinics/${clinic.id}/services`)
      .set(clinicAdmin.auth)
      .send({
        services: [
          { code: 'DENTAL', priceFromAgorot: null },
          { code: 'LAB', priceFromAgorot: 9_000 },
        ],
      })
      .expect(200);
    expect(res.body).toMatchObject({
      name: { he: 'שם חדש', ar: 'اسم جديد' },
      is24h: true,
      hours: [{ dayOfWeek: 6, opensAt: '19:00', closesAt: '23:00' }],
      services: [{ code: 'DENTAL' }, { code: 'LAB', priceFromAgorot: 9_000 }],
    });

    const near = await request(h.app)
      .get('/v1/clinics/near')
      .query({ ...JAFFA_GATE, radiusKm: 5 })
      .expect(200);
    expect(near.body.items).toHaveLength(0);
    const farther = await request(h.app)
      .get('/v1/clinics/near')
      .query({ ...JAFFA_GATE, radiusKm: 10 })
      .expect(200);
    expect(farther.body.items[0].distanceMeters).toBeGreaterThan(7900);
  });

  it('forbids other clinics’ admins, vets and regular users', async () => {
    const { platformAdmin, clinic } = await clinicWithAdmin();
    const other = await createClinic(h, platformAdmin);
    const otherAdmin = await registerUser(h);
    await request(h.app)
      .post(`/v1/clinics/${other.id}/staff`)
      .set(platformAdmin.auth)
      .send({ email: otherAdmin.email, role: 'CLINIC_ADMIN' })
      .expect(201);
    const vet = await makeVerifiedVet(h);
    await request(h.app)
      .post(`/v1/clinics/${clinic.id}/staff`)
      .set(platformAdmin.auth)
      .send({ email: vet.email, role: 'VET' })
      .expect(201);
    const stranger = await registerUser(h);

    for (const actor of [otherAdmin, vet, stranger]) {
      expect(
        (await request(h.app).patch(`/v1/clinics/${clinic.id}`).set(actor.auth).send({ is24h: true })).status,
      ).toBe(403);
      expect(
        (await request(h.app).put(`/v1/clinics/${clinic.id}/hours`).set(actor.auth).send({ hours: [] })).status,
      ).toBe(403);
      // The team list is readable by the clinic's own staff (the vet), not by outsiders.
      expect((await request(h.app).get(`/v1/clinics/${clinic.id}/staff`).set(actor.auth)).status).toBe(
        actor === vet ? 200 : 403,
      );
    }
    expect((await request(h.app).patch(`/v1/clinics/${clinic.id}`).send({ is24h: true })).status).toBe(401);
  });

  it('reserves activation status for platform admins; inactive clinics are hidden from the public', async () => {
    const { platformAdmin, clinic, clinicAdmin } = await clinicWithAdmin();
    expect(
      (await request(h.app).patch(`/v1/clinics/${clinic.id}`).set(clinicAdmin.auth).send({ status: 'INACTIVE' }))
        .status,
    ).toBe(403);
    await request(h.app)
      .patch(`/v1/clinics/${clinic.id}`)
      .set(platformAdmin.auth)
      .send({ status: 'INACTIVE' })
      .expect(200);

    await request(h.app).get(`/v1/clinics/${clinic.id}`).expect(404);
    const stranger = await registerUser(h);
    await request(h.app).get(`/v1/clinics/${clinic.id}`).set(stranger.auth).expect(404);
    const seenByAdmin = await request(h.app).get(`/v1/clinics/${clinic.id}`).set(clinicAdmin.auth).expect(200);
    expect(seenByAdmin.body.status).toBe('INACTIVE');
    expect((await request(h.app).get('/v1/clinics').query({ city: 'jerusalem' })).body.items).toHaveLength(0);
  });

  it('validates special hours: no past dates, no closed day with hours, complete intervals', async () => {
    const { clinic, clinicAdmin } = await clinicWithAdmin();
    const today = israelLocalTime(new Date()).date;
    const put = (days: unknown[]) =>
      request(h.app).put(`/v1/clinics/${clinic.id}/special-hours`).set(clinicAdmin.auth).send({ days });
    expect((await put([{ date: '2020-01-01', closed: true }])).status).toBe(400);
    expect(
      (
        await put([
          { date: today, closed: true },
          { date: today, closed: false, opensAt: '08:00', closesAt: '09:00' },
        ])
      ).status,
    ).toBe(400);
    expect((await put([{ date: today, closed: false, opensAt: '08:00' }])).status).toBe(400);
    expect((await put([{ date: today, closed: true, opensAt: '08:00', closesAt: '09:00' }])).status).toBe(400);
    const ok = await put([
      { date: today, closed: false, opensAt: '08:00', closesAt: '12:00' },
      { date: today, closed: false, opensAt: '13:00', closesAt: '15:00' },
    ]);
    expect(ok.status).toBe(200);
    expect(ok.body.specialHours).toHaveLength(2);
    // Replacing again clears the upcoming entries.
    expect((await put([])).body.specialHours).toHaveLength(0);
  });

  it('returns 404 for unknown clinics and 400 for malformed ids', async () => {
    const admin = await registerAdmin(h);
    await request(h.app).get('/v1/clinics/00000000-0000-7000-8000-000000000000').expect(404);
    await request(h.app)
      .patch('/v1/clinics/00000000-0000-7000-8000-000000000000')
      .set(admin.auth)
      .send({ is24h: true })
      .expect(404);
    await request(h.app).get('/v1/clinics/not-a-uuid').expect(400);
  });
});

describe('clinic staff', () => {
  it('adds verified vets and admins by e-mail, lists them, and shows my clinics', async () => {
    const { clinic, clinicAdmin } = await clinicWithAdmin();
    const vet = await makeVerifiedVet(h);
    const added = await request(h.app)
      .post(`/v1/clinics/${clinic.id}/staff`)
      .set(clinicAdmin.auth)
      .send({ email: vet.email, role: 'VET' })
      .expect(201);
    expect(added.body).toMatchObject({ userId: vet.id, role: 'VET', vetLicenseNumber: expect.stringMatching(/^IL-/) });

    const list = await request(h.app).get(`/v1/clinics/${clinic.id}/staff`).set(clinicAdmin.auth).expect(200);
    expect(list.body.items.map((s: { role: string }) => s.role).sort()).toEqual(['CLINIC_ADMIN', 'VET']);

    const mine = await request(h.app).get('/v1/me/clinics').set(vet.auth).expect(200);
    expect(mine.body.items).toEqual([{ clinicId: clinic.id, name: expect.any(Object), roles: ['VET'] }]);
  });

  it('refuses unverified vets, unknown e-mails and duplicates', async () => {
    const { clinic, clinicAdmin } = await clinicWithAdmin();
    const unverified = await registerUser(h);
    await h.deps.db.vetProfile.create({
      data: { userId: unverified.id, licenseNumber: 'IL-PENDING', status: 'PENDING' },
    });
    const add = (email: string, role = 'VET') =>
      request(h.app).post(`/v1/clinics/${clinic.id}/staff`).set(clinicAdmin.auth).send({ email, role });

    expect((await add(unverified.email)).status).toBe(409);
    expect((await add('nobody@example.co.il')).status).toBe(404);
    expect((await add(clinicAdmin.email, 'CLINIC_ADMIN')).status).toBe(409);
  });

  it('keeps at least one clinic admin unless a platform admin removes them', async () => {
    const { platformAdmin, clinic, clinicAdmin } = await clinicWithAdmin();
    const remove = (actor: TestUser, userId: string, role: string) =>
      request(h.app).delete(`/v1/clinics/${clinic.id}/staff/${userId}`).query({ role }).set(actor.auth);

    expect((await remove(clinicAdmin, clinicAdmin.id, 'CLINIC_ADMIN')).status).toBe(409);
    const second = await registerUser(h);
    await request(h.app)
      .post(`/v1/clinics/${clinic.id}/staff`)
      .set(clinicAdmin.auth)
      .send({ email: second.email, role: 'CLINIC_ADMIN' })
      .expect(201);
    expect((await remove(clinicAdmin, clinicAdmin.id, 'CLINIC_ADMIN')).status).toBe(204);
    // The removed admin has lost access immediately.
    expect((await request(h.app).get(`/v1/clinics/${clinic.id}/staff`).set(clinicAdmin.auth)).status).toBe(403);
    expect((await remove(platformAdmin, second.id, 'CLINIC_ADMIN')).status).toBe(204);
    expect((await remove(platformAdmin, second.id, 'CLINIC_ADMIN')).status).toBe(404);
  });

  it('erasing an account removes its clinic roles', async () => {
    const { clinic, clinicAdmin } = await clinicWithAdmin();
    const vet = await makeVerifiedVet(h);
    await request(h.app)
      .post(`/v1/clinics/${clinic.id}/staff`)
      .set(clinicAdmin.auth)
      .send({ email: vet.email, role: 'VET' })
      .expect(201);
    await request(h.app).post('/v1/me/erasure').set(vet.auth).send({ password: vet.password }).expect(202);
    await h.deps.db.dataRequest.updateMany({
      where: { userId: vet.id },
      data: { executeAfter: new Date(Date.now() - 1000) },
    });
    expect(await processDueDataRequests(h.deps)).toEqual({ completed: 1, failed: 0 });
    expect(await h.deps.db.clinicStaff.count({ where: { userId: vet.id } })).toBe(0);
  });
});
