import { z } from 'zod';
import { LocalizedTextSchema } from '../../lib/i18n/index.js';
import { Timestamp } from '../../openapi/schemas.js';

export const ClinicIdParams = z.object({ clinicId: z.uuid() });
export const AppointmentParams = z.object({ clinicId: z.uuid(), id: z.uuid() });
export const MyAppointmentParams = z.object({ id: z.uuid() });

export const APPOINTMENT_STATUSES = ['REQUESTED', 'CONFIRMED', 'ARRIVED', 'CANCELLED', 'COMPLETED', 'NO_SHOW'] as const;
export const AppointmentStatusSchema = z.enum(APPOINTMENT_STATUSES).meta({ id: 'AppointmentStatus' });

const DateOnly = z.iso.date().meta({ description: 'YYYY-MM-DD, in the clinic time zone' });
const Reason = z.string().trim().min(1).max(200).meta({ description: 'Short booking note (not medical content)' });

// ───────────────────────────── Availability ─────────────────────────────────

export const AvailabilityQuery = z.object({ date: DateOnly });

export const AvailabilitySlotSchema = z
  .object({
    startsAt: Timestamp,
    endsAt: Timestamp,
    available: z.boolean().meta({ description: 'Free, and not in the past' }),
  })
  .meta({ id: 'AvailabilitySlot' });

export const AvailabilitySchema = z
  .object({
    date: DateOnly,
    timeZone: z.string(),
    slotMinutes: z.number().int(),
    onlineBooking: z.boolean().meta({ description: 'Owners may book online; staff always can' }),
    slots: z.array(AvailabilitySlotSchema).meta({ description: 'Over the opening hours of that day, in order' }),
  })
  .meta({ id: 'Availability' });

// ───────────────────────────── Booking ──────────────────────────────────────

export const BookAppointmentBody = z
  .object({
    clinicId: z.uuid(),
    petId: z.uuid(),
    startsAt: Timestamp.meta({ description: 'A slot boundary from /availability' }),
    reason: Reason.optional(),
  })
  .strict()
  .meta({ id: 'BookAppointmentRequest' });

export const StaffBookAppointmentBody = z
  .object({
    petId: z.uuid(),
    startsAt: Timestamp.meta({ description: 'A slot boundary from /availability' }),
    reason: Reason.optional(),
  })
  .strict()
  .meta({ id: 'StaffBookAppointmentRequest' });

export const CancelMyAppointmentBody = z
  .object({ reason: z.string().trim().min(1).max(500).optional() })
  .strict()
  .meta({ id: 'CancelMyAppointmentRequest' });

export const CancelAppointmentBody = z
  .object({ reason: z.string().trim().min(1).max(500).optional().meta({ description: 'Shown to the owner' }) })
  .strict()
  .meta({ id: 'CancelAppointmentRequest' });

export const CompleteAppointmentBody = z
  .object({ visitId: z.uuid().meta({ description: 'The visit recorded for this appointment' }) })
  .strict()
  .meta({ id: 'CompleteAppointmentRequest' });

// ───────────────────────────── Listing ──────────────────────────────────────

export const MyAppointmentsQuery = z.object({
  from: DateOnly.optional().meta({ description: 'Default: today' }),
  to: DateOnly.optional().meta({ description: 'Inclusive; default: 90 days ahead' }),
});

export const ClinicAppointmentsQuery = z
  .object({
    date: DateOnly.optional().meta({ description: 'One day (default: today); or use from/to' }),
    from: DateOnly.optional(),
    to: DateOnly.optional().meta({ description: 'Inclusive' }),
    status: AppointmentStatusSchema.optional(),
  })
  .refine((q) => !(q.from && !q.to) && !(q.to && !q.from), 'from and to go together');

// ───────────────────────────── DTO ──────────────────────────────────────────

const Person = z.object({ id: z.uuid(), firstName: z.string(), lastName: z.string() });

export const AppointmentSchema = z
  .object({
    id: z.uuid(),
    clinicId: z.uuid(),
    clinicName: LocalizedTextSchema,
    timeZone: z.string().meta({ description: 'The clinic time zone' }),
    petId: z.uuid(),
    pet: z.object({ id: z.uuid(), name: z.string(), species: z.string() }),
    owner: Person.extend({ phone: z.string().nullable() })
      .nullable()
      .meta({ description: 'Null for a pet held by an organization' }),
    vet: Person.nullable(),
    bookedById: z.uuid(),
    bookedByStaff: z.boolean().meta({ description: 'Booked at the desk (else online by the owner)' }),
    startsAt: Timestamp,
    endsAt: Timestamp,
    reason: z.string().nullable(),
    status: AppointmentStatusSchema,
    cancelReason: z.string().nullable(),
    visitId: z.uuid().nullable(),
    createdAt: Timestamp,
    updatedAt: Timestamp,
  })
  .meta({ id: 'Appointment' });

export const AppointmentListSchema = z.object({ items: z.array(AppointmentSchema) });
