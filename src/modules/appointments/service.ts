import type { z } from 'zod';
import type { Deps } from '../../deps.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { AppointmentStatus, ClinicRole } from '../../generated/prisma/enums.js';
import { violatedUniqueIndex } from '../../lib/db.js';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import type { LocalizedText } from '../../lib/i18n/index.js';
import { newId } from '../../lib/ids.js';
import type { RequestCtx } from '../../lib/request-ctx.js';
import { localTimeIn } from '../../lib/time.js';
import type { Actor } from '../../middleware/authenticate.js';
import { writeAudit, type AuditActorRole } from '../audit/writer.js';
import { type Interval, type Schedule } from '../clinics/hours.js';
import { notify, type NotificationType } from '../notifications/service.js';
import { custodianUserIds, custodySelect, isCustodian, verifiedOrgIdsOf } from '../pets/custody.js';
import { activeGrantWhere } from '../records/access.js';
import type { BookAppointmentBody, StaffBookAppointmentBody } from './schemas.js';

export type AppointmentsDeps = Pick<Deps, 'db' | 'mailer' | 'logger' | 'config'>;

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
/** How far ahead the availability grid goes. */
export const AVAILABILITY_DAYS = 14;
/** How far ahead a booking may be. */
export const BOOKING_DAYS = 60;
/** Owners may cancel until this long before the start. */
export const CANCEL_HOURS = 2;
/** A 24h clinic takes bookings in this window (local time); walk-ins outside it. */
const ALL_DAY_WINDOW: Interval = { opensAt: '08:00', closesAt: '20:00' };

/** Open statuses: the ones that hold a slot (ARRIVED: checked in, waiting). */
export const OPEN_STATUSES: AppointmentStatus[] = ['REQUESTED', 'CONFIRMED', 'ARRIVED'];

// ───────────────────────────── Time zone maths ──────────────────────────────

const parseDate = (date: string) => date.split('-').map(Number) as [number, number, number];
const parseTime = (time: string) => time.split(':').map(Number) as [number, number];

/** UTC offset (ms) of a time zone at an instant. */
function offsetAt(instant: Date, timeZone: string): number {
  const lt = localTimeIn(instant, timeZone);
  const [y, m, d] = parseDate(lt.date);
  const [h, mi] = parseTime(lt.time);
  // Seconds are dropped by localTimeIn; drop them from the instant too.
  return Date.UTC(y, m - 1, d, h, mi) - Math.floor(instant.getTime() / MINUTE_MS) * MINUTE_MS;
}

/** The instant of a wall-clock time ("24:00" allowed) on a date in a time zone (handles DST). */
export function instantOf(date: string, time: string, timeZone: string): Date {
  const [y, m, d] = parseDate(date);
  const [h, mi] = parseTime(time);
  const wall = Date.UTC(y, m - 1, d, h, mi);
  const first = offsetAt(new Date(wall), timeZone);
  const guess = wall - first;
  const second = offsetAt(new Date(guess), timeZone);
  return new Date(second === first ? guess : wall - second);
}

/** Start of the local day as an instant. */
export const dayStart = (date: string, timeZone: string) => instantOf(date, '00:00', timeZone);
/** Start of the following local day. */
export const nextDayStart = (date: string, timeZone: string) => instantOf(date, '24:00', timeZone);

/** The date `days` after a YYYY-MM-DD date. */
export const addDays = (date: string, days: number) =>
  new Date(new Date(`${date}T00:00:00Z`).getTime() + days * DAY_MS).toISOString().slice(0, 10);

const dayOfWeekOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

// ───────────────────────────── Slots ────────────────────────────────────────

export interface Slot {
  startsAt: Date;
  endsAt: Date;
}

/** The opening intervals of a day: special hours replace everything, a 24h clinic has a booking window. */
export function intervalsOn(schedule: Schedule, date: string): Interval[] {
  const special = schedule.special.filter((s) => s.date === date);
  if (special.length > 0) {
    return special.flatMap((s) =>
      !s.closed && s.opensAt && s.closesAt ? [{ opensAt: s.opensAt, closesAt: s.closesAt }] : [],
    );
  }
  if (schedule.is24h) return [ALL_DAY_WINDOW];
  const dow = dayOfWeekOf(date);
  return schedule.weekly
    .filter((w) => w.dayOfWeek === dow)
    .sort((a, b) => a.opensAt.localeCompare(b.opensAt))
    .map(({ opensAt, closesAt }) => ({ opensAt, closesAt }));
}

/** Slot boundaries over a day's opening intervals, as instants. */
export function slotsOn(schedule: Schedule, date: string, timeZone: string, slotMinutes: number): Slot[] {
  const slots: Slot[] = [];
  const step = slotMinutes * MINUTE_MS;
  for (const iv of intervalsOn(schedule, date)) {
    const open = instantOf(date, iv.opensAt, timeZone).getTime();
    const close = instantOf(date, iv.closesAt, timeZone).getTime();
    for (let t = open; t + step <= close; t += step) slots.push({ startsAt: new Date(t), endsAt: new Date(t + step) });
  }
  return slots;
}

const overlaps = (a: Slot, b: { startsAt: Date; endsAt: Date }) => a.startsAt < b.endsAt && a.endsAt > b.startsAt;

// ───────────────────────────── DTO ──────────────────────────────────────────

export const appointmentInclude = {
  clinic: { select: { id: true, name: true, timeZone: true } },
  pet: { select: { id: true, name: true, species: true, ownerId: true, organizationId: true } },
  owner: { select: { id: true, firstName: true, lastName: true, phoneE164: true } },
  vet: { select: { id: true, firstName: true, lastName: true } },
} satisfies Prisma.AppointmentInclude;

export type AppointmentRow = Prisma.AppointmentGetPayload<{ include: typeof appointmentInclude }>;

export function appointmentDto(a: AppointmentRow) {
  return {
    id: a.id,
    clinicId: a.clinicId,
    clinicName: a.clinic.name as LocalizedText,
    timeZone: a.clinic.timeZone,
    petId: a.petId,
    pet: { id: a.pet.id, name: a.pet.name, species: a.pet.species },
    // Null for a pet held by an organization (no owner account).
    owner: a.owner
      ? { id: a.owner.id, firstName: a.owner.firstName, lastName: a.owner.lastName, phone: a.owner.phoneE164 }
      : null,
    vet: a.vet ? { id: a.vet.id, firstName: a.vet.firstName, lastName: a.vet.lastName } : null,
    bookedById: a.bookedById,
    bookedByStaff: a.bookedByStaff,
    startsAt: a.startsAt.toISOString(),
    endsAt: a.endsAt.toISOString(),
    reason: a.reason,
    status: a.status,
    cancelReason: a.cancelReason,
    visitId: a.visitId,
    createdAt: a.createdAt.toISOString(),
    updatedAt: a.updatedAt.toISOString(),
  };
}

export type AppointmentDto = ReturnType<typeof appointmentDto>;

// ───────────────────────────── Service ──────────────────────────────────────

const clinicSelect = {
  id: true,
  name: true,
  status: true,
  deletedAt: true,
  timeZone: true,
  is24h: true,
  onlineBooking: true,
  slotMinutes: true,
  hours: { select: { dayOfWeek: true, opensAt: true, closesAt: true } },
} satisfies Prisma.ClinicSelect;

export function createAppointmentsService(deps: AppointmentsDeps) {
  const { db } = deps;

  /** An active clinic with its weekly hours; 404 otherwise. */
  async function loadClinic(clinicId: string) {
    const clinic = await db.clinic.findUnique({ where: { id: clinicId }, select: clinicSelect });
    if (!clinic || clinic.deletedAt || clinic.status !== 'ACTIVE') throw notFound();
    return clinic;
  }
  type ClinicRow = Awaited<ReturnType<typeof loadClinic>>;

  /** The schedule for a span of local dates (special hours loaded for that span only). */
  async function scheduleFor(clinic: ClinicRow, fromDate: string, toDate: string): Promise<Schedule> {
    const special = await db.clinicSpecialHours.findMany({
      where: {
        clinicId: clinic.id,
        date: { gte: new Date(`${fromDate}T00:00:00Z`), lte: new Date(`${toDate}T00:00:00Z`) },
      },
    });
    return {
      is24h: clinic.is24h,
      weekly: clinic.hours,
      special: special.map((s) => ({
        date: s.date.toISOString().slice(0, 10),
        closed: s.closed,
        opensAt: s.opensAt,
        closesAt: s.closesAt,
      })),
    };
  }

  /** Open appointments of the clinic that touch [from, to). */
  const openBetween = (clinicId: string, from: Date, to: Date) =>
    db.appointment.findMany({
      where: { clinicId, status: { in: OPEN_STATUSES }, startsAt: { lt: to }, endsAt: { gt: from } },
      select: { startsAt: true, endsAt: true },
    });

  async function rolesAt(actorId: string, clinicId: string): Promise<ClinicRole[]> {
    const rows = await db.clinicStaff.findMany({ where: { clinicId, userId: actorId }, select: { role: true } });
    return rows.map((r) => r.role);
  }

  /** Staff of an existing clinic (404 when it is gone, 403 for everyone else). */
  async function requireStaff(ctx: RequestCtx, clinicId: string) {
    const clinic = await db.clinic.findUnique({ where: { id: clinicId }, select: clinicSelect });
    if (!clinic || clinic.deletedAt) throw notFound();
    const roles = await rolesAt(ctx.actor.id, clinicId);
    if (roles.length === 0) throw forbidden();
    const auditRole: AuditActorRole = roles.includes('VET') ? 'VET' : 'CLINIC_STAFF';
    return { clinic, roles, auditRole };
  }

  async function load(id: string) {
    return db.appointment.findUnique({ where: { id }, include: appointmentInclude });
  }

  async function loadForClinic(clinicId: string, id: string) {
    const a = await load(id);
    if (!a || a.clinicId !== clinicId) throw notFound();
    return a;
  }

  /** Where-clause for the appointments of the pets the actor is custodian of. */
  async function mineWhere(actor: Actor): Promise<Prisma.AppointmentWhereInput> {
    const orgIds = [...(await verifiedOrgIdsOf(db, actor.id))];
    return orgIds.length
      ? { OR: [{ ownerId: actor.id }, { pet: { organizationId: { in: orgIds } } }], pet: { deletedAt: null } }
      : { ownerId: actor.id, pet: { deletedAt: null } };
  }

  async function loadMine(actor: Actor, id: string) {
    const a = await db.appointment.findFirst({
      where: { id, ...(await mineWhere(actor)) },
      include: appointmentInclude,
    });
    if (!a) throw notFound();
    return a;
  }

  const payloadOf = (a: AppointmentRow) => ({
    appointmentId: a.id,
    clinicId: a.clinicId,
    clinicName: a.clinic.name as Prisma.InputJsonObject,
    petId: a.petId,
    petName: a.pet.name,
    startsAt: a.startsAt.toISOString(),
  });

  async function notifyStaff(a: AppointmentRow, type: NotificationType, except?: string) {
    const staff = await db.clinicStaff.findMany({ where: { clinicId: a.clinicId }, select: { userId: true } });
    const ids = [...new Set(staff.map((s) => s.userId))].filter((id) => id !== except);
    const payload = payloadOf(a);
    for (const userId of ids) await notify(deps, userId, type, payload);
  }

  /** The pet's custodians: its owner, or the admins of the organization holding it; never the actor. */
  async function notifyCustodians(a: AppointmentRow, type: NotificationType, except?: string) {
    const ids = (await custodianUserIds(db, a.pet)).filter((id) => id !== except);
    const payload = payloadOf(a);
    for (const userId of ids) await notify(deps, userId, type, payload);
  }

  /** Local "today" and the booking horizon for a clinic. */
  const horizon = (clinic: ClinicRow, now: Date) => {
    const today = localTimeIn(now, clinic.timeZone).date;
    return { today, lastAvailable: addDays(today, AVAILABILITY_DAYS), lastBookable: addDays(today, BOOKING_DAYS) };
  };

  /**
   * Books the slot. `as` decides the rules: an owner needs online booking and
   * gets REQUESTED; staff book for a patient and get CONFIRMED.
   */
  async function book(
    ctx: RequestCtx,
    clinic: ClinicRow,
    body: { petId: string; startsAt: string; reason?: string | undefined },
    as: { kind: 'owner' } | { kind: 'staff'; roles: ClinicRole[]; auditRole: AuditActorRole },
    now = new Date(),
  ) {
    const { actor } = ctx;
    const pet = await db.pet.findUnique({
      where: { id: body.petId },
      select: { ...custodySelect, id: true, name: true },
    });
    if (!pet || pet.deletedAt) throw notFound();
    if (as.kind === 'owner') {
      if (!(await isCustodian(db, actor.id, pet))) throw notFound();
      if (!clinic.onlineBooking) throw conflict('conflict', 'This clinic does not take online bookings; please call');
    } else {
      const grant = await db.petAccessGrant.findFirst({
        where: { clinicId: clinic.id, petId: pet.id, ...activeGrantWhere(now) },
        select: { id: true },
      });
      if (!grant) throw notFound();
    }
    // A pet held by an organization has no owner account: the appointment has no owner either.
    const ownerId = pet.ownerId;

    const startsAt = new Date(body.startsAt);
    if (startsAt.getTime() <= now.getTime())
      throw badRequest([{ path: 'body.startsAt', message: 'The time has already passed' }]);
    const { lastBookable } = horizon(clinic, now);
    const date = localTimeIn(startsAt, clinic.timeZone).date;
    if (date > lastBookable)
      throw badRequest([{ path: 'body.startsAt', message: `Bookings open up to ${BOOKING_DAYS} days ahead` }]);
    const schedule = await scheduleFor(clinic, date, date);
    const slot = slotsOn(schedule, date, clinic.timeZone, clinic.slotMinutes).find(
      (s) => s.startsAt.getTime() === startsAt.getTime(),
    );
    if (!slot) throw badRequest([{ path: 'body.startsAt', message: 'Not a bookable time at this clinic' }]);

    const id = newId();
    const status: AppointmentStatus = as.kind === 'owner' ? 'REQUESTED' : 'CONFIRMED';
    await db.$transaction(async (tx) => {
      // One booking at a time per clinic, so two requests can't take the same slot.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${clinic.id}))`;
      const taken = await tx.appointment.findFirst({
        where: {
          clinicId: clinic.id,
          status: { in: OPEN_STATUSES },
          startsAt: { lt: slot.endsAt },
          endsAt: { gt: slot.startsAt },
        },
        select: { id: true },
      });
      if (taken) throw conflict('conflict', 'This time was just taken; pick another');
      await tx.appointment.create({
        data: {
          id,
          clinicId: clinic.id,
          petId: pet.id,
          ownerId,
          vetId: as.kind === 'staff' && as.roles.includes('VET') ? actor.id : null,
          bookedById: actor.id,
          bookedByStaff: as.kind === 'staff',
          startsAt: slot.startsAt,
          endsAt: slot.endsAt,
          reason: body.reason ?? null,
          status,
        },
      });
      await writeAudit(tx, ctx, {
        actorRole: as.kind === 'owner' ? 'OWNER' : as.auditRole,
        action: 'BOOK',
        outcome: 'ALLOWED',
        resourceType: 'APPOINTMENT',
        resourceId: id,
        petId: pet.id,
        clinicId: clinic.id,
        reason: status,
      });
    });
    const created = (await load(id))!;
    if (as.kind === 'owner') await notifyStaff(created, 'APPOINTMENT_REQUESTED', actor.id);
    else await notifyCustodians(created, 'APPOINTMENT_CONFIRMED', actor.id);
    return appointmentDto(created);
  }

  /** Moves an open appointment to a final state, guarding against concurrent changes. */
  async function transition(
    ctx: RequestCtx,
    a: AppointmentRow,
    from: AppointmentStatus[],
    data: Prisma.AppointmentUncheckedUpdateManyInput,
    audit: { actorRole: AuditActorRole; action: 'CONFIRM' | 'CANCEL' | 'AMEND'; reason?: string | undefined },
  ) {
    await db.$transaction(async (tx) => {
      const { count } = await tx.appointment.updateMany({ where: { id: a.id, status: { in: from } }, data });
      if (count !== 1) throw conflict('conflict', 'The appointment changed concurrently');
      await writeAudit(tx, ctx, {
        ...audit,
        outcome: 'ALLOWED',
        resourceType: 'APPOINTMENT',
        resourceId: a.id,
        petId: a.petId,
        clinicId: a.clinicId,
      });
    });
    return (await load(a.id))!;
  }

  return {
    // ── Availability ──
    async availability(clinicId: string, date: string, now = new Date()) {
      const clinic = await loadClinic(clinicId);
      const { today, lastAvailable } = horizon(clinic, now);
      if (date < today) throw badRequest([{ path: 'query.date', message: 'The date has passed' }]);
      if (date > lastAvailable)
        throw badRequest([{ path: 'query.date', message: `Availability is shown ${AVAILABILITY_DAYS} days ahead` }]);
      const schedule = await scheduleFor(clinic, date, date);
      const slots = slotsOn(schedule, date, clinic.timeZone, clinic.slotMinutes);
      const taken = slots.length
        ? await openBetween(clinic.id, slots[0]!.startsAt, slots[slots.length - 1]!.endsAt)
        : [];
      return {
        date,
        timeZone: clinic.timeZone,
        slotMinutes: clinic.slotMinutes,
        onlineBooking: clinic.onlineBooking,
        slots: slots.map((s) => ({
          startsAt: s.startsAt.toISOString(),
          endsAt: s.endsAt.toISOString(),
          available: s.startsAt.getTime() > now.getTime() && !taken.some((t) => overlaps(s, t)),
        })),
      };
    },

    // ── Booking ──
    /**
     * Custodians book (REQUESTED); staff of the clinic book other people's
     * patients as staff (CONFIRMED). Staff booking their own pet are owners.
     */
    async book(ctx: RequestCtx, body: z.infer<typeof BookAppointmentBody>) {
      const clinic = await loadClinic(body.clinicId);
      const roles = await rolesAt(ctx.actor.id, clinic.id);
      const pet = roles.length ? await db.pet.findUnique({ where: { id: body.petId }, select: custodySelect }) : null;
      const asStaff = roles.length > 0 && !!pet && !(await isCustodian(db, ctx.actor.id, pet));
      const as = asStaff
        ? ({ kind: 'staff', roles, auditRole: roles.includes('VET') ? 'VET' : 'CLINIC_STAFF' } as const)
        : ({ kind: 'owner' } as const);
      return book(ctx, clinic, body, as);
    },

    async bookForPatient(ctx: RequestCtx, clinicId: string, body: z.infer<typeof StaffBookAppointmentBody>) {
      const { roles, auditRole } = await requireStaff(ctx, clinicId);
      const clinic = await loadClinic(clinicId);
      return book(ctx, clinic, body, { kind: 'staff', roles, auditRole });
    },

    // ── Owner side ──
    async mine(actor: Actor, q: { from?: string | undefined; to?: string | undefined }, now = new Date()) {
      const from = q.from ? new Date(`${q.from}T00:00:00Z`) : new Date(now.getTime() - DAY_MS);
      const to = q.to
        ? new Date(new Date(`${q.to}T00:00:00Z`).getTime() + 2 * DAY_MS)
        : new Date(now.getTime() + 90 * DAY_MS);
      const rows = await db.appointment.findMany({
        where: { ...(await mineWhere(actor)), startsAt: { gte: from, lt: to } },
        include: appointmentInclude,
        orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
        take: 200,
      });
      return { items: rows.map(appointmentDto) };
    },

    async myAppointment(actor: Actor, id: string) {
      return appointmentDto(await loadMine(actor, id));
    },

    async cancelMine(ctx: RequestCtx, id: string, reason: string | undefined, now = new Date()) {
      const a = await loadMine(ctx.actor, id);
      if (!OPEN_STATUSES.includes(a.status)) throw conflict('conflict', `The appointment is ${a.status}`);
      if (a.startsAt.getTime() - now.getTime() < CANCEL_HOURS * 3_600_000)
        throw conflict('conflict', `Appointments can be cancelled up to ${CANCEL_HOURS} hours before; please call`);
      const updated = await transition(
        ctx,
        a,
        OPEN_STATUSES,
        { status: 'CANCELLED', cancelReason: reason ?? null },
        { actorRole: 'OWNER', action: 'CANCEL', reason },
      );
      await notifyStaff(updated, 'APPOINTMENT_CANCELLED', ctx.actor.id);
      return appointmentDto(updated);
    },

    // ── Clinic side ──
    async list(
      ctx: RequestCtx,
      clinicId: string,
      q: { date?: string | undefined; from?: string | undefined; to?: string | undefined; status?: AppointmentStatus },
      now = new Date(),
    ) {
      const { clinic } = await requireStaff(ctx, clinicId);
      const tz = clinic.timeZone;
      const fromDate = q.from ?? q.date ?? localTimeIn(now, tz).date;
      const toDate = q.to ?? q.date ?? fromDate;
      const rows = await db.appointment.findMany({
        where: {
          clinicId,
          startsAt: { gte: dayStart(fromDate, tz), lt: nextDayStart(toDate, tz) },
          ...(q.status ? { status: q.status } : {}),
        },
        include: appointmentInclude,
        orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
        take: 500,
      });
      return { items: rows.map(appointmentDto) };
    },

    async confirm(ctx: RequestCtx, clinicId: string, id: string) {
      const { roles, auditRole } = await requireStaff(ctx, clinicId);
      const a = await loadForClinic(clinicId, id);
      if (a.status !== 'REQUESTED') throw conflict('conflict', `The appointment is ${a.status}`);
      const updated = await transition(
        ctx,
        a,
        ['REQUESTED'],
        { status: 'CONFIRMED', ...(!a.vetId && roles.includes('VET') ? { vetId: ctx.actor.id } : {}) },
        { actorRole: auditRole, action: 'CONFIRM' },
      );
      await notifyCustodians(updated, 'APPOINTMENT_CONFIRMED', ctx.actor.id);
      return appointmentDto(updated);
    },

    async cancel(ctx: RequestCtx, clinicId: string, id: string, reason: string | undefined) {
      const { auditRole } = await requireStaff(ctx, clinicId);
      const a = await loadForClinic(clinicId, id);
      if (!OPEN_STATUSES.includes(a.status)) throw conflict('conflict', `The appointment is ${a.status}`);
      const updated = await transition(
        ctx,
        a,
        OPEN_STATUSES,
        { status: 'CANCELLED', cancelReason: reason ?? null },
        { actorRole: auditRole, action: 'CANCEL', reason },
      );
      await notifyCustodians(updated, 'APPOINTMENT_CANCELLED', ctx.actor.id);
      return appointmentDto(updated);
    },

    /** The desk checks the patient in: the vet sees who is waiting. */
    async arrive(ctx: RequestCtx, clinicId: string, id: string) {
      const { auditRole } = await requireStaff(ctx, clinicId);
      const a = await loadForClinic(clinicId, id);
      if (a.status !== 'REQUESTED' && a.status !== 'CONFIRMED')
        throw conflict('conflict', `The appointment is ${a.status}`);
      const updated = await transition(
        ctx,
        a,
        ['REQUESTED', 'CONFIRMED'],
        { status: 'ARRIVED' },
        { actorRole: auditRole, action: 'AMEND', reason: 'ARRIVED' },
      );
      return appointmentDto(updated);
    },

    async noShow(ctx: RequestCtx, clinicId: string, id: string, now = new Date()) {
      const { auditRole } = await requireStaff(ctx, clinicId);
      const a = await loadForClinic(clinicId, id);
      // A patient who has checked in cannot be a no-show.
      if (a.status !== 'REQUESTED' && a.status !== 'CONFIRMED')
        throw conflict('conflict', `The appointment is ${a.status}`);
      if (a.startsAt.getTime() > now.getTime()) throw conflict('conflict', 'The appointment has not started yet');
      const updated = await transition(
        ctx,
        a,
        ['REQUESTED', 'CONFIRMED'],
        { status: 'NO_SHOW' },
        { actorRole: auditRole, action: 'AMEND', reason: 'NO_SHOW' },
      );
      return appointmentDto(updated);
    },

    async complete(ctx: RequestCtx, clinicId: string, id: string, visitId: string) {
      const { auditRole } = await requireStaff(ctx, clinicId);
      const a = await loadForClinic(clinicId, id);
      if (!OPEN_STATUSES.includes(a.status)) throw conflict('conflict', `The appointment is ${a.status}`);
      const visit = await db.visit.findUnique({ where: { id: visitId }, select: { clinicId: true, petId: true } });
      if (!visit || visit.clinicId !== clinicId || visit.petId !== a.petId)
        throw badRequest([{ path: 'body.visitId', message: 'Not a visit of this clinic for this pet' }]);
      try {
        const updated = await transition(
          ctx,
          a,
          OPEN_STATUSES,
          { status: 'COMPLETED', visitId },
          { actorRole: auditRole, action: 'AMEND', reason: `COMPLETED visit ${visitId}` },
        );
        return appointmentDto(updated);
      } catch (err) {
        if (violatedUniqueIndex(err) === 'Appointment_visitId_key')
          throw conflict('conflict', 'This visit already belongs to another appointment');
        throw err;
      }
    },
  };
}

export type AppointmentsService = ReturnType<typeof createAppointmentsService>;
