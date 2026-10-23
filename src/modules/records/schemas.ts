import { z } from 'zod';
import { CursorQuerySchema } from '../../lib/cursor.js';
import { LocalizedTextSchema } from '../../lib/i18n/index.js';
import { Timestamp } from '../../openapi/schemas.js';
import { VACCINE_CODES } from './vaccines.js';

const queryBool = z.enum(['true', 'false']).transform((v) => v === 'true');
const Text = (max: number) => z.string().trim().min(1).max(max);
// Clinical times may be back-dated but not meaningfully in the future (5 min clock skew).
const PastTimestamp = z.iso
  .datetime({ offset: true })
  .refine((t) => new Date(t).getTime() <= Date.now() + 5 * 60_000, 'Cannot be in the future')
  .refine((t) => new Date(t) >= new Date('1980-01-01'), 'Too far in the past');

export const ActingClinicQuery = z.object({
  clinicId: z.uuid().optional().meta({ description: 'Vets: the clinic you are acting for. Owners: omit.' }),
});

export const PetIdParams = z.object({ petId: z.uuid() });
export const VisitParams = z.object({ petId: z.uuid(), visitId: z.uuid() });
export const AttachmentVisitParams = z.object({ visitId: z.uuid() });
export const AttachmentParams = z.object({ visitId: z.uuid(), attachmentId: z.uuid() });

const VaccinationInput = z.object({
  vaccineCode: z.enum(VACCINE_CODES),
  productName: Text(120).optional(),
  batchNumber: Text(60).optional(),
  administeredAt: PastTimestamp,
  nextDueAt: z.iso.datetime({ offset: true }).optional(),
});

const VisitContent = {
  visitedAt: PastTimestamp,
  reason: Text(500).optional(),
  diagnosis: Text(5000).optional(),
  treatment: Text(5000).optional(),
  notes: Text(10_000).optional(),
  weightGrams: z.number().int().min(1).max(200_000).optional(),
  vaccinations: z.array(VaccinationInput).max(20).default([]),
};

const vaccinationsAfterVisit = (
  b: { visitedAt: string; vaccinations: { nextDueAt?: string | undefined; administeredAt: string }[] },
  ctx: z.RefinementCtx,
) => {
  b.vaccinations.forEach((v, i) => {
    if (v.nextDueAt && v.nextDueAt <= v.administeredAt) {
      ctx.addIssue({
        code: 'custom',
        message: 'nextDueAt must be after administeredAt',
        path: ['vaccinations', i, 'nextDueAt'],
      });
    }
  });
};

export const CreateVisitBody = z
  .object({ clinicId: z.uuid().meta({ description: 'The clinic you are acting for' }), ...VisitContent })
  .strict()
  .superRefine(vaccinationsAfterVisit)
  .meta({ id: 'CreateVisitRequest', description: 'Free-text fields are encrypted at rest.' });

export const AmendVisitBody = z
  .object({ clinicId: z.uuid(), changeReason: Text(500), ...VisitContent })
  .strict()
  .superRefine(vaccinationsAfterVisit)
  .meta({ id: 'AmendVisitRequest', description: 'Full replacement content for the new version, plus why it changed.' });

export const MarkInErrorBody = z
  .object({ clinicId: z.uuid(), reason: Text(500) })
  .strict()
  .meta({ id: 'MarkInErrorRequest' });

export const ListVisitsQuery = ActingClinicQuery.extend({
  includeHistory: queryBool.optional().meta({ description: 'Include amended and entered-in-error versions' }),
  cursor: CursorQuerySchema,
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const VaccinationSchema = z
  .object({
    id: z.uuid(),
    visitId: z.uuid(),
    vaccineCode: z.enum(VACCINE_CODES),
    vaccineName: LocalizedTextSchema,
    productName: z.string().nullable(),
    batchNumber: z.string().nullable(),
    administeredAt: Timestamp,
    nextDueAt: Timestamp.nullable(),
  })
  .meta({ id: 'Vaccination' });

export const AttachmentSchema = z
  .object({
    id: z.uuid(),
    fileName: z.string(),
    contentType: z.string(),
    sizeBytes: z.number().int(),
    status: z.enum(['PENDING_UPLOAD', 'READY', 'REJECTED']),
    createdAt: Timestamp,
  })
  .meta({ id: 'Attachment' });

export const VisitSchema = z
  .object({
    id: z.uuid(),
    petId: z.uuid(),
    clinic: z.object({ id: z.uuid(), name: LocalizedTextSchema }),
    vet: z.object({ id: z.uuid(), firstName: z.string(), lastName: z.string() }),
    visitedAt: Timestamp,
    status: z.enum(['FINAL', 'AMENDED', 'ENTERED_IN_ERROR']),
    statusAt: Timestamp.nullable(),
    statusReason: z.string().nullable(),
    supersedesId: z.uuid().nullable(),
    supersededById: z.uuid().nullable(),
    changeReason: z.string().nullable(),
    reason: z.string().nullable(),
    diagnosis: z.string().nullable(),
    treatment: z.string().nullable(),
    notes: z.string().nullable(),
    weightGrams: z.number().int().nullable(),
    contentAvailable: z
      .boolean()
      .meta({ description: 'false if the encrypted content was destroyed (crypto-shredded)' }),
    vaccinations: z.array(VaccinationSchema),
    attachments: z.array(AttachmentSchema),
    createdAt: Timestamp,
  })
  .meta({ id: 'Visit' });

export const VisitPageSchema = z.object({ items: z.array(VisitSchema), nextCursor: z.string().nullable() });

export const GrantBody = z
  .object({
    clinicId: z.uuid(),
    canWrite: z.boolean().default(true),
    expiresAt: z.iso
      .datetime({ offset: true })
      .refine((t) => new Date(t).getTime() > Date.now(), 'Must be in the future')
      .optional(),
  })
  .meta({ id: 'AccessGrantRequest' });

export const GrantSchema = z
  .object({
    id: z.uuid(),
    kind: z.enum(['OWNER', 'EMERGENCY']),
    clinic: z.object({ id: z.uuid(), name: LocalizedTextSchema }),
    canWrite: z.boolean(),
    emergencyReason: z.string().nullable().meta({ description: 'The vet’s justification, for EMERGENCY grants' }),
    reviewOutcome: z.enum(['APPROPRIATE', 'INAPPROPRIATE']).nullable(),
    status: z.enum(['ACTIVE', 'EXPIRED', 'REVOKED']),
    expiresAt: Timestamp.nullable(),
    revokedAt: Timestamp.nullable(),
    createdAt: Timestamp,
  })
  .meta({ id: 'AccessGrant' });

export const GrantParams = z.object({ petId: z.uuid(), grantId: z.uuid() });

export const AttachmentUploadBody = z
  .object({
    clinicId: z.uuid(),
    fileName: Text(200).refine((n) => !/[\\/\p{Cc}]/u.test(n), 'Invalid file name'),
    contentType: z.enum([
      'application/pdf',
      'image/jpeg',
      'image/png',
      'image/webp',
      'image/heic',
      'application/dicom',
    ]),
    sizeBytes: z
      .number()
      .int()
      .min(1)
      .max(25 * 1024 * 1024),
  })
  .meta({ id: 'AttachmentUploadRequest' });

export const AttachmentUploadSchema = z
  .object({
    attachment: AttachmentSchema,
    upload: z.object({
      url: z.string(),
      method: z.literal('PUT'),
      headers: z.record(z.string(), z.string()),
      expiresAt: Timestamp,
    }),
  })
  .meta({ id: 'AttachmentUpload' });

export const ActingClinicBody = z.object({ clinicId: z.uuid() });

export const DownloadUrlSchema = z
  .object({ url: z.string(), expiresAt: Timestamp })
  .meta({ id: 'DownloadUrl', description: 'Signed URL valid for 5 minutes' });

export const PatientSchema = z
  .object({
    petId: z.uuid(),
    name: z.string(),
    species: z.string(),
    breed: z.string().nullable(),
    dateOfBirth: z.string().nullable(),
    microchipNumber: z.string().nullable(),
    owner: z
      .object({ firstName: z.string(), lastName: z.string(), phone: z.string().nullable(), email: z.string() })
      .nullable(),
    organization: z
      .object({ name: LocalizedTextSchema, phone: z.string() })
      .nullable()
      .meta({ description: 'Set for pets held by a shelter' }),
    grant: z.object({ id: z.uuid(), canWrite: z.boolean(), expiresAt: Timestamp.nullable(), createdAt: Timestamp }),
    lastVisitAt: Timestamp.nullable().meta({ description: 'Latest visit at this clinic' }),
    nextVaccineDueAt: Timestamp.nullable().meta({ description: 'Earliest next dose due, from the shared history' }),
    openTasks: z.number().int().meta({ description: 'Open clinic tasks about this pet' }),
    balanceDueAgorot: z.number().int().meta({ description: 'Sum of issued, unpaid invoices at this clinic' }),
  })
  .meta({ id: 'Patient' });

export const PatientsQuery = z.object({
  q: z.string().trim().min(1).max(100).optional().meta({ description: 'Pet name, microchip number or owner phone' }),
  sort: z
    .enum(['name', 'lastVisit', 'due'])
    .optional()
    .meta({ description: 'Default: most recently shared first. lastVisit: latest first; due: soonest vaccine first' }),
});

export const ChipLookupQuery = z
  .object({
    chip: z
      .string()
      .regex(/^[0-9]{15}$/, 'Microchip number must be 15 digits')
      .optional(),
    member: z
      .string()
      .trim()
      .regex(/^[0-9a-fA-F]{4} ?[0-9a-fA-F]{4}$/, 'Member number is 8 hexadecimal characters')
      .optional()
      .meta({ description: 'PetAuto member number (the last 8 characters of the pet id), instead of chip' }),
    clinicId: z.uuid().optional().meta({ description: 'Vets: the clinic you are acting for' }),
  })
  .refine((q) => (q.chip ? 1 : 0) + (q.member ? 1 : 0) === 1, { message: 'Give exactly one of chip or member' });

export const ChipLookupSchema = z
  .object({
    petId: z.uuid(),
    name: z.string(),
    species: z.string(),
    breed: z.string().nullable(),
    sex: z.string(),
    clinicHasAccess: z.boolean().meta({ description: 'Whether the acting clinic holds an active grant for this pet' }),
  })
  .meta({ id: 'ChipLookupResult', description: 'Deliberately minimal: no owner details.' });

export const AccessLogEntrySchema = z
  .object({
    at: Timestamp,
    action: z.string(),
    outcome: z.enum(['ALLOWED', 'DENIED']),
    resourceType: z.string(),
    actor: z.object({ role: z.string(), name: z.string().nullable() }),
    clinic: z.object({ id: z.uuid(), name: LocalizedTextSchema }).nullable(),
  })
  .meta({ id: 'AccessLogEntry' });

export const AccessLogQuery = z.object({
  cursor: CursorQuerySchema,
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const EmergencyAccessBody = z
  .object({
    clinicId: z.uuid(),
    reason: z
      .string()
      .trim()
      .min(10)
      .max(500)
      .meta({ description: 'Why the owner’s permission can’t be obtained. Shown to the owner and reviewers.' }),
  })
  .meta({ id: 'EmergencyAccessRequest' });

export const EmergencyAccessSchema = z
  .object({ grantId: z.uuid(), expiresAt: Timestamp })
  .meta({ id: 'EmergencyAccess', description: 'Full history, read and write, until expiresAt' });

export const EmergencyReviewItemSchema = z
  .object({
    grantId: z.uuid(),
    petId: z.uuid(),
    clinic: z.object({ id: z.uuid(), name: LocalizedTextSchema }),
    vet: z.object({ id: z.uuid(), firstName: z.string(), lastName: z.string() }),
    reason: z.string().nullable(),
    openedAt: Timestamp,
    expiresAt: Timestamp.nullable(),
    revokedAt: Timestamp.nullable(),
    reviewOutcome: z.enum(['APPROPRIATE', 'INAPPROPRIATE']).nullable(),
    reviewNote: z.string().nullable(),
  })
  .meta({ id: 'EmergencyAccessReviewItem' });

export const EmergencyReviewBody = z
  .object({ outcome: z.enum(['APPROPRIATE', 'INAPPROPRIATE']), note: z.string().trim().max(1000).optional() })
  .meta({ id: 'EmergencyReview', description: 'INAPPROPRIATE revokes the access immediately if still active' });
