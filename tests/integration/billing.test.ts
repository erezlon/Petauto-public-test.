import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { remindUnpaidInvoices } from '../../src/modules/billing/jobs.js';
import { computeTotals } from '../../src/modules/billing/service.js';
import { useHarness, type TestUser } from '../helpers/harness.js';
import { createVisit, giveConsent, grant, recordsWorld, type RecordsWorld } from '../helpers/records.js';
import { webhook } from '../helpers/rewards.js';

const h = useHarness();

const EXAM = { code: 'EXAM', name: { he: 'בדיקה כללית', en: 'General examination' }, unitPriceAgorot: 25_000 };
const RABIES = { code: 'RABIES', name: { he: 'חיסון כלבת', en: 'Rabies vaccine' }, unitPriceAgorot: 12_000 };

async function priceItem(w: RecordsWorld, clinicId: string, body: Record<string, unknown>) {
  const res = await request(h.app).post(`/v1/clinics/${clinicId}/price-items`).set(w.clinicAdminA.auth).send(body);
  if (res.status !== 201) throw new Error(`price item failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body as { id: string; code: string };
}

/** Owner with a pet, clinic A (vet + admin) with EXAM and RABIES on its price list. */
async function billingWorld() {
  const w = await recordsWorld(h);
  const exam = await priceItem(w, w.clinicA, EXAM);
  const rabies = await priceItem(w, w.clinicA, RABIES);
  return { w, exam, rabies };
}

const draft = (w: RecordsWorld, body: Record<string, unknown>, as: TestUser = w.vetA) =>
  request(h.app).post(`/v1/clinics/${w.clinicA}/invoices`).set(as.auth).send(body);

async function issuedInvoice(w: RecordsWorld, lines: Record<string, unknown>[], over: Record<string, unknown> = {}) {
  const created = await draft(w, { petId: w.petId, lines, ...over }).expect(201);
  const issued = await request(h.app)
    .post(`/v1/clinics/${w.clinicA}/invoices/${created.body.id}/issue`)
    .set(w.vetA.auth)
    .expect(200);
  return issued.body as { id: string; number: number; totalAgorot: number } & Record<string, unknown>;
}

const notifications = (user: TestUser, type: string) =>
  h.deps.db.notification.findMany({ where: { userId: user.id, type }, orderBy: { id: 'asc' } });

describe('billing settings', () => {
  it('are created with defaults on first read; vets read, only clinic admins write', async () => {
    const w = await recordsWorld(h);
    const first = await request(h.app).get(`/v1/clinics/${w.clinicA}/billing`).set(w.vetA.auth).expect(200);
    expect(first.body).toMatchObject({
      clinicId: w.clinicA,
      legalName: null,
      invoicePrefix: 'INV',
      vatRateBps: 1800,
      autoDraftOnVisit: true,
      onlinePayments: true,
      nextNumber: 1,
    });

    const byVet = await request(h.app)
      .put(`/v1/clinics/${w.clinicA}/billing`)
      .set(w.vetA.auth)
      .send({ legalName: 'x' });
    expect(byVet.status).toBe(403);

    const updated = await request(h.app)
      .put(`/v1/clinics/${w.clinicA}/billing`)
      .set(w.clinicAdminA.auth)
      .send({ legalName: 'מרפאה 1 בע״מ', taxId: '515555555', invoicePrefix: 'RH', footerNote: 'תודה' })
      .expect(200);
    expect(updated.body).toMatchObject({ legalName: 'מרפאה 1 בע״מ', taxId: '515555555', invoicePrefix: 'RH' });

    // Staff of another clinic can't even read them.
    expect((await request(h.app).get(`/v1/clinics/${w.clinicA}/billing`).set(w.vetB.auth)).status).toBe(403);
    expect((await request(h.app).get(`/v1/clinics/${w.clinicA}/billing`).set(w.owner.auth)).status).toBe(403);
  });
});

describe('price list', () => {
  it('supports create, update and retire; codes are uppercased and unique per clinic', async () => {
    const w = await recordsWorld(h);
    const created = await request(h.app)
      .post(`/v1/clinics/${w.clinicA}/price-items`)
      .set(w.clinicAdminA.auth)
      .send({ ...EXAM, code: 'exam' })
      .expect(201);
    expect(created.body).toMatchObject({ code: 'EXAM', vatRateBps: 1800, active: true, displayName: 'בדיקה כללית' });

    const dup = await request(h.app).post(`/v1/clinics/${w.clinicA}/price-items`).set(w.clinicAdminA.auth).send(EXAM);
    expect(dup.status).toBe(409);
    const byVet = await request(h.app).post(`/v1/clinics/${w.clinicA}/price-items`).set(w.vetA.auth).send(RABIES);
    expect(byVet.status).toBe(403);

    const patched = await request(h.app)
      .patch(`/v1/clinics/${w.clinicA}/price-items/${created.body.id}`)
      .set(w.clinicAdminA.auth)
      .send({ unitPriceAgorot: 28_000, sortOrder: 5 })
      .expect(200);
    expect(patched.body).toMatchObject({ unitPriceAgorot: 28_000, sortOrder: 5 });

    const english = await request(h.app)
      .get(`/v1/clinics/${w.clinicA}/price-items`)
      .set(w.vetA.auth)
      .set('Accept-Language', 'en')
      .expect(200);
    expect(english.body.items.map((i: { displayName: string }) => i.displayName)).toEqual(['General examination']);

    await request(h.app)
      .delete(`/v1/clinics/${w.clinicA}/price-items/${created.body.id}`)
      .set(w.clinicAdminA.auth)
      .expect(204);
    const active = await request(h.app).get(`/v1/clinics/${w.clinicA}/price-items`).set(w.vetA.auth).expect(200);
    expect(active.body.items).toEqual([]);
    const all = await request(h.app)
      .get(`/v1/clinics/${w.clinicA}/price-items?includeInactive=true`)
      .set(w.vetA.auth)
      .expect(200);
    expect(all.body.items).toHaveLength(1);
    expect(all.body.items[0].active).toBe(false);

    // Another clinic's admin can't touch it.
    const foreign = await request(h.app)
      .patch(`/v1/clinics/${w.clinicB}/price-items/${created.body.id}`)
      .set(w.admin.auth)
      .send({ active: true });
    expect(foreign.status).toBe(404);
  });
});

describe('draft invoices', () => {
  it('computes VAT-included totals from price items and free lines', () => {
    expect(computeTotals([{ quantity: 1, unitPriceAgorot: 11_800, vatRateBps: 1800 }])).toEqual({
      totalAgorot: 11_800,
      vatAgorot: 1_800,
      subtotalAgorot: 10_000,
    });
    expect(computeTotals([{ quantity: 2, unitPriceAgorot: 5_000, vatRateBps: 0 }])).toEqual({
      totalAgorot: 10_000,
      vatAgorot: 0,
      subtotalAgorot: 10_000,
    });
  });

  it('copies price items in the request language, derives the owner from the pet and keeps drafts editable', async () => {
    const { w, exam } = await billingWorld();
    const res = await draft(w, {
      petId: w.petId,
      lines: [
        { priceItemId: exam.id },
        { description: 'תרופה', quantity: 1, unitPriceAgorot: 11_800 },
        { description: 'Imported item, zero-rated', quantity: 2, unitPriceAgorot: 1_000, vatRateBps: 0 },
      ],
      notes: 'לשלם בקבלה',
    }).set('Accept-Language', 'en');
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      status: 'DRAFT',
      number: null,
      numberLabel: null,
      petId: w.petId,
      petName: 'רקס',
      ownerId: w.owner.id,
      totalAgorot: 25_000 + 11_800 + 2_000,
      vatAgorot: 3_814 + 1_800,
      subtotalAgorot: 38_800 - 5_614,
      notes: 'לשלם בקבלה',
    });
    expect(res.body.lines[0]).toMatchObject({
      priceItemId: exam.id,
      description: 'General examination',
      unitPriceAgorot: 25_000,
      vatRateBps: 1800,
    });
    expect(res.body.lines[2]).toMatchObject({ quantity: 2, totalAgorot: 2_000, vatRateBps: 0 });

    const edited = await request(h.app)
      .patch(`/v1/clinics/${w.clinicA}/invoices/${res.body.id}`)
      .set(w.clinicAdminA.auth)
      .send({ lines: [{ priceItemId: exam.id, quantity: 2 }], dueAt: '2030-01-31', notes: null })
      .expect(200);
    expect(edited.body).toMatchObject({ totalAgorot: 50_000, vatAgorot: 7_627, dueAt: '2030-01-31', notes: null });
    expect(edited.body.lines).toHaveLength(1);

    const list = await request(h.app)
      .get(`/v1/clinics/${w.clinicA}/invoices?status=DRAFT&petId=${w.petId}`)
      .set(w.vetA.auth)
      .expect(200);
    expect(list.body.items.map((i: { id: string }) => i.id)).toEqual([res.body.id]);
  });

  it('rejects free lines without a price, unknown price items and other clinics’ visits', async () => {
    const { w, exam } = await billingWorld();
    expect((await draft(w, { lines: [{ description: 'x' }] })).status).toBe(400);
    expect((await draft(w, { lines: [{ priceItemId: w.petId }] })).status).toBe(400);
    const bad = await draft(w, { lines: [{ priceItemId: exam.id }], visitId: '019a0000-0000-7000-8000-000000000000' });
    expect(bad.status).toBe(400);
  });
});

describe('issuing and paying', () => {
  it('assigns sequential numbers per clinic, sets a due date and notifies the owner', async () => {
    const { w, exam, rabies } = await billingWorld();
    const first = await issuedInvoice(w, [{ priceItemId: exam.id }]);
    const second = await issuedInvoice(w, [{ priceItemId: rabies.id }]);
    expect([first.number, second.number]).toEqual([1, 2]);
    expect(first).toMatchObject({ status: 'ISSUED', numberLabel: 'INV-1' });
    expect(typeof first.issuedAt).toBe('string');
    expect(first.dueAt).toBe(new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10));

    // Numbering is per clinic: clinic B starts at 1 (its admin is the platform admin here).
    const bItem = await request(h.app)
      .post(`/v1/clinics/${w.clinicB}/price-items`)
      .set(w.admin.auth)
      .send(EXAM)
      .expect(201);
    const bDraft = await request(h.app)
      .post(`/v1/clinics/${w.clinicB}/invoices`)
      .set(w.vetB.auth)
      .send({ lines: [{ priceItemId: bItem.body.id }] })
      .expect(201);
    const bIssued = await request(h.app)
      .post(`/v1/clinics/${w.clinicB}/invoices/${bDraft.body.id}/issue`)
      .set(w.vetB.auth)
      .expect(200);
    expect(bIssued.body.number).toBe(1);

    const settings = await request(h.app).get(`/v1/clinics/${w.clinicA}/billing`).set(w.vetA.auth).expect(200);
    expect(settings.body.nextNumber).toBe(3);

    const issuedNotes = await notifications(w.owner, 'INVOICE_ISSUED');
    expect(issuedNotes).toHaveLength(2);
    expect(issuedNotes[0]!.data).toMatchObject({ invoiceId: first.id, totalAgorot: 25_000 });

    // Issuing twice, or an empty draft, is a conflict.
    const again = await request(h.app).post(`/v1/clinics/${w.clinicA}/invoices/${first.id}/issue`).set(w.vetA.auth);
    expect(again.status).toBe(409);
    const empty = await draft(w, { petId: w.petId, lines: [] }).expect(201);
    const emptyIssue = await request(h.app)
      .post(`/v1/clinics/${w.clinicA}/invoices/${empty.body.id}/issue`)
      .set(w.vetA.auth);
    expect(emptyIssue.status).toBe(409);

    expect((await h.deps.db.auditLog.findMany({ where: { action: 'ISSUE', resourceType: 'INVOICE' } })).length).toBe(3);
  });

  it('records a desk payment, notifies the owner and refuses to pay twice or void a paid invoice', async () => {
    const { w, exam } = await billingWorld();
    const inv = await issuedInvoice(w, [{ priceItemId: exam.id }]);
    const paid = await request(h.app)
      .post(`/v1/clinics/${w.clinicA}/invoices/${inv.id}/payments`)
      .set(w.clinicAdminA.auth)
      .send({ method: 'CASH' })
      .expect(200);
    expect(paid.body).toMatchObject({ status: 'PAID', paymentMethod: 'CASH' });
    expect(typeof paid.body.paidAt).toBe('string');
    expect(await notifications(w.owner, 'INVOICE_PAID')).toHaveLength(1);

    const twice = await request(h.app)
      .post(`/v1/clinics/${w.clinicA}/invoices/${inv.id}/payments`)
      .set(w.vetA.auth)
      .send({ method: 'CARD_DESK' });
    expect(twice.status).toBe(409);
    const voided = await request(h.app)
      .post(`/v1/clinics/${w.clinicA}/invoices/${inv.id}/void`)
      .set(w.vetA.auth)
      .send({ reason: 'oops' });
    expect(voided.status).toBe(409);
  });

  it('voids drafts and issued invoices with the reason in the notes, then locks them', async () => {
    const { w, exam } = await billingWorld();
    const inv = await issuedInvoice(w, [{ priceItemId: exam.id }], { notes: 'original' });
    const voided = await request(h.app)
      .post(`/v1/clinics/${w.clinicA}/invoices/${inv.id}/void`)
      .set(w.vetA.auth)
      .send({ reason: 'הונפקה בטעות' })
      .expect(200);
    expect(voided.body.status).toBe('VOID');
    expect(voided.body.notes).toBe('original\n[VOID] הונפקה בטעות');

    const edit = await request(h.app)
      .patch(`/v1/clinics/${w.clinicA}/invoices/${inv.id}`)
      .set(w.vetA.auth)
      .send({ notes: 'x' });
    expect(edit.status).toBe(409);
    const pay = await request(h.app)
      .post(`/v1/clinics/${w.clinicA}/invoices/${inv.id}/payments`)
      .set(w.vetA.auth)
      .send({ method: 'CASH' });
    expect(pay.status).toBe(409);

    // Voided invoices are not shown to the owner.
    const mine = await request(h.app).get('/v1/me/invoices').set(w.owner.auth).expect(200);
    expect(mine.body.items).toEqual([]);
  });
});

describe('owner side', () => {
  it('lists issued and paid invoices only, newest first', async () => {
    const { w, exam, rabies } = await billingWorld();
    await draft(w, { petId: w.petId, lines: [{ priceItemId: exam.id }] }).expect(201); // stays a draft
    const first = await issuedInvoice(w, [{ priceItemId: exam.id }]);
    const second = await issuedInvoice(w, [{ priceItemId: rabies.id }]);
    const mine = await request(h.app).get('/v1/me/invoices').set(w.owner.auth).expect(200);
    expect(mine.body.items.map((i: { id: string }) => i.id)).toEqual([second.id, first.id]);
    expect(mine.body.items[0]).toMatchObject({ clinicId: w.clinicA, totalAgorot: 12_000, status: 'ISSUED' });

    const full = await request(h.app).get(`/v1/me/invoices/${first.id}`).set(w.owner.auth).expect(200);
    expect(full.body).toMatchObject({ canPayOnline: true, clinic: { phone: '+97225000001' } });
    expect(full.body.lines).toHaveLength(1);

    // Someone else's invoice, and the clinic's drafts, don't exist for this owner.
    const drafts = await request(h.app).get(`/v1/clinics/${w.clinicA}/invoices?status=DRAFT`).set(w.vetA.auth);
    expect((await request(h.app).get(`/v1/me/invoices/${drafts.body.items[0].id}`).set(w.owner.auth)).status).toBe(404);
    expect((await request(h.app).get(`/v1/me/invoices/${first.id}`).set(w.vetB.auth)).status).toBe(404);
  });

  it('pays online: a client secret, then the provider webhook marks it paid', async () => {
    const { w, exam } = await billingWorld();
    const inv = await issuedInvoice(w, [{ priceItemId: exam.id }]);
    const pay = await request(h.app).post(`/v1/me/invoices/${inv.id}/pay`).set(w.owner.auth).expect(201);
    expect(pay.body).toMatchObject({ testMode: true });
    expect(pay.body.paymentId).toMatch(/^pi_fake_/);
    expect(pay.body.clientSecret).toMatch(/^secret_/);
    expect(h.deps.payments.calls.at(-1)).toMatchObject({
      op: 'createPayment',
      input: {
        amountAgorot: 25_000,
        currency: 'ILS',
        idempotencyKey: `invoice:${inv.id}`,
        metadata: { invoiceId: inv.id },
      },
    });
    // Retrying returns the same payment (idempotent).
    const retry = await request(h.app).post(`/v1/me/invoices/${inv.id}/pay`).set(w.owner.auth).expect(201);
    expect(retry.body.paymentId).toBe(pay.body.paymentId);

    const hook = await webhook(h, { type: 'payment.succeeded', paymentId: pay.body.paymentId, chargeId: 'ch_1' });
    expect(hook.body).toEqual({ received: true, result: 'processed' });
    const paid = await request(h.app).get(`/v1/me/invoices/${inv.id}`).set(w.owner.auth).expect(200);
    expect(paid.body).toMatchObject({ status: 'PAID', paymentMethod: 'CARD_ONLINE', canPayOnline: false });
    expect(await notifications(w.owner, 'INVOICE_PAID')).toHaveLength(1);

    // A replay changes nothing and notifies nobody again.
    await webhook(h, { type: 'payment.succeeded', paymentId: pay.body.paymentId, chargeId: 'ch_1' }).expect(200);
    expect(await notifications(w.owner, 'INVOICE_PAID')).toHaveLength(1);
    expect((await request(h.app).post(`/v1/me/invoices/${inv.id}/pay`).set(w.owner.auth)).status).toBe(409);
  });

  it('completes the payment with test-pay when no real provider is configured', async () => {
    const { w, exam } = await billingWorld();
    const inv = await issuedInvoice(w, [{ priceItemId: exam.id }]);
    expect((await request(h.app).post(`/v1/me/invoices/${inv.id}/test-pay`).set(w.owner.auth)).status).toBe(409);
    await request(h.app).post(`/v1/me/invoices/${inv.id}/pay`).set(w.owner.auth).expect(201);
    const paid = await request(h.app).post(`/v1/me/invoices/${inv.id}/test-pay`).set(w.owner.auth).expect(200);
    expect(paid.body).toMatchObject({ status: 'PAID', paymentMethod: 'CARD_ONLINE' });
  });

  it('refuses online payment when the clinic takes payment at the desk only', async () => {
    const { w, exam } = await billingWorld();
    await request(h.app)
      .put(`/v1/clinics/${w.clinicA}/billing`)
      .set(w.clinicAdminA.auth)
      .send({ onlinePayments: false })
      .expect(200);
    const inv = await issuedInvoice(w, [{ priceItemId: exam.id }]);
    const full = await request(h.app).get(`/v1/me/invoices/${inv.id}`).set(w.owner.auth).expect(200);
    expect(full.body.canPayOnline).toBe(false);
    expect((await request(h.app).post(`/v1/me/invoices/${inv.id}/pay`).set(w.owner.auth)).status).toBe(409);
  });
});

describe('automation', () => {
  it('opens a draft for a recorded visit with EXAM and matching vaccine lines', async () => {
    const { w, exam, rabies } = await billingWorld();
    await giveConsent(h, w.owner);
    await grant(h, w, w.clinicA);
    const visit = await createVisit(h, w.vetA, w.petId, w.clinicA, {
      vaccinations: [
        { vaccineCode: 'RABIES', administeredAt: new Date(Date.now() - 3600_000).toISOString() },
        { vaccineCode: 'LEPTO', administeredAt: new Date(Date.now() - 3600_000).toISOString() }, // not priced
      ],
    });
    const list = await request(h.app).get(`/v1/clinics/${w.clinicA}/invoices`).set(w.clinicAdminA.auth).expect(200);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0]).toMatchObject({
      status: 'DRAFT',
      visitId: visit.id,
      petId: w.petId,
      ownerId: w.owner.id,
    });
    const full = await request(h.app)
      .get(`/v1/clinics/${w.clinicA}/invoices/${list.body.items[0].id}`)
      .set(w.vetA.auth)
      .expect(200);
    expect(full.body.lines.map((l: { priceItemId: string }) => l.priceItemId)).toEqual([exam.id, rabies.id]);
    expect(full.body.totalAgorot).toBe(37_000);

    // Switched off: the visit still goes through, no draft.
    await request(h.app)
      .put(`/v1/clinics/${w.clinicA}/billing`)
      .set(w.clinicAdminA.auth)
      .send({ autoDraftOnVisit: false })
      .expect(200);
    await createVisit(h, w.vetA, w.petId, w.clinicA);
    const after = await request(h.app).get(`/v1/clinics/${w.clinicA}/invoices`).set(w.vetA.auth).expect(200);
    expect(after.body.items).toHaveLength(1);
  });

  it('opens an empty draft when nothing on the visit is priced', async () => {
    const w = await recordsWorld(h);
    await giveConsent(h, w.owner);
    await grant(h, w, w.clinicA);
    await createVisit(h, w.vetA, w.petId, w.clinicA);
    const list = await request(h.app).get(`/v1/clinics/${w.clinicA}/invoices`).set(w.vetA.auth).expect(200);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0]).toMatchObject({ status: 'DRAFT', totalAgorot: 0 });
  });

  it('reminds owners of overdue invoices once a week', async () => {
    const { w, exam } = await billingWorld();
    const overdue = await issuedInvoice(w, [{ priceItemId: exam.id }], { dueAt: '2024-01-01' });
    await issuedInvoice(w, [{ priceItemId: exam.id }]); // due in two weeks
    expect(await remindUnpaidInvoices(h.deps)).toEqual({ reminded: 1 });
    expect(await remindUnpaidInvoices(h.deps)).toEqual({ reminded: 0 });
    const notes = await notifications(w.owner, 'INVOICE_REMINDER');
    expect(notes).toHaveLength(1);
    expect(notes[0]!.data).toMatchObject({ invoiceId: overdue.id });
    const row = await h.deps.db.invoice.findUniqueOrThrow({ where: { id: overdue.id } });
    expect(row.remindedAt).not.toBeNull();
    // A week later it reminds again.
    expect(await remindUnpaidInvoices(h.deps, new Date(Date.now() + 8 * 86_400_000))).toEqual({ reminded: 1 });
  });
});

describe('printable invoice', () => {
  it('renders the number, the clinic header and escapes user text; direction follows the language', async () => {
    const { w, exam } = await billingWorld();
    await request(h.app)
      .put(`/v1/clinics/${w.clinicA}/billing`)
      .set(w.clinicAdminA.auth)
      .send({ legalName: 'מרפאה 1 בע״מ', taxId: '515555555', footerNote: 'תודה & להתראות' })
      .expect(200);
    const inv = await issuedInvoice(w, [
      { priceItemId: exam.id },
      { description: '<script>alert(1)</script>', quantity: 1, unitPriceAgorot: 1_000 },
    ]);

    const he = await request(h.app)
      .get(`/v1/clinics/${w.clinicA}/invoices/${inv.id}/html`)
      .set(w.vetA.auth)
      .set('Accept-Language', 'he')
      .expect(200);
    expect(he.headers['content-type']).toMatch(/text\/html/);
    expect(he.text).toContain('dir="rtl"');
    expect(he.text).toContain('חשבונית מס');
    expect(he.text).toContain('INV-1');
    expect(he.text).toContain('515555555');
    expect(he.text).toContain('תודה &amp; להתראות');
    expect(he.text).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(he.text).not.toContain('<script>');
    expect(he.text).toContain('הופק באמצעות PetAuto');
    expect(he.text).not.toContain('קבלה');

    await request(h.app)
      .post(`/v1/clinics/${w.clinicA}/invoices/${inv.id}/payments`)
      .set(w.vetA.auth)
      .send({ method: 'BANK_TRANSFER' })
      .expect(200);
    const en = await request(h.app)
      .get(`/v1/me/invoices/${inv.id}/html`)
      .set(w.owner.auth)
      .set('Accept-Language', 'en')
      .expect(200);
    expect(en.text).toContain('dir="ltr"');
    expect(en.text).toContain('Tax invoice / Receipt');
    expect(en.text).toContain('Bank transfer');
    expect(en.text).toContain('Issued through PetAuto');
    const ar = await request(h.app)
      .get(`/v1/me/invoices/${inv.id}/html`)
      .set(w.owner.auth)
      .set('Accept-Language', 'ar')
      .expect(200);
    expect(ar.text).toContain('dir="rtl"');
    expect(ar.text).toContain('إيصال');
  });
});

describe('isolation between clinics', () => {
  it('staff of another clinic get 403 on the clinic routes and 404 on its invoices', async () => {
    const { w, exam } = await billingWorld();
    const inv = await issuedInvoice(w, [{ priceItemId: exam.id }]);
    expect((await request(h.app).get(`/v1/clinics/${w.clinicA}/invoices`).set(w.vetB.auth)).status).toBe(403);
    expect((await request(h.app).get(`/v1/clinics/${w.clinicA}/invoices/${inv.id}`).set(w.vetB.auth)).status).toBe(403);
    expect((await request(h.app).get(`/v1/clinics/${w.clinicB}/invoices/${inv.id}`).set(w.vetB.auth)).status).toBe(404);
    const issue = await request(h.app).post(`/v1/clinics/${w.clinicB}/invoices/${inv.id}/issue`).set(w.vetB.auth);
    expect(issue.status).toBe(404);
    const pay = await request(h.app)
      .post(`/v1/clinics/${w.clinicA}/invoices/${inv.id}/payments`)
      .set(w.owner.auth)
      .send({ method: 'CASH' });
    expect(pay.status).toBe(403);
    // A vet can't bill another clinic's visit.
    await giveConsent(h, w.owner);
    await grant(h, w, w.clinicB);
    const visit = await createVisit(h, w.vetB, w.petId, w.clinicB);
    const cross = await draft(w, { lines: [{ priceItemId: exam.id }], visitId: visit.id });
    expect(cross.status).toBe(400);
  });
});
