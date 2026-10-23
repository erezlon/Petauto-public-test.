import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { newId } from '../../src/lib/ids.js';
import { localTimeIn } from '../../src/lib/time.js';
import { useHarness, registerUser, type TestUser } from '../helpers/harness.js';
import { createVisit, giveConsent, grant, recordsWorld, type RecordsWorld } from '../helpers/records.js';

const h = useHarness();

const DAY = 86_400_000;
// Task days are the clinic's (Asia/Jerusalem), which is already tomorrow late in the UTC evening.
const today = () => localTimeIn(new Date(), 'Asia/Jerusalem').date;
const daysFromToday = (n: number) => localTimeIn(new Date(Date.now() + n * DAY), 'Asia/Jerusalem').date;

/** Owner shares the pet with clinic A; vet A and clinic admin A are its staff. */
async function sharedWorld() {
  const w = await recordsWorld(h);
  await giveConsent(h, w.owner);
  await grant(h, w, w.clinicA);
  return w;
}

const notesUrl = (w: RecordsWorld, clinicId = w.clinicA) => `/v1/clinics/${clinicId}/pets/${w.petId}/notes`;

const notifications = async (user: TestUser) =>
  (await request(h.app).get('/v1/me/notifications').set(user.auth).expect(200)).body.items as {
    type: string;
    data: Record<string, unknown>;
  }[];

describe('clinic notes', () => {
  it('creates, lists, pins and soft-deletes notes, encrypted at rest', async () => {
    const w = await sharedWorld();
    const created = await request(h.app)
      .post(notesUrl(w))
      .set(w.vetA.auth)
      .send({ body: 'רגיש לפניצילין – לא לתת' })
      .expect(201);
    expect(created.body).toMatchObject({
      body: 'רגיש לפניצילין – לא לתת',
      pinned: false,
      author: { id: w.vetA.id, firstName: 'דנה' },
    });
    const second = await request(h.app).post(notesUrl(w)).set(w.clinicAdminA.auth).send({ body: 'שנייה' }).expect(201);

    // No plaintext in the database.
    const [raw] = await h.deps.db.$queryRaw<{ bodyEnc: Uint8Array }[]>`
      SELECT "bodyEnc" FROM "ClinicNote" WHERE id = ${created.body.id}::uuid`;
    expect(Buffer.from(raw!.bodyEnc).toString('latin1')).not.toContain('פניצילין');

    await request(h.app)
      .patch(`${notesUrl(w)}/${created.body.id}`)
      .set(w.vetA.auth)
      .send({ pinned: true })
      .expect(200);
    let list = await request(h.app).get(notesUrl(w)).set(w.clinicAdminA.auth).expect(200);
    expect(list.body.items.map((n: { id: string; pinned: boolean }) => [n.id, n.pinned])).toEqual([
      [created.body.id, true],
      [second.body.id, false],
    ]);

    await request(h.app)
      .delete(`${notesUrl(w)}/${second.body.id}`)
      .set(w.vetA.auth)
      .expect(204);
    list = await request(h.app).get(notesUrl(w)).set(w.vetA.auth).expect(200);
    expect(list.body.items).toHaveLength(1);
    expect(await h.deps.db.clinicNote.count({ where: { deletedAt: { not: null } } })).toBe(1);
    await request(h.app)
      .delete(`${notesUrl(w)}/${second.body.id}`)
      .set(w.vetA.auth)
      .expect(404);

    // Owners never see clinic notes; the owner route simply does not exist.
    expect((await request(h.app).get(notesUrl(w)).set(w.owner.auth)).status).toBe(403);
    expect(
      await h.deps.db.auditLog.count({ where: { resourceType: 'PET_RECORDS', reason: { contains: 'clinic note' } } }),
    ).toBeGreaterThanOrEqual(3);
  });

  it('refuses staff of another clinic and pets not shared with the clinic', async () => {
    const w = await sharedWorld();
    expect((await request(h.app).post(notesUrl(w)).set(w.vetB.auth).send({ body: 'x' })).status).toBe(403);
    // Clinic B is not staffed by vet A either; and the pet is not shared with B.
    expect((await request(h.app).get(notesUrl(w, w.clinicB)).set(w.vetB.auth)).status).toBe(403);
    await h.deps.db.clinicStaff.create({ data: { clinicId: w.clinicB, userId: w.vetA.id, role: 'VET' } });
    expect((await request(h.app).get(notesUrl(w, w.clinicB)).set(w.vetA.auth)).status).toBe(403);
    expect((await request(h.app).post(notesUrl(w)).set(w.vetA.auth).send({ body: '' })).status).toBe(400);
  });
});

describe('clinic tasks', () => {
  const url = (w: RecordsWorld) => `/v1/clinics/${w.clinicA}/tasks`;

  it('creates, filters, updates and deletes tasks; assignment notifies the assignee', async () => {
    const w = await sharedWorld();
    const overdue = await request(h.app)
      .post(url(w))
      .set(w.clinicAdminA.auth)
      .send({
        title: 'Call about results',
        kind: 'CALL',
        dueAt: daysFromToday(-2),
        petId: w.petId,
        assigneeId: w.vetA.id,
      })
      .expect(201);
    expect(overdue.body).toMatchObject({
      status: 'OPEN',
      dueAt: daysFromToday(-2),
      pet: { id: w.petId, name: 'רקס', species: 'DOG' },
      assignee: { id: w.vetA.id },
      createdBy: { id: w.clinicAdminA.id },
    });
    await request(h.app).post(url(w)).set(w.vetA.auth).send({ title: 'Today', dueAt: today() }).expect(201);
    await request(h.app).post(url(w)).set(w.vetA.auth).send({ title: 'Someday' }).expect(201);

    expect(await notifications(w.vetA)).toEqual([
      expect.objectContaining({
        type: 'TASK_ASSIGNED',
        data: expect.objectContaining({ taskId: overdue.body.id, title: 'Call about results' }),
      }),
    ]);
    // Self-assignment does not notify.
    await request(h.app).post(url(w)).set(w.vetA.auth).send({ title: 'Mine', assigneeId: w.vetA.id }).expect(201);
    expect(await notifications(w.vetA)).toHaveLength(1);

    const titles = async (query: Record<string, string>) =>
      (await request(h.app).get(url(w)).query(query).set(w.vetA.auth).expect(200)).body.items.map(
        (t: { title: string }) => t.title,
      );
    expect(await titles({})).toEqual(['Call about results', 'Today', 'Someday', 'Mine']);
    expect(await titles({ due: 'overdue' })).toEqual(['Call about results']);
    expect(await titles({ due: 'today' })).toEqual(['Today']);
    expect(await titles({ due: 'week' })).toEqual(['Today']);
    expect(await titles({ petId: w.petId })).toEqual(['Call about results']);
    expect(await titles({ assigneeId: w.vetA.id })).toEqual(['Call about results', 'Mine']);

    const done = await request(h.app)
      .patch(`${url(w)}/${overdue.body.id}`)
      .set(w.vetA.auth)
      .send({ status: 'DONE', title: 'Called' })
      .expect(200);
    expect(done.body).toMatchObject({ status: 'DONE', title: 'Called', doneAt: expect.any(String) });
    expect(await titles({ status: 'OPEN' })).toEqual(['Today', 'Someday', 'Mine']);
    expect(await titles({ status: 'DONE' })).toEqual(['Called']);

    // Reassigning notifies the new assignee.
    await request(h.app)
      .patch(`${url(w)}/${overdue.body.id}`)
      .set(w.vetA.auth)
      .send({ assigneeId: w.clinicAdminA.id })
      .expect(200);
    expect((await notifications(w.clinicAdminA)).map((n) => n.type)).toEqual(['TASK_ASSIGNED']);

    await request(h.app)
      .delete(`${url(w)}/${overdue.body.id}`)
      .set(w.clinicAdminA.auth)
      .expect(204);
    await request(h.app)
      .delete(`${url(w)}/${overdue.body.id}`)
      .set(w.clinicAdminA.auth)
      .expect(404);
  });

  it('validates assignees and pets, and keeps other clinics out', async () => {
    const w = await sharedWorld();
    const stranger = await registerUser(h);
    expect(
      (await request(h.app).post(url(w)).set(w.vetA.auth).send({ title: 'x', assigneeId: stranger.id })).status,
    ).toBe(400);
    expect((await request(h.app).post(url(w)).set(w.vetA.auth).send({ title: 'x', petId: newId() })).status).toBe(400);
    expect((await request(h.app).post(url(w)).set(w.vetB.auth).send({ title: 'x' })).status).toBe(403);
    expect((await request(h.app).get(url(w)).set(w.owner.auth)).status).toBe(403);
    expect((await request(h.app).get(`/v1/clinics/${newId()}/tasks`).set(w.vetA.auth)).status).toBe(404);
  });
});

describe('vaccine recalls', () => {
  it('lists overdue and upcoming vaccines, sends a recall once per 14 days', async () => {
    const w = await sharedWorld();
    const administered = new Date(Date.now() - 400 * DAY).toISOString();
    await createVisit(h, w.vetA, w.petId, w.clinicA, {
      visitedAt: administered,
      vaccinations: [
        {
          vaccineCode: 'RABIES',
          administeredAt: administered,
          nextDueAt: new Date(Date.now() - 35 * DAY).toISOString(),
        },
        {
          vaccineCode: 'DHPP',
          administeredAt: administered,
          nextDueAt: new Date(Date.now() + 200 * DAY).toISOString(),
        },
      ],
    });
    // A newer rabies record (from another clinic, shared history) supersedes the old due date.
    await grant(h, w, w.clinicB);
    const recent = new Date(Date.now() - 10 * DAY).toISOString();
    await createVisit(h, w.vetB, w.petId, w.clinicB, {
      visitedAt: recent,
      vaccinations: [
        { vaccineCode: 'RABIES', administeredAt: recent, nextDueAt: new Date(Date.now() + 10 * DAY).toISOString() },
      ],
    });

    const url = `/v1/clinics/${w.clinicA}/recalls`;
    const list = await request(h.app).get(url).set(w.vetA.auth).expect(200);
    expect(list.body.items).toEqual([
      expect.objectContaining({
        pet: expect.objectContaining({ id: w.petId, name: 'רקס' }),
        owner: expect.objectContaining({ id: w.owner.id, email: w.owner.email }),
        vaccineCode: 'RABIES',
        overdue: false,
        lastRecallAt: null,
      }),
    ]);
    expect((await request(h.app).get(url).query({ days: 5 }).set(w.vetA.auth).expect(200)).body.items).toHaveLength(0);
    expect((await request(h.app).get(url).query({ days: 365 }).set(w.vetA.auth).expect(200)).body.items).toHaveLength(
      2,
    );

    // Overdue shows too: push the DHPP due date into the past.
    await h.deps.db.vaccination.updateMany({
      where: { vaccineCode: 'DHPP' },
      data: { nextDueAt: new Date(Date.now() - DAY) },
    });
    const withOverdue = await request(h.app).get(url).set(w.vetA.auth).expect(200);
    expect(
      withOverdue.body.items.map((r: { vaccineCode: string; overdue: boolean }) => [r.vaccineCode, r.overdue]),
    ).toEqual([
      ['DHPP', true],
      ['RABIES', false],
    ]);

    const sent = await request(h.app)
      .post(url)
      .set(w.vetA.auth)
      .send({ petId: w.petId, vaccineCode: 'DHPP' })
      .expect(201);
    expect(sent.body).toMatchObject({ petId: w.petId, vaccineCode: 'DHPP', taskId: expect.any(String) });
    expect(await notifications(w.owner)).toContainEqual(
      expect.objectContaining({
        type: 'VACCINE_RECALL',
        data: expect.objectContaining({
          petId: w.petId,
          petName: 'רקס',
          vaccineCode: 'DHPP',
          nextDueAt: expect.any(String),
        }),
      }),
    );
    const task = await h.deps.db.clinicTask.findUniqueOrThrow({ where: { id: sent.body.taskId } });
    expect(task).toMatchObject({ kind: 'RECALL', status: 'DONE', title: 'Recall: DHPP', petId: w.petId });

    expect((await request(h.app).post(url).set(w.vetA.auth).send({ petId: w.petId, vaccineCode: 'DHPP' })).status).toBe(
      409,
    );
    const after = await request(h.app).get(url).set(w.vetA.auth).expect(200);
    expect(after.body.items.find((r: { vaccineCode: string }) => r.vaccineCode === 'DHPP').lastRecallAt).toEqual(
      expect.any(String),
    );
    expect(after.body.items.find((r: { vaccineCode: string }) => r.vaccineCode === 'RABIES').lastRecallAt).toBeNull();

    // Unknown vaccine for the pet, and other clinics' staff.
    expect(
      (await request(h.app).post(url).set(w.vetA.auth).send({ petId: w.petId, vaccineCode: 'LEPTO' })).status,
    ).toBe(404);
    expect((await request(h.app).get(url).set(w.owner.auth)).status).toBe(403);
  });
});

describe('patients list enrichment', () => {
  it('adds visit, vaccine, task and billing figures, searches and sorts', async () => {
    const w = await sharedWorld();
    const visit = await createVisit(h, w.vetA, w.petId, w.clinicA, {
      vaccinations: [
        {
          vaccineCode: 'RABIES',
          administeredAt: new Date(Date.now() - DAY).toISOString(),
          nextDueAt: new Date(Date.now() + 300 * DAY).toISOString(),
        },
      ],
    });
    await request(h.app)
      .post(`/v1/clinics/${w.clinicA}/tasks`)
      .set(w.vetA.auth)
      .send({ title: 'Weigh-in', petId: w.petId })
      .expect(201);
    await h.deps.db.invoice.createMany({
      data: [
        {
          id: newId(),
          clinicId: w.clinicA,
          petId: w.petId,
          ownerId: w.owner.id,
          status: 'ISSUED',
          totalAgorot: 12_000,
          createdById: w.vetA.id,
          issuedAt: new Date(),
        },
        {
          id: newId(),
          clinicId: w.clinicA,
          petId: w.petId,
          ownerId: w.owner.id,
          status: 'ISSUED',
          totalAgorot: 3_000,
          createdById: w.vetA.id,
          issuedAt: new Date(),
        },
        {
          id: newId(),
          clinicId: w.clinicA,
          petId: w.petId,
          ownerId: w.owner.id,
          status: 'PAID',
          totalAgorot: 50_000,
          createdById: w.vetA.id,
          paidAt: new Date(),
        },
      ],
    });
    // A second patient without any history.
    const other = await request(h.app).post('/v1/pets').set(w.owner.auth).send({ name: 'אבי', species: 'CAT' });
    await request(h.app)
      .post(`/v1/pets/${other.body.id}/access-grants`)
      .set(w.owner.auth)
      .send({ clinicId: w.clinicA, canWrite: true })
      .expect(201);

    const url = `/v1/clinics/${w.clinicA}/patients`;
    const list = await request(h.app).get(url).set(w.clinicAdminA.auth).expect(200);
    const rex = list.body.items.find((p: { petId: string }) => p.petId === w.petId);
    expect(rex).toMatchObject({
      lastVisitAt: visit.visitedAt,
      nextVaccineDueAt: expect.any(String),
      openTasks: 1,
      balanceDueAgorot: 15_000,
      owner: expect.objectContaining({ email: w.owner.email, phone: null }),
    });
    const cat = list.body.items.find((p: { petId: string }) => p.petId === other.body.id);
    expect(cat).toMatchObject({ lastVisitAt: null, nextVaccineDueAt: null, openTasks: 0, balanceDueAgorot: 0 });

    const names = async (query: Record<string, string>) =>
      (await request(h.app).get(url).query(query).set(w.vetA.auth).expect(200)).body.items.map(
        (p: { name: string }) => p.name,
      );
    expect(await names({ q: 'רקס' })).toEqual(['רקס']);
    expect(await names({ q: '376098100555555' })).toEqual(['רקס']);
    expect(await names({ q: 'nobody' })).toEqual([]);
    expect(await names({ sort: 'name' })).toEqual(['אבי', 'רקס']);
    expect(await names({ sort: 'lastVisit' })).toEqual(['רקס', 'אבי']);
    expect(await names({ sort: 'due' })).toEqual(['רקס', 'אבי']);
  });
});

describe('dashboards', () => {
  it('counts the clinic’s day after one visit and one task', async () => {
    const w = await sharedWorld();
    await createVisit(h, w.vetA, w.petId, w.clinicA, {
      visitedAt: new Date().toISOString(),
      vaccinations: [
        {
          vaccineCode: 'RABIES',
          administeredAt: new Date().toISOString(),
          nextDueAt: new Date(Date.now() + 5 * DAY).toISOString(),
        },
      ],
    });
    await request(h.app)
      .post(`/v1/clinics/${w.clinicA}/tasks`)
      .set(w.vetA.auth)
      .send({ title: 'Late', dueAt: daysFromToday(-1), petId: w.petId })
      .expect(201);
    await h.deps.db.invoice.create({
      data: {
        id: newId(),
        clinicId: w.clinicA,
        petId: w.petId,
        status: 'ISSUED',
        totalAgorot: 9_900,
        createdById: w.vetA.id,
        issuedAt: new Date(),
      },
    });
    const res = await request(h.app).get(`/v1/clinics/${w.clinicA}/dashboard`).set(w.clinicAdminA.auth).expect(200);
    expect(res.body).toMatchObject({
      visitsToday: 1,
      visitsThisMonth: 1,
      patients: 1,
      vaccinesDue30d: 1,
      openTasks: 1,
      overdueTasks: 1,
      unpaidInvoices: { count: 1, totalAgorot: 9_900 },
      revenueThisMonthAgorot: 0,
    });
    expect(res.body.recentVisits).toEqual([
      expect.objectContaining({ pet: { id: w.petId, name: 'רקס', species: 'DOG' }, reason: 'צולע ברגל אחורית ימין' }),
    ]);
    expect(res.body.upcomingTasks.map((t: { title: string }) => t.title)).toEqual(['Late']);
    expect(res.body.recallsDue).toHaveLength(1);
    expect((await request(h.app).get(`/v1/clinics/${w.clinicA}/dashboard`).set(w.vetB.auth)).status).toBe(403);
  });

  it('reports six months of activity in the clinic’s time zone, oldest first', async () => {
    const w = await sharedWorld();
    const localMonth = (d: Date) =>
      new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit' }).format(d);
    const shift = (month: string, delta: number) => {
      const [y, m] = month.split('-').map(Number) as [number, number];
      return new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 7);
    };
    const now = new Date();
    const thisMonth = localMonth(now);
    // Noon UTC on the 15th falls inside that calendar month in every time zone.
    const twoMonthsAgo = new Date(`${shift(thisMonth, -2)}-15T12:00:00Z`);
    await createVisit(h, w.vetA, w.petId, w.clinicA, { visitedAt: now.toISOString() });
    await createVisit(h, w.vetA, w.petId, w.clinicA, { visitedAt: twoMonthsAgo.toISOString() });
    const paid = (paidAt: Date, totalAgorot: number) => ({
      id: newId(),
      clinicId: w.clinicA,
      petId: w.petId,
      ownerId: w.owner.id,
      status: 'PAID' as const,
      totalAgorot,
      createdById: w.vetA.id,
      issuedAt: paidAt,
      paidAt,
    });
    await h.deps.db.invoice.createMany({
      // An unpaid invoice is not revenue.
      data: [paid(now, 50_000), paid(twoMonthsAgo, 20_000), { ...paid(now, 9_900), status: 'ISSUED', paidAt: null }],
    });

    const res = await request(h.app).get(`/v1/clinics/${w.clinicA}/dashboard`).set(w.clinicAdminA.auth).expect(200);
    const history = res.body.history as { month: string; visits: number; newPatients: number; revenueAgorot: number }[];
    expect(history).toHaveLength(6);
    expect(history.map((m) => m.month)).toEqual([-5, -4, -3, -2, -1, 0].map((d) => shift(thisMonth, d)));
    // The grant from sharedWorld() is this month's new patient.
    expect(history[5]).toEqual({ month: thisMonth, visits: 1, newPatients: 1, revenueAgorot: 50_000 });
    expect(history[3]).toEqual({ month: shift(thisMonth, -2), visits: 1, newPatients: 0, revenueAgorot: 20_000 });
    for (const i of [0, 1, 2, 4]) expect(history[i]).toMatchObject({ visits: 0, newPatients: 0, revenueAgorot: 0 });
    expect(res.body).toMatchObject({ visitsThisMonth: 1, revenueThisMonthAgorot: 50_000 });
  });

  it('admin dashboard: platform admins only, with counts', async () => {
    const w = await sharedWorld();
    await createVisit(h, w.vetA, w.petId, w.clinicA);
    const applicant = await registerUser(h);
    await h.deps.db.vetProfile.create({ data: { userId: applicant.id, licenseNumber: 'IL-WAIT', status: 'PENDING' } });
    expect((await request(h.app).get('/v1/admin/dashboard').set(w.vetA.auth)).status).toBe(403);
    const res = await request(h.app).get('/v1/admin/dashboard').set(w.admin.auth).expect(200);
    expect(res.body).toMatchObject({
      users: 6,
      newUsers7d: 6,
      pets: 1,
      clinics: { active: 2, total: 2 },
      vetsPendingReview: 1,
      reportsOpen: 0,
      visits7d: 1,
      invoicesIssuedThisMonth: 0,
      revenueThisMonthAgorot: 0,
      triageNotes7d: 0,
    });
  });
});
