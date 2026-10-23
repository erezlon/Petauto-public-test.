import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { localTimeIn } from '../../src/lib/time.js';
import { remindAppointments } from '../../src/modules/appointments/jobs.js';
import { instantOf, slotsOn } from '../../src/modules/appointments/service.js';
import { registerUser, useHarness, type TestUser } from '../helpers/harness.js';
import { shelter } from '../helpers/membership.js';
import { createVisit, giveConsent, grant, recordsWorld, type RecordsWorld } from '../helpers/records.js';
import { verified } from '../helpers/rewards.js';

const h = useHarness();

const TZ = 'Asia/Jerusalem';
const DAY_MS = 86_400_000;
const localDate = (daysAhead: number) => localTimeIn(new Date(Date.now() + daysAhead * DAY_MS), TZ).date;

interface Slot {
  startsAt: string;
  endsAt: string;
  available: boolean;
}

/** Owner with a pet shared with clinic A; clinic A open 09:00–12:00 on the day after tomorrow only. */
async function world(over: { hours?: { dayOfWeek: number; opensAt: string; closesAt: string }[] } = {}) {
  const w = await recordsWorld(h);
  await giveConsent(h, w.owner);
  await grant(h, w, w.clinicA, true);
  const date = localDate(2);
  const dayOfWeek = new Date(`${date}T00:00:00Z`).getUTCDay();
  await request(h.app)
    .put(`/v1/clinics/${w.clinicA}/hours`)
    .set(w.admin.auth)
    .send({ hours: over.hours ?? [{ dayOfWeek, opensAt: '09:00', closesAt: '12:00' }] })
    .expect(200);
  return { w, date };
}

const availability = (w: RecordsWorld, date: string, as: TestUser = w.owner, clinicId = w.clinicA) =>
  request(h.app).get(`/v1/clinics/${clinicId}/availability`).query({ date }).set(as.auth);

async function firstFree(w: RecordsWorld, date: string, skip = 0): Promise<Slot> {
  const res = await availability(w, date).expect(200);
  const free = (res.body.slots as Slot[]).filter((s) => s.available);
  if (!free[skip]) throw new Error('no free slot');
  return free[skip];
}

const book = (w: RecordsWorld, body: Record<string, unknown>, as: TestUser = w.owner) =>
  request(h.app)
    .post('/v1/appointments')
    .set(as.auth)
    .send({ clinicId: w.clinicA, petId: w.petId, ...body });

const notifications = (user: TestUser, type: string) =>
  h.deps.db.notification.findMany({ where: { userId: user.id, type }, orderBy: { id: 'asc' } });

describe('availability', () => {
  it('follows the clinic hours and slot length, hides taken slots, and stays within 14 days', async () => {
    const { w, date } = await world();
    const res = await availability(w, date).expect(200);
    expect(res.body).toMatchObject({ date, timeZone: TZ, slotMinutes: 20, onlineBooking: true });
    const slots = res.body.slots as Slot[];
    expect(slots).toHaveLength(9); // 09:00–12:00 in 20-minute steps
    expect(localTimeIn(new Date(slots[0]!.startsAt), TZ).time).toBe('09:00');
    expect(localTimeIn(new Date(slots.at(-1)!.endsAt), TZ).time).toBe('12:00');
    expect(slots.every((s) => s.available)).toBe(true);

    // A closed day has no slots; 24h clinics book 08:00–20:00.
    const closed = await availability(w, localDate(3)).expect(200);
    expect(closed.body.slots).toEqual([]);
    await request(h.app).patch(`/v1/clinics/${w.clinicA}`).set(w.admin.auth).send({ is24h: true }).expect(200);
    const allDay = await availability(w, localDate(3)).expect(200);
    expect(allDay.body.slots).toHaveLength(36);
    expect(localTimeIn(new Date(allDay.body.slots[0].startsAt), TZ).time).toBe('08:00');
    await request(h.app).patch(`/v1/clinics/${w.clinicA}`).set(w.admin.auth).send({ is24h: false }).expect(200);

    // Booking a slot takes it out of the grid.
    await book(w, { startsAt: slots[1]!.startsAt }).expect(201);
    const after = await availability(w, date).expect(200);
    expect((after.body.slots as Slot[]).filter((s) => !s.available).map((s) => s.startsAt)).toEqual([
      slots[1]!.startsAt,
    ]);

    // Range and visibility.
    expect((await availability(w, localDate(15))).status).toBe(400);
    expect((await availability(w, localDate(-1))).status).toBe(400);
    expect((await availability(w, date, w.vetB)).status).toBe(200); // any logged-in user
    expect((await availability(w, date, w.owner, '00000000-0000-7000-8000-000000000000')).status).toBe(404);
    await h.deps.db.clinic.update({ where: { id: w.clinicA }, data: { status: 'INACTIVE' } });
    expect((await availability(w, date)).status).toBe(404);
  });

  it('computes slots in the clinic time zone across DST', () => {
    // Israel moves clocks on 2026-03-27; 09:00 local is 07:00Z before and 06:00Z after.
    expect(instantOf('2026-03-26', '09:00', TZ).toISOString()).toBe('2026-03-26T07:00:00.000Z');
    expect(instantOf('2026-03-28', '09:00', TZ).toISOString()).toBe('2026-03-28T06:00:00.000Z');
    const slots = slotsOn(
      { is24h: false, weekly: [{ dayOfWeek: 6, opensAt: '22:00', closesAt: '24:00' }], special: [] },
      '2026-03-28',
      TZ,
      30,
    );
    expect(slots).toHaveLength(4);
    expect(slots.at(-1)!.endsAt.toISOString()).toBe('2026-03-28T21:00:00.000Z');
  });
});

describe('booking by owners', () => {
  it('requests a slot, notifies the staff, and the clinic confirms (owner notified)', async () => {
    const { w, date } = await world();
    const slot = await firstFree(w, date);
    const created = await book(w, { startsAt: slot.startsAt, reason: 'חיסון שנתי' }).expect(201);
    expect(created.body).toMatchObject({
      clinicId: w.clinicA,
      petId: w.petId,
      pet: { name: 'רקס', species: 'DOG' },
      owner: { id: w.owner.id },
      vet: null,
      bookedById: w.owner.id,
      bookedByStaff: false,
      startsAt: slot.startsAt,
      endsAt: slot.endsAt,
      reason: 'חיסון שנתי',
      status: 'REQUESTED',
      visitId: null,
    });
    const toVet = await notifications(w.vetA, 'APPOINTMENT_REQUESTED');
    const toAdmin = await notifications(w.clinicAdminA, 'APPOINTMENT_REQUESTED');
    expect(toVet).toHaveLength(1);
    expect(toAdmin).toHaveLength(1);
    expect(toVet[0]!.data).toMatchObject({ appointmentId: created.body.id, petName: 'רקס', startsAt: slot.startsAt });
    expect(await notifications(w.vetB, 'APPOINTMENT_REQUESTED')).toHaveLength(0);

    // The owner sees it; staff of the clinic see it on the agenda for that day.
    const mine = await request(h.app).get('/v1/me/appointments').set(w.owner.auth).expect(200);
    expect(mine.body.items.map((a: { id: string }) => a.id)).toEqual([created.body.id]);
    await request(h.app).get(`/v1/me/appointments/${created.body.id}`).set(w.owner.auth).expect(200);
    const agenda = await request(h.app)
      .get(`/v1/clinics/${w.clinicA}/appointments`)
      .query({ date })
      .set(w.clinicAdminA.auth)
      .expect(200);
    expect(agenda.body.items).toHaveLength(1);
    expect(agenda.body.items[0]).toMatchObject({ owner: { firstName: 'דנה', lastName: 'Cohen' }, status: 'REQUESTED' });
    const requested = await request(h.app)
      .get(`/v1/clinics/${w.clinicA}/appointments`)
      .query({ from: date, to: date, status: 'CONFIRMED' })
      .set(w.vetA.auth)
      .expect(200);
    expect(requested.body.items).toEqual([]);

    const confirmed = await request(h.app)
      .post(`/v1/clinics/${w.clinicA}/appointments/${created.body.id}/confirm`)
      .set(w.vetA.auth)
      .expect(200);
    expect(confirmed.body).toMatchObject({ status: 'CONFIRMED', vet: { id: w.vetA.id } });
    expect(await notifications(w.owner, 'APPOINTMENT_CONFIRMED')).toHaveLength(1);
    // Confirming twice is a conflict.
    expect(
      (await request(h.app).post(`/v1/clinics/${w.clinicA}/appointments/${created.body.id}/confirm`).set(w.vetA.auth))
        .status,
    ).toBe(409);

    const audit = await h.deps.db.auditLog.findMany({ where: { resourceType: 'APPOINTMENT' }, orderBy: { id: 'asc' } });
    expect(audit.map((a) => a.action)).toEqual(['BOOK', 'CONFIRM']);
  });

  it('rejects double booking, past or off-grid times, other people’s pets, and far-away dates', async () => {
    const { w, date } = await world();
    const slot = await firstFree(w, date);
    await book(w, { startsAt: slot.startsAt }).expect(201);
    const twice = await book(w, { startsAt: slot.startsAt });
    expect(twice.status).toBe(409);

    const past = await book(w, { startsAt: new Date(Date.now() - 3_600_000).toISOString() });
    expect(past.status).toBe(400);
    const offGrid = await book(w, { startsAt: new Date(new Date(slot.startsAt).getTime() + 5 * 60_000).toISOString() });
    expect(offGrid.status).toBe(400);
    const closedDay = await book(w, { startsAt: new Date(new Date(slot.startsAt).getTime() + DAY_MS).toISOString() });
    expect(closedDay.status).toBe(400);
    const farAway = await book(w, {
      startsAt: new Date(new Date(slot.startsAt).getTime() + 70 * DAY_MS).toISOString(),
    });
    expect(farAway.status).toBe(400);

    // Not my pet: same answer as "no such pet".
    const stranger = await book(w, { startsAt: slot.endsAt }, w.vetB);
    expect(stranger.status).toBe(404);
    const longReason = await book(w, { startsAt: slot.endsAt, reason: 'x'.repeat(201) });
    expect(longReason.status).toBe(400);
  });

  it('lets the owner cancel up to two hours before; the clinic is notified', async () => {
    const { w, date } = await world();
    const slot = await firstFree(w, date);
    const a = await book(w, { startsAt: slot.startsAt }).expect(201);
    // Another owner can't touch it.
    const other = await recordsWorld(h);
    expect(
      (await request(h.app).post(`/v1/me/appointments/${a.body.id}/cancel`).set(other.owner.auth).send({})).status,
    ).toBe(404);

    const cancelled = await request(h.app)
      .post(`/v1/me/appointments/${a.body.id}/cancel`)
      .set(w.owner.auth)
      .send({ reason: 'לא נוכל להגיע' })
      .expect(200);
    expect(cancelled.body).toMatchObject({ status: 'CANCELLED', cancelReason: 'לא נוכל להגיע' });
    expect(await notifications(w.vetA, 'APPOINTMENT_CANCELLED')).toHaveLength(1);
    // The slot is free again.
    expect((await firstFree(w, date)).startsAt).toBe(slot.startsAt);

    // Too late: starts in an hour.
    const soon = await book(w, { startsAt: slot.startsAt }).expect(201);
    await h.deps.db.appointment.update({
      where: { id: soon.body.id },
      data: { startsAt: new Date(Date.now() + 3_600_000), endsAt: new Date(Date.now() + 2 * 3_600_000) },
    });
    const late = await request(h.app).post(`/v1/me/appointments/${soon.body.id}/cancel`).set(w.owner.auth).send({});
    expect(late.status).toBe(409);
  });

  it('needs the clinic to take online bookings; staff can still book at the desk', async () => {
    const { w, date } = await world();
    const patched = await request(h.app)
      .patch(`/v1/clinics/${w.clinicA}`)
      .set(w.clinicAdminA.auth)
      .send({ onlineBooking: false, slotMinutes: 30 })
      .expect(200);
    expect(patched.body).toMatchObject({ onlineBooking: false, slotMinutes: 30 });
    const shown = await request(h.app).get(`/v1/clinics/${w.clinicA}`).expect(200);
    expect(shown.body).toMatchObject({ onlineBooking: false, slotMinutes: 30 });
    expect(
      (await request(h.app).patch(`/v1/clinics/${w.clinicA}`).set(w.clinicAdminA.auth).send({ slotMinutes: 5 })).status,
    ).toBe(400);

    const grid = await availability(w, date).expect(200);
    expect(grid.body).toMatchObject({ onlineBooking: false, slotMinutes: 30 });
    expect(grid.body.slots).toHaveLength(6);
    const slot = grid.body.slots[0] as Slot;
    const byOwner = await book(w, { startsAt: slot.startsAt });
    expect(byOwner.status).toBe(409);

    const byStaff = await request(h.app)
      .post(`/v1/clinics/${w.clinicA}/appointments`)
      .set(w.clinicAdminA.auth)
      .send({ petId: w.petId, startsAt: slot.startsAt, reason: 'Desk booking' })
      .expect(201);
    expect(byStaff.body).toMatchObject({ status: 'CONFIRMED', bookedById: w.clinicAdminA.id, bookedByStaff: true });
    expect(byStaff.body.endsAt).toBe(slot.endsAt);
  });
});

describe('booking by clinic staff', () => {
  it('confirms at once for a patient of the clinic and notifies the owner; others get 403/404', async () => {
    const { w, date } = await world();
    const slot = await firstFree(w, date);
    const a = await request(h.app)
      .post(`/v1/clinics/${w.clinicA}/appointments`)
      .set(w.vetA.auth)
      .send({ petId: w.petId, startsAt: slot.startsAt })
      .expect(201);
    expect(a.body).toMatchObject({ status: 'CONFIRMED', vet: { id: w.vetA.id }, bookedByStaff: true });
    expect(await notifications(w.owner, 'APPOINTMENT_CONFIRMED')).toHaveLength(1);
    expect(await notifications(w.vetA, 'APPOINTMENT_REQUESTED')).toHaveLength(0);

    // The same vet booking through the owner endpoint is still a staff booking.
    const next = await firstFree(w, date);
    const viaGeneric = await book(w, { startsAt: next.startsAt }, w.vetA).expect(201);
    expect(viaGeneric.body.status).toBe('CONFIRMED');

    // Staff of another clinic: forbidden on clinic routes, and the pet is not their patient.
    const foreignList = await request(h.app).get(`/v1/clinics/${w.clinicA}/appointments`).set(w.vetB.auth);
    expect(foreignList.status).toBe(403);
    const foreignConfirm = await request(h.app)
      .post(`/v1/clinics/${w.clinicA}/appointments/${a.body.id}/confirm`)
      .set(w.vetB.auth);
    expect(foreignConfirm.status).toBe(403);
    const notPatient = await request(h.app)
      .post(`/v1/clinics/${w.clinicB}/appointments`)
      .set(w.vetB.auth)
      .send({ petId: w.petId, startsAt: slot.startsAt });
    expect(notPatient.status).toBe(404);
    const ownerOnClinicRoute = await request(h.app).get(`/v1/clinics/${w.clinicA}/appointments`).set(w.owner.auth);
    expect(ownerOnClinicRoute.status).toBe(403);
    // An appointment of clinic A is not found under clinic B, even for B's staff.
    const wrongClinic = await request(h.app)
      .post(`/v1/clinics/${w.clinicB}/appointments/${a.body.id}/cancel`)
      .set(w.vetB.auth)
      .send({ reason: 'x' });
    expect(wrongClinic.status).toBe(404);
    for (const action of ['no-show', 'complete']) {
      const res = await request(h.app)
        .post(`/v1/clinics/${w.clinicB}/appointments/${a.body.id}/${action}`)
        .set(w.vetB.auth)
        .send({ visitId: a.body.id });
      expect(res.status, action).toBe(404);
    }
    // Another owner never sees it, and a platform admin is not clinic staff.
    const stranger = await registerUser(h);
    expect((await request(h.app).get(`/v1/me/appointments/${a.body.id}`).set(stranger.auth)).status).toBe(404);
    expect((await request(h.app).get(`/v1/me/appointments`).set(stranger.auth)).body.items).toEqual([]);
    expect((await request(h.app).get(`/v1/clinics/${w.clinicA}/appointments`).set(w.admin.auth)).status).toBe(403);
  });

  it('needs an active grant: a revoked share stops desk bookings; staff booking their own pet are owners', async () => {
    const { w, date } = await world();
    const slot = await firstFree(w, date);
    const grants = await request(h.app).get(`/v1/pets/${w.petId}/access-grants`).set(w.owner.auth).expect(200);
    const grantId = grants.body.items[0].id as string;
    await request(h.app).delete(`/v1/pets/${w.petId}/access-grants/${grantId}`).set(w.owner.auth).expect(204);
    const revoked = await request(h.app)
      .post(`/v1/clinics/${w.clinicA}/appointments`)
      .set(w.vetA.auth)
      .send({ petId: w.petId, startsAt: slot.startsAt });
    expect(revoked.status).toBe(404);

    // The vet's own pet, not shared with the clinic: booked as its owner (requested, desk notified).
    await giveConsent(h, w.vetA);
    const own = await request(h.app)
      .post('/v1/pets')
      .set(w.vetA.auth)
      .send({ name: 'פיסטוק', species: 'CAT' })
      .expect(201);
    const asOwner = await book(w, { petId: own.body.id, startsAt: slot.startsAt }, w.vetA).expect(201);
    expect(asOwner.body).toMatchObject({
      status: 'REQUESTED',
      bookedByStaff: false,
      owner: { id: w.vetA.id },
      pet: { name: 'פיסטוק' },
    });
    expect(await notifications(w.clinicAdminA, 'APPOINTMENT_REQUESTED')).toHaveLength(1);
    expect(await notifications(w.vetA, 'APPOINTMENT_REQUESTED')).toHaveLength(0);
  });

  it('books a pet held by an organization: no owner, the organization admins are notified', async () => {
    const { w, date } = await world();
    const orgAdmin = await verified(h);
    const { orgId, petId } = await shelter(h, w.admin, orgAdmin);
    await giveConsent(h, orgAdmin);
    await request(h.app)
      .post(`/v1/pets/${petId}/access-grants`)
      .set(orgAdmin.auth)
      .send({ clinicId: w.clinicA, canWrite: true })
      .expect(201);
    const slot = await firstFree(w, date);
    const a = await request(h.app)
      .post(`/v1/clinics/${w.clinicA}/appointments`)
      .set(w.vetA.auth)
      .send({ petId, startsAt: slot.startsAt })
      .expect(201);
    expect(a.body).toMatchObject({ status: 'CONFIRMED', owner: null, bookedByStaff: true, pet: { id: petId } });
    expect(await notifications(orgAdmin, 'APPOINTMENT_CONFIRMED')).toHaveLength(1);
    expect(await notifications(w.vetA, 'APPOINTMENT_CONFIRMED')).toHaveLength(0);

    // The organization sees and cancels it as the custodian; the booking vet is not its owner.
    const mine = await request(h.app).get('/v1/me/appointments').set(orgAdmin.auth).expect(200);
    expect(mine.body.items.map((x: { id: string }) => x.id)).toEqual([a.body.id]);
    expect((await request(h.app).get(`/v1/me/appointments/${a.body.id}`).set(w.vetA.auth)).status).toBe(404);
    await request(h.app).post(`/v1/me/appointments/${a.body.id}/cancel`).set(orgAdmin.auth).send({}).expect(200);
    expect(await notifications(w.vetA, 'APPOINTMENT_CANCELLED')).toHaveLength(1);

    // Org staff may also request online; a reminder goes to the organization.
    const next = await firstFree(w, date);
    const online = await request(h.app)
      .post('/v1/appointments')
      .set(orgAdmin.auth)
      .send({ clinicId: w.clinicA, petId, startsAt: next.startsAt })
      .expect(201);
    expect(online.body).toMatchObject({ status: 'REQUESTED', owner: null, bookedByStaff: false });
    await request(h.app)
      .post(`/v1/clinics/${w.clinicA}/appointments/${online.body.id}/confirm`)
      .set(w.vetA.auth)
      .expect(200);
    const startsAt = new Date(next.startsAt);
    const { reminded } = await remindAppointments(h.deps, new Date(startsAt.getTime() - 24 * 3_600_000));
    expect(reminded).toBe(1);
    expect(await notifications(orgAdmin, 'APPOINTMENT_REMINDER')).toHaveLength(1);
    expect(orgId).toBeTruthy();
  });

  it('cancels with a reason (owner notified), marks no-shows after the start, and completes with a visit', async () => {
    const { w, date } = await world();
    const first = await firstFree(w, date);
    const toCancel = await book(w, { startsAt: first.startsAt }).expect(201);
    const cancelled = await request(h.app)
      .post(`/v1/clinics/${w.clinicA}/appointments/${toCancel.body.id}/cancel`)
      .set(w.clinicAdminA.auth)
      .send({ reason: 'הרופא חולה' })
      .expect(200);
    expect(cancelled.body).toMatchObject({ status: 'CANCELLED', cancelReason: 'הרופא חולה' });
    expect(await notifications(w.owner, 'APPOINTMENT_CANCELLED')).toHaveLength(1);
    expect(
      (
        await request(h.app)
          .post(`/v1/clinics/${w.clinicA}/appointments/${toCancel.body.id}/cancel`)
          .set(w.clinicAdminA.auth)
          .send({ reason: 'again' })
      ).status,
    ).toBe(409);

    // No-show: only once the start has passed.
    const second = await firstFree(w, date);
    const missed = await book(w, { startsAt: second.startsAt }).expect(201);
    const early = await request(h.app)
      .post(`/v1/clinics/${w.clinicA}/appointments/${missed.body.id}/no-show`)
      .set(w.vetA.auth);
    expect(early.status).toBe(409);
    await h.deps.db.appointment.update({
      where: { id: missed.body.id },
      data: { startsAt: new Date(Date.now() - 3_600_000), endsAt: new Date(Date.now() - 2_400_000) },
    });
    const noShow = await request(h.app)
      .post(`/v1/clinics/${w.clinicA}/appointments/${missed.body.id}/no-show`)
      .set(w.vetA.auth)
      .expect(200);
    expect(noShow.body.status).toBe('NO_SHOW');

    // Complete: the visit must be this clinic's, for this pet.
    const third = await firstFree(w, date);
    const kept = await request(h.app)
      .post(`/v1/clinics/${w.clinicA}/appointments`)
      .set(w.vetA.auth)
      .send({ petId: w.petId, startsAt: third.startsAt })
      .expect(201);
    // The desk checks the patient in: the slot stays held, and a checked-in patient is never a no-show.
    const arrived = await request(h.app)
      .post(`/v1/clinics/${w.clinicA}/appointments/${kept.body.id}/arrive`)
      .set(w.clinicAdminA.auth)
      .expect(200);
    expect(arrived.body.status).toBe('ARRIVED');
    expect((await availability(w, date)).body.slots.find((s: Slot) => s.startsAt === third.startsAt).available).toBe(
      false,
    );
    const noShowArrived = await request(h.app)
      .post(`/v1/clinics/${w.clinicA}/appointments/${kept.body.id}/no-show`)
      .set(w.vetA.auth);
    expect(noShowArrived.status).toBe(409);
    expect(
      (await request(h.app).post(`/v1/clinics/${w.clinicA}/appointments/${kept.body.id}/arrive`).set(w.vetA.auth))
        .status,
    ).toBe(409);
    const visit = await createVisit(h, w.vetA, w.petId, w.clinicA);
    // Another clinic's visit for the same pet does not count.
    await grant(h, w, w.clinicB, true);
    const otherVisit = await createVisit(h, w.vetB, w.petId, w.clinicB);
    const wrongVisit = await request(h.app)
      .post(`/v1/clinics/${w.clinicA}/appointments/${kept.body.id}/complete`)
      .set(w.vetA.auth)
      .send({ visitId: otherVisit.id });
    expect(wrongVisit.status).toBe(400);
    const completed = await request(h.app)
      .post(`/v1/clinics/${w.clinicA}/appointments/${kept.body.id}/complete`)
      .set(w.vetA.auth)
      .send({ visitId: visit.id })
      .expect(200);
    expect(completed.body).toMatchObject({ status: 'COMPLETED', visitId: visit.id });
    // A visit belongs to one appointment.
    const fourth = await firstFree(w, date);
    const another = await book(w, { startsAt: fourth.startsAt }).expect(201);
    const reuse = await request(h.app)
      .post(`/v1/clinics/${w.clinicA}/appointments/${another.body.id}/complete`)
      .set(w.vetA.auth)
      .send({ visitId: visit.id });
    expect(reuse.status).toBe(409);
  });
});

describe('appointment reminders', () => {
  it('reminds the owner of a confirmed appointment the day before, once', async () => {
    const { w, date } = await world();
    const slot = await firstFree(w, date);
    const confirmed = await request(h.app)
      .post(`/v1/clinics/${w.clinicA}/appointments`)
      .set(w.vetA.auth)
      .send({ petId: w.petId, startsAt: slot.startsAt })
      .expect(201);
    const requested = await book(w, { startsAt: slot.endsAt }).expect(201); // REQUESTED: no reminder
    const startsAt = new Date(slot.startsAt);

    // Too early (30 hours before), then within the window, then again.
    expect(await remindAppointments(h.deps, new Date(startsAt.getTime() - 30 * 3_600_000))).toEqual({ reminded: 0 });
    expect(await remindAppointments(h.deps, new Date(startsAt.getTime() - 24 * 3_600_000))).toEqual({ reminded: 1 });
    expect(await remindAppointments(h.deps, new Date(startsAt.getTime() - 23 * 3_600_000))).toEqual({ reminded: 0 });
    const sent = await notifications(w.owner, 'APPOINTMENT_REMINDER');
    expect(sent).toHaveLength(1);
    expect(sent[0]!.data).toMatchObject({ appointmentId: confirmed.body.id, startsAt: slot.startsAt });
    const row = await h.deps.db.appointment.findUniqueOrThrow({ where: { id: requested.body.id } });
    expect(row.remindedAt).toBeNull();
  });
});
