import type { Deps } from '../../deps.js';
import { requestCtx } from '../../lib/request-ctx.js';
import type { ApiRouter } from '../../openapi/route.js';
import {
  AppointmentListSchema,
  AppointmentParams,
  AppointmentSchema,
  AvailabilityQuery,
  AvailabilitySchema,
  BookAppointmentBody,
  CancelAppointmentBody,
  CancelMyAppointmentBody,
  ClinicAppointmentsQuery,
  ClinicIdParams,
  CompleteAppointmentBody,
  MyAppointmentParams,
  MyAppointmentsQuery,
  StaffBookAppointmentBody,
} from './schemas.js';
import { AVAILABILITY_DAYS, BOOKING_DAYS, CANCEL_HOURS, createAppointmentsService } from './service.js';

export function registerAppointmentRoutes(api: ApiRouter, deps: Deps) {
  const appointments = createAppointmentsService(deps);
  const tags = ['appointments'];

  // ── Availability ──
  api.route({
    method: 'get',
    path: '/v1/clinics/:clinicId/availability',
    tags,
    summary: 'Free slots on a day',
    description:
      `Slots over the clinic's opening hours (weekly hours, holiday hours; a 24h clinic books 08:00–20:00) in its time zone, ` +
      `minus booked ones and the past. Up to ${AVAILABILITY_DAYS} days ahead. Any logged-in user; 404 for an inactive clinic.`,
    auth: 'user',
    params: ClinicIdParams,
    query: AvailabilityQuery,
    status: 200,
    response: AvailabilitySchema,
    errors: [404],
    handler: ({ params, query }) => appointments.availability(params.clinicId, query.date),
  });

  // ── Booking ──
  api.route({
    method: 'post',
    path: '/v1/appointments',
    tags,
    summary: 'Book an appointment',
    description:
      `The owner (custodian) of the pet books a slot: status REQUESTED, the clinic staff are notified and confirm. ` +
      `Needs the clinic to take online bookings (409 otherwise). Staff of the clinic booking for a patient get CONFIRMED. ` +
      `startsAt must be a free slot boundary within ${BOOKING_DAYS} days (409 when taken).`,
    auth: 'user',
    body: BookAppointmentBody,
    status: 201,
    response: AppointmentSchema,
    errors: [404, 409],
    handler: ({ actor, body, req }) => appointments.book(requestCtx(req, actor), body),
  });

  // ── Owner side ──
  api.route({
    method: 'get',
    path: '/v1/me/appointments',
    tags,
    summary: 'My appointments',
    description: 'Appointments of my pets, soonest first. Default: from yesterday to 90 days ahead.',
    auth: 'user',
    query: MyAppointmentsQuery,
    status: 200,
    response: AppointmentListSchema,
    handler: ({ actor, query }) => appointments.mine(actor, query),
  });

  api.route({
    method: 'get',
    path: '/v1/me/appointments/:id',
    tags,
    summary: 'One of my appointments',
    auth: 'user',
    params: MyAppointmentParams,
    status: 200,
    response: AppointmentSchema,
    errors: [404],
    handler: ({ actor, params }) => appointments.myAppointment(actor, params.id),
  });

  api.route({
    method: 'post',
    path: '/v1/me/appointments/:id/cancel',
    tags,
    summary: 'Cancel my appointment',
    description: `Requested or confirmed appointments, at least ${CANCEL_HOURS} hours before the start (409 otherwise). The clinic is notified.`,
    auth: 'user',
    params: MyAppointmentParams,
    body: CancelMyAppointmentBody,
    status: 200,
    response: AppointmentSchema,
    errors: [404, 409],
    handler: ({ actor, params, body, req }) => appointments.cancelMine(requestCtx(req, actor), params.id, body.reason),
  });

  // ── Clinic side ──
  api.route({
    method: 'get',
    path: '/v1/clinics/:clinicId/appointments',
    tags,
    summary: 'Clinic agenda',
    description:
      'Clinic staff. One day (`date`, default today in the clinic time zone) or a span (`from`/`to`), by start time, ' +
      'with pet, owner contact, vet and status.',
    auth: 'user',
    params: ClinicIdParams,
    query: ClinicAppointmentsQuery,
    status: 200,
    response: AppointmentListSchema,
    errors: [403, 404],
    handler: ({ actor, params, query, req }) => appointments.list(requestCtx(req, actor), params.clinicId, query),
  });

  api.route({
    method: 'post',
    path: '/v1/clinics/:clinicId/appointments',
    tags,
    summary: 'Book for a patient',
    description: 'Clinic staff book a pet shared with the clinic: CONFIRMED at once, the owner is notified.',
    auth: 'user',
    params: ClinicIdParams,
    body: StaffBookAppointmentBody,
    status: 201,
    response: AppointmentSchema,
    errors: [403, 404, 409],
    handler: ({ actor, params, body, req }) =>
      appointments.bookForPatient(requestCtx(req, actor), params.clinicId, body),
  });

  api.route({
    method: 'post',
    path: '/v1/clinics/:clinicId/appointments/:id/confirm',
    tags,
    summary: 'Confirm a requested appointment',
    description: 'REQUESTED → CONFIRMED; the owner is notified. A confirming vet becomes the appointment vet.',
    auth: 'user',
    params: AppointmentParams,
    status: 200,
    response: AppointmentSchema,
    errors: [403, 404, 409],
    handler: ({ actor, params, req }) => appointments.confirm(requestCtx(req, actor), params.clinicId, params.id),
  });

  api.route({
    method: 'post',
    path: '/v1/clinics/:clinicId/appointments/:id/cancel',
    tags,
    summary: 'Cancel an appointment (clinic)',
    description: 'Requested or confirmed appointments; the owner is notified with the reason.',
    auth: 'user',
    params: AppointmentParams,
    body: CancelAppointmentBody,
    status: 200,
    response: AppointmentSchema,
    errors: [403, 404, 409],
    handler: ({ actor, params, body, req }) =>
      appointments.cancel(requestCtx(req, actor), params.clinicId, params.id, body.reason),
  });

  api.route({
    method: 'post',
    path: '/v1/clinics/:clinicId/appointments/:id/arrive',
    tags,
    summary: 'Check the patient in',
    description: 'REQUESTED or CONFIRMED → ARRIVED: the patient is in the waiting room; the vet records the visit.',
    auth: 'user',
    params: AppointmentParams,
    status: 200,
    response: AppointmentSchema,
    errors: [403, 404, 409],
    handler: ({ actor, params, req }) => appointments.arrive(requestCtx(req, actor), params.clinicId, params.id),
  });

  api.route({
    method: 'post',
    path: '/v1/clinics/:clinicId/appointments/:id/no-show',
    tags,
    summary: 'Mark a no-show',
    description: 'A requested or confirmed appointment whose start has passed.',
    auth: 'user',
    params: AppointmentParams,
    status: 200,
    response: AppointmentSchema,
    errors: [403, 404, 409],
    handler: ({ actor, params, req }) => appointments.noShow(requestCtx(req, actor), params.clinicId, params.id),
  });

  api.route({
    method: 'post',
    path: '/v1/clinics/:clinicId/appointments/:id/complete',
    tags,
    summary: 'Complete with a visit',
    description: "Links the recorded visit (this clinic's, for this pet) and marks the appointment COMPLETED.",
    auth: 'user',
    params: AppointmentParams,
    body: CompleteAppointmentBody,
    status: 200,
    response: AppointmentSchema,
    errors: [403, 404, 409],
    handler: ({ actor, params, body, req }) =>
      appointments.complete(requestCtx(req, actor), params.clinicId, params.id, body.visitId),
  });
}
