import { z } from 'zod';
import { CursorQuerySchema } from '../../lib/cursor.js';
import { isInServiceArea, LatLngSchema, OUTSIDE_ISRAEL } from '../../lib/geo.js';
import { isTimeZone } from '../../lib/time.js';
import { CountrySchema } from '../users/schemas.js';
import { LocalizedTextSchema } from '../../lib/i18n/index.js';
import { Timestamp } from '../../openapi/schemas.js';
import { EmailSchema, PhoneSchema } from '../auth/schemas.js';
import { intervalProblems } from './hours.js';

const Time = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, 'Expected HH:mm');
const ClosingTime = z.string().regex(/^(([01][0-9]|2[0-3]):[0-5][0-9]|24:00)$/, 'Expected HH:mm (24:00 allowed)');
const DateOnly = z.iso.date();
const queryBool = z.enum(['true', 'false']).transform((v) => v === 'true');

export const SERVICE_CATEGORIES = ['PREVENTIVE', 'DIAGNOSTICS', 'SURGERY', 'DENTAL', 'EMERGENCY', 'SPECIALTY'] as const;

export const DisplayTextSchema = z
  .object({ value: z.string(), locale: z.enum(['he', 'en', 'ar']), dir: z.enum(['rtl', 'ltr']) })
  .meta({ id: 'DisplayText', description: 'The best translation for the request language, with its direction' });

export const ServiceSchema = z
  .object({
    code: z.string(),
    name: LocalizedTextSchema,
    category: z.enum(SERVICE_CATEGORIES),
  })
  .meta({ id: 'Service' });

export const ClinicServiceSchema = ServiceSchema.extend({
  priceFromAgorot: z.number().int().nullable(),
  currency: z.literal('ILS'),
}).meta({ id: 'ClinicService' });

export const WeeklyHoursSchema = z
  .object({
    dayOfWeek: z.number().int().min(0).max(6).meta({ description: '0 = Sunday' }),
    opensAt: Time,
    closesAt: ClosingTime,
  })
  .meta({ id: 'WeeklyHours', description: "The clinic's local time (see timeZone)" });

export const SpecialHoursSchema = z
  .object({
    date: DateOnly,
    closed: z.boolean(),
    opensAt: Time.nullable(),
    closesAt: ClosingTime.nullable(),
    note: LocalizedTextSchema.nullable(),
  })
  .meta({ id: 'SpecialHours' });

export const ClinicSchema = z
  .object({
    id: z.uuid(),
    name: LocalizedTextSchema,
    address: LocalizedTextSchema,
    city: z.object({ slug: z.string(), name: LocalizedTextSchema }),
    display: z.object({ name: DisplayTextSchema, address: DisplayTextSchema, city: DisplayTextSchema }),
    phone: z.string().meta({ description: 'E.164' }),
    email: z.string().nullable(),
    website: z.string().nullable(),
    location: LatLngSchema,
    is24h: z.boolean(),
    status: z.enum(['ACTIVE', 'INACTIVE']),
    countryCode: z.string().meta({ description: 'ISO 3166-1 alpha-2' }),
    timeZone: z.string().meta({ description: 'IANA time zone the opening hours are in' }),
    openNow: z.boolean().meta({ description: 'At response time, Israel local time, including holiday hours' }),
    onlineBooking: z.boolean().meta({ description: 'Owners may book appointments in the app' }),
    slotMinutes: z.number().int().meta({ description: 'Length of an appointment slot' }),
    hours: z.array(WeeklyHoursSchema),
    specialHours: z.array(SpecialHoursSchema).meta({ description: 'Today and later' }),
    services: z.array(ClinicServiceSchema),
    updatedAt: Timestamp,
  })
  .meta({ id: 'Clinic' });

export const NearbyClinicSchema = ClinicSchema.extend({
  distanceMeters: z.number().int().meta({ description: 'Geodesic distance from the search point' }),
}).meta({ id: 'NearbyClinic' });

export const ClinicIdParams = z.object({ clinicId: z.uuid() });

const ServiceCodeQuery = z
  .string()
  .regex(/^[A-Z_]{2,40}$/)
  .optional()
  .meta({ description: 'Only clinics offering this service code' });

export const NearQuery = z.object({
  lat: LatLngSchema.shape.lat,
  lng: LatLngSchema.shape.lng,
  radiusKm: z.coerce.number().gt(0).max(50).default(10),
  service: ServiceCodeQuery,
  openNow: queryBool.optional(),
  cursor: CursorQuerySchema,
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const SearchQuery = z.object({
  city: z
    .string()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    .optional()
    .meta({ description: 'City slug, e.g. jerusalem' }),
  q: z.string().trim().min(2).max(100).optional().meta({ description: 'Matches name or address in any language' }),
  service: ServiceCodeQuery,
  cursor: CursorQuerySchema,
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

const ClinicFields = {
  name: LocalizedTextSchema,
  address: LocalizedTextSchema,
  citySlug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Lowercase ASCII slug, e.g. tel-aviv-yafo'),
  cityName: LocalizedTextSchema,
  phone: PhoneSchema,
  email: EmailSchema.nullable(),
  website: z
    .url({ protocol: /^https$/ })
    .max(300)
    .nullable(),
  location: LatLngSchema,
  is24h: z.boolean(),
  countryCode: CountrySchema,
  timeZone: z.string().refine(isTimeZone, 'IANA time zone, e.g. Europe/London').meta({ example: 'Asia/Jerusalem' }),
};

const weeklyRefine = (hours: z.infer<typeof WeeklyHoursSchema>[], ctx: z.RefinementCtx) => {
  for (let day = 0; day <= 6; day++) {
    for (const message of intervalProblems(hours.filter((h) => h.dayOfWeek === day))) {
      ctx.addIssue({ code: 'custom', message: `day ${day}: ${message}`, path: ['hours'] });
    }
  }
};

export const WeeklyHoursBody = z
  .object({ hours: z.array(WeeklyHoursSchema).max(28) })
  .superRefine((b, ctx) => weeklyRefine(b.hours, ctx))
  .meta({ id: 'WeeklyHoursRequest', description: 'Replaces the whole weekly schedule' });

export const ClinicServicesBody = z
  .object({
    services: z
      .array(
        z.object({
          code: z.string().regex(/^[A-Z_]{2,40}$/),
          priceFromAgorot: z.number().int().min(0).max(100_000_000).nullable(),
        }),
      )
      .max(100)
      .refine((s) => new Set(s.map((x) => x.code)).size === s.length, 'Duplicate service code'),
  })
  .meta({ id: 'ClinicServicesRequest', description: 'Replaces the clinic’s service list' });

export const CreateClinicBody = z
  .object({
    ...ClinicFields,
    email: ClinicFields.email.optional(),
    website: ClinicFields.website.optional(),
    is24h: ClinicFields.is24h.default(false),
    countryCode: ClinicFields.countryCode.default('IL'),
    timeZone: ClinicFields.timeZone.default('Asia/Jerusalem'),
    hours: z.array(WeeklyHoursSchema).max(28).default([]),
    services: ClinicServicesBody.shape.services.default([]),
  })
  .strict()
  .superRefine((b, ctx) => {
    weeklyRefine(b.hours, ctx);
    if (b.countryCode === 'IL' && !isInServiceArea(b.location))
      ctx.addIssue({ code: 'custom', message: OUTSIDE_ISRAEL, path: ['location'] });
  })
  .meta({ id: 'CreateClinicRequest' });

export const UpdateClinicBody = z
  .object({
    ...ClinicFields,
    status: z.enum(['ACTIVE', 'INACTIVE']),
    onlineBooking: z.boolean(),
    slotMinutes: z.number().int().min(10).max(60),
  })
  .partial()
  .strict()
  .refine((b) => Object.keys(b).length > 0, 'At least one field is required')
  .meta({ id: 'UpdateClinicRequest', description: 'status can only be changed by platform admins' });

export const SpecialHoursBody = z
  .object({
    days: z
      .array(
        z.object({
          date: DateOnly,
          closed: z.boolean(),
          opensAt: Time.optional(),
          closesAt: ClosingTime.optional(),
          note: LocalizedTextSchema.optional(),
        }),
      )
      .max(200),
  })
  .superRefine((b, ctx) => {
    const byDate = new Map<string, typeof b.days>();
    for (const d of b.days) byDate.set(d.date, [...(byDate.get(d.date) ?? []), d]);
    for (const [date, entries] of byDate) {
      const closed = entries.filter((e) => e.closed);
      if (closed.length > 0 && entries.length > 1) {
        ctx.addIssue({ code: 'custom', message: `${date}: a closed day cannot also have hours`, path: ['days'] });
      }
      for (const e of entries) {
        if (
          e.closed !== (e.opensAt === undefined && e.closesAt === undefined) ||
          (!e.closed && (!e.opensAt || !e.closesAt))
        ) {
          ctx.addIssue({
            code: 'custom',
            message: `${date}: closed days have no times; open days need both`,
            path: ['days'],
          });
        }
      }
      const open = entries.filter((e) => !e.closed && e.opensAt && e.closesAt) as {
        opensAt: string;
        closesAt: string;
      }[];
      for (const message of intervalProblems(open))
        ctx.addIssue({ code: 'custom', message: `${date}: ${message}`, path: ['days'] });
    }
  })
  .meta({ id: 'SpecialHoursRequest', description: 'Replaces all special hours from today on; past entries are kept' });

export const StaffSchema = z
  .object({
    userId: z.uuid(),
    firstName: z.string(),
    lastName: z.string(),
    email: z.string(),
    role: z.enum(['VET', 'CLINIC_ADMIN']),
    vetLicenseNumber: z.string().nullable(),
    since: Timestamp,
  })
  .meta({ id: 'ClinicStaffMember' });

export const AddStaffBody = z
  .object({ email: EmailSchema, role: z.enum(['VET', 'CLINIC_ADMIN']) })
  .meta({ id: 'AddStaffRequest', description: 'VET requires a verified vet profile' });

export const StaffParams = ClinicIdParams.extend({ userId: z.uuid() });
export const StaffRoleQuery = z.object({ role: z.enum(['VET', 'CLINIC_ADMIN']) });

export const MyClinicRoleSchema = z
  .object({ clinicId: z.uuid(), name: LocalizedTextSchema, roles: z.array(z.enum(['VET', 'CLINIC_ADMIN'])) })
  .meta({ id: 'MyClinicRole' });
