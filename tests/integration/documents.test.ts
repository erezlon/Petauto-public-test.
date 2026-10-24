import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { localTimeIn } from '../../src/lib/time.js';
import { memberNoOf } from '../../src/modules/documents/service.js';
import { registerUser, useHarness, type TestUser } from '../helpers/harness.js';
import { createVisit, giveConsent, grant, recordsWorld, type RecordsWorld } from '../helpers/records.js';

const h = useHarness();
const DAY = 86_400_000;
const BOM = '﻿';

/** Owner shares the pet with clinic A; vet A and clinic admin A are its staff. */
async function sharedWorld() {
  const w = await recordsWorld(h);
  await giveConsent(h, w.owner);
  await grant(h, w, w.clinicA);
  return w;
}

const verify = (u: TestUser) => h.deps.db.user.update({ where: { id: u.id }, data: { emailVerified: new Date() } });

const vaccination = (vaccineCode: string, givenDaysAgo: number, dueInDays: number, extra: object = {}) => ({
  vaccineCode,
  administeredAt: new Date(Date.now() - givenDaysAgo * DAY).toISOString(),
  nextDueAt: new Date(Date.now() + dueInDays * DAY).toISOString(),
  ...extra,
});

const certificate = (w: RecordsWorld, as: TestUser, query: Record<string, string> = {}, lang = 'en') =>
  request(h.app).get(`/v1/pets/${w.petId}/certificate`).query(query).set(as.auth).set('Accept-Language', lang);

const audits = (action: string, resourceType: string) =>
  h.deps.db.auditLog.findMany({ where: { action, resourceType }, orderBy: { id: 'asc' } });

describe('vaccination certificate', () => {
  it('prints the pet, owner, vaccinations and rabies status for the owner, in the request language', async () => {
    const w = await sharedWorld();
    await createVisit(h, w.vetA, w.petId, w.clinicA, {
      vaccinations: [
        vaccination('RABIES', 30, 335, { productName: 'Nobivac Rabies', batchNumber: 'A123' }),
        vaccination('DHPP', 30, 335),
      ],
    });
    const res = await certificate(w, w.owner).expect(200);
    expect(res.headers['content-type']).toContain('text/html');
    const html = res.text as string;
    expect(html).toContain('<html lang="en" dir="ltr">');
    expect(html).toContain('Vaccination certificate');
    expect(html).toContain('רקס');
    expect(html).toContain('376098100555555');
    expect(html).toContain(memberNoOf(w.petId));
    expect(memberNoOf(w.petId)).toMatch(/^[0-9A-F]{4} [0-9A-F]{4}$/);
    expect(html).toContain('דנה Cohen'); // owner
    expect(html).toContain('Nobivac Rabies');
    expect(html).toContain('A123');
    expect(html).toContain('Rabies vaccination: valid until');
    expect(html).toContain('not a substitute for the official registry');
    expect(html).not.toContain('Issued by'); // no clinic block without clinicId

    const he = await certificate(w, w.owner, {}, 'he').expect(200);
    expect(he.text).toContain('<html lang="he" dir="rtl">');
    expect(he.text).toContain('תעודת חיסונים');

    const exported = await audits('EXPORT', 'PET_RECORDS');
    expect(exported.map((a) => [a.actorRole, a.outcome])).toEqual([
      ['OWNER', 'ALLOWED'],
      ['OWNER', 'ALLOWED'],
    ]);
  });

  it('adds the issuing clinic block for a vet with a grant, and refuses everyone else with 404', async () => {
    const w = await sharedWorld();
    await createVisit(h, w.vetA, w.petId, w.clinicA, { vaccinations: [vaccination('RABIES', 400, -35)] });

    const res = await certificate(w, w.vetA, { clinicId: w.clinicA }).expect(200);
    expect(res.text).toContain('Issued by');
    expect(res.text).toMatch(/Clinic \d+<\/b>/);
    expect(res.text).toContain('Test St, Jerusalem');
    expect(res.text).toContain('Signature and stamp');
    expect(res.text).toContain('Rabies vaccination: expired on');

    // Staff of a clinic without a grant, a vet without clinicId, an owner passing a clinicId, a clinic admin.
    expect((await certificate(w, w.vetB, { clinicId: w.clinicB })).status).toBe(404);
    expect((await certificate(w, w.vetB)).status).toBe(404);
    expect((await certificate(w, w.owner, { clinicId: w.clinicA })).status).toBe(404);
    expect((await certificate(w, w.clinicAdminA, { clinicId: w.clinicA })).status).toBe(404);
    const stranger = await registerUser(h);
    expect((await certificate(w, stranger)).status).toBe(404);
    expect((await audits('EXPORT', 'PET_RECORDS')).filter((a) => a.outcome === 'DENIED')).toHaveLength(5);
  });

  it('escapes user text and reports a missing rabies record', async () => {
    const w = await sharedWorld();
    const pet = await request(h.app)
      .post('/v1/pets')
      .set(w.owner.auth)
      .send({ name: 'Rex <script>alert(1)</script>', species: 'CAT', breed: 'Mix & "tabby"' })
      .expect(201);
    const res = await request(h.app)
      .get(`/v1/pets/${pet.body.id}/certificate`)
      .set(w.owner.auth)
      .set('Accept-Language', 'en')
      .expect(200);
    expect(res.text).not.toContain('<script>');
    expect(res.text).toContain('Rex &lt;script&gt;alert(1)&lt;/script&gt;');
    expect(res.text).toContain('Mix &amp; &quot;tabby&quot;');
    expect(res.text).toContain('no rabies vaccination recorded');
    expect(res.text).toContain('No vaccinations recorded');
    expect(res.text).toContain('not recorded'); // no microchip
  });

  it('stamps a rabies dose without a due date as given, not as missing; a dose due today is still valid', async () => {
    const w = await sharedWorld();
    const { nextDueAt: _due, ...noDue } = vaccination('RABIES', 10, 0);
    await createVisit(h, w.vetA, w.petId, w.clinicA, { vaccinations: [noDue] });
    const given = await certificate(w, w.owner).expect(200);
    expect(given.text).toContain('Rabies vaccination: given on');
    expect(given.text).not.toContain('no rabies vaccination recorded');

    // A newer dose due later today (the day is not over in the clinic's zone).
    await createVisit(h, w.vetA, w.petId, w.clinicA, { vaccinations: [vaccination('RABIES', 1, 0)] });
    const today = await certificate(w, w.owner).expect(200);
    expect(today.text).toContain('Rabies vaccination: valid until');
    expect(today.text).not.toContain('expired on');
  });
});

describe('CSV exports', () => {
  it('patients.csv opens in Excel (BOM), has the header row and the shared pet', async () => {
    const w = await sharedWorld();
    await createVisit(h, w.vetA, w.petId, w.clinicA, { vaccinations: [vaccination('RABIES', 1, 364)] });
    const res = await request(h.app)
      .get(`/v1/clinics/${w.clinicA}/patients.csv`)
      .set(w.clinicAdminA.auth)
      .set('Accept-Language', 'en')
      .expect(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.headers['content-disposition']).toBe('attachment; filename="patients.csv"');
    const text = res.text as string;
    expect(text.startsWith(BOM)).toBe(true);
    const [header, row] = text.slice(1).split('\r\n');
    expect(header).toBe(
      'Pet,Species,Breed,Microchip,Member no.,Owner,Phone,Email,Last visit,Next vaccine due,Balance due ₪',
    );
    expect(row).toContain('רקס,DOG,,376098100555555,');
    expect(row).toContain(memberNoOf(w.petId));
    expect(row).toContain('דנה Cohen');
    expect(row).toContain(w.owner.email);
    expect(row?.endsWith(',0.00')).toBe(true);

    expect((await request(h.app).get(`/v1/clinics/${w.clinicA}/patients.csv`).set(w.owner.auth)).status).toBe(403);
    expect((await request(h.app).get(`/v1/clinics/${w.clinicA}/patients.csv`).set(w.vetB.auth)).status).toBe(403);
    expect(await audits('EXPORT', 'PATIENT_LIST')).toHaveLength(1);
  });

  it('invoices.csv filters by status and date', async () => {
    const w = await sharedWorld();
    const item = await request(h.app)
      .post(`/v1/clinics/${w.clinicA}/price-items`)
      .set(w.clinicAdminA.auth)
      .send({ code: 'EXAM', name: { he: 'בדיקה' }, unitPriceAgorot: 11_800 })
      .expect(201);
    const draft = async () =>
      (
        await request(h.app)
          .post(`/v1/clinics/${w.clinicA}/invoices`)
          .set(w.vetA.auth)
          .send({ petId: w.petId, lines: [{ priceItemId: item.body.id }] })
          .expect(201)
      ).body.id as string;
    const issuedId = await draft();
    await draft();
    await request(h.app).post(`/v1/clinics/${w.clinicA}/invoices/${issuedId}/issue`).set(w.vetA.auth).expect(200);

    const url = `/v1/clinics/${w.clinicA}/invoices.csv`;
    const all = await request(h.app).get(url).set(w.clinicAdminA.auth).set('Accept-Language', 'en').expect(200);
    expect(all.headers['content-disposition']).toBe('attachment; filename="invoices.csv"');
    const allLines = (all.text as string).slice(1).split('\r\n').filter(Boolean);
    expect(allLines[0]).toBe('Number,Date,Status,Pet,Owner,Subtotal,VAT,Total,Paid on,Method');
    expect(allLines).toHaveLength(3);

    const issued = await request(h.app)
      .get(url)
      .query({ status: 'ISSUED' })
      .set(w.vetA.auth)
      .set('Accept-Language', 'en')
      .expect(200);
    const lines = (issued.text as string).slice(1).split('\r\n').filter(Boolean);
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('INV-1,');
    expect(lines[1]).toContain(',ISSUED,רקס,דנה Cohen,100.00,18.00,118.00,,');

    // Days are the clinic's (Asia/Jerusalem), which is already tomorrow late in the UTC evening.
    const tomorrow = localTimeIn(new Date(Date.now() + DAY), 'Asia/Jerusalem').date;
    const none = await request(h.app).get(url).query({ from: tomorrow }).set(w.vetA.auth).expect(200);
    expect((none.text as string).slice(1).split('\r\n').filter(Boolean)).toHaveLength(1);
    expect((await request(h.app).get(url).set(w.owner.auth)).status).toBe(403);
  });
});

describe('send every recall', () => {
  it('sends each due row once and skips rows reminded in the last 14 days', async () => {
    const w = await sharedWorld();
    await createVisit(h, w.vetA, w.petId, w.clinicA, {
      vaccinations: [vaccination('RABIES', 400, -35), vaccination('DHPP', 400, 10), vaccination('LEPTO', 400, 200)],
    });
    const url = `/v1/clinics/${w.clinicA}/recalls/send-all`;
    const first = await request(h.app).post(url).set(w.clinicAdminA.auth).send({}).expect(200);
    expect(first.body).toEqual({ sent: 2, skipped: 0 });
    const notified = await h.deps.db.notification.findMany({ where: { userId: w.owner.id, type: 'VACCINE_RECALL' } });
    expect(notified.map((n) => (n.data as { vaccineCode: string }).vaccineCode).sort()).toEqual(['DHPP', 'RABIES']);

    const second = await request(h.app).post(url).set(w.vetA.auth).send({ days: 30 }).expect(200);
    expect(second.body).toEqual({ sent: 0, skipped: 2 });
    // A wider horizon picks up the one not reminded yet.
    const wider = await request(h.app).post(url).set(w.vetA.auth).send({ days: 365 }).expect(200);
    expect(wider.body).toEqual({ sent: 1, skipped: 2 });

    expect((await request(h.app).post(url).set(w.owner.auth).send({})).status).toBe(403);
    expect((await request(h.app).post(url).set(w.vetA.auth).send({ days: 'soon' })).status).toBe(400);
  });
});

describe('member-number lookup', () => {
  it('finds the pet by the 8-character member number, case-insensitively, and rejects bad input', async () => {
    const w = await sharedWorld();
    const member = memberNoOf(w.petId).replace(' ', '');
    const found = await request(h.app)
      .get('/v1/pets/lookup')
      .query({ member: member.toLowerCase(), clinicId: w.clinicA })
      .set(w.vetA.auth)
      .expect(200);
    expect(found.body).toEqual({
      petId: w.petId,
      name: 'רקס',
      species: 'DOG',
      breed: null,
      sex: 'UNKNOWN',
      clinicHasAccess: true,
    });
    const upper = await request(h.app)
      .get('/v1/pets/lookup')
      .query({ member, clinicId: w.clinicB })
      .set(w.vetB.auth)
      .expect(200);
    expect(upper.body).toMatchObject({ petId: w.petId, clinicHasAccess: false });
    // Admins may look up too; the chip still works.
    await request(h.app).get('/v1/pets/lookup').query({ member }).set(w.admin.auth).expect(200);
    await request(h.app).get('/v1/pets/lookup').query({ chip: '376098100555555' }).set(w.admin.auth).expect(200);

    const bad = async (q: Record<string, string>) =>
      (
        await request(h.app)
          .get('/v1/pets/lookup')
          .query({ ...q, clinicId: w.clinicA })
          .set(w.vetA.auth)
      ).status;
    expect(await bad({ member: '1234567' })).toBe(400);
    expect(await bad({ member: 'ZZZZZZZZ' })).toBe(400);
    expect(await bad({ member, chip: '376098100555555' })).toBe(400);
    expect(await bad({})).toBe(400);
    expect(await bad({ member: '00000000' })).toBe(404);
    expect((await request(h.app).get('/v1/pets/lookup').query({ member }).set(w.owner.auth)).status).toBe(403);
    const lookups = await h.deps.db.auditLog.findMany({ where: { action: 'LOOKUP', reason: 'member number lookup' } });
    expect(lookups).toHaveLength(3);
  });
});

describe('message the owner', () => {
  it('opens the conversation once, reuses it, and respects a block by the owner', async () => {
    const w = await sharedWorld();
    await verify(w.vetA);
    await verify(w.clinicAdminA);
    const url = `/v1/clinics/${w.clinicA}/pets/${w.petId}/contact`;
    const first = await request(h.app).post(url).set(w.vetA.auth).expect(200);
    expect(first.body.conversationId).toEqual(expect.any(String));
    const again = await request(h.app).post(url).set(w.vetA.auth).expect(200);
    expect(again.body.conversationId).toBe(first.body.conversationId);
    // The vet can write in it.
    await request(h.app)
      .post(`/v1/conversations/${first.body.conversationId}/messages`)
      .set(w.vetA.auth)
      .send({ body: 'שלום, רקס מוזמן לחיסון' })
      .expect(201);
    expect((await request(h.app).get('/v1/conversations').set(w.owner.auth).expect(200)).body.items).toHaveLength(1);

    // Another staff member gets their own conversation with the owner.
    const admin = await request(h.app).post(url).set(w.clinicAdminA.auth).expect(200);
    expect(admin.body.conversationId).not.toBe(first.body.conversationId);

    // The owner blocks the vet: the shortcut answers 409 until the block is lifted.
    await request(h.app).post(`/v1/conversations/${first.body.conversationId}/block`).set(w.owner.auth).expect(200);
    expect((await request(h.app).post(url).set(w.vetA.auth)).status).toBe(409);
    await request(h.app).post(`/v1/conversations/${first.body.conversationId}/unblock`).set(w.owner.auth).expect(200);
    await request(h.app).post(url).set(w.vetA.auth).expect(200);

    // Not shared with clinic B; not staff; e-mail not verified.
    expect(
      (await request(h.app).post(`/v1/clinics/${w.clinicB}/pets/${w.petId}/contact`).set(w.vetB.auth)).status,
    ).toBe(403);
    expect((await request(h.app).post(url).set(w.owner.auth)).status).toBe(403);
    const unverified = await registerUser(h);
    await h.deps.db.clinicStaff.create({ data: { clinicId: w.clinicA, userId: unverified.id, role: 'VET' } });
    expect((await request(h.app).post(url).set(unverified.auth)).status).toBe(403);
  });
});
