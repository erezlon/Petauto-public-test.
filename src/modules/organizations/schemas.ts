import { z } from 'zod';
import { LocalizedTextSchema } from '../../lib/i18n/index.js';
import { Timestamp } from '../../openapi/schemas.js';
import { EmailSchema, IsraeliPhoneSchema } from '../auth/schemas.js';

/** Israeli amuta (non-profit) registration numbers: 9 digits starting with 58. */
export const AmutaNumberSchema = z
  .string()
  .trim()
  .transform((s) => s.replace(/[-\s]/g, ''))
  .pipe(z.string().regex(/^58\d{7}$/, 'Amuta numbers are 9 digits starting with 58'));

export const CreateOrganizationBody = z
  .object({
    name: LocalizedTextSchema,
    type: z.enum(['AMUTA', 'MUNICIPAL', 'OTHER']),
    registrationNumber: z.string().trim().min(3).max(30).optional(),
    phone: IsraeliPhoneSchema,
    email: EmailSchema,
    website: z
      .url({ protocol: /^https$/ })
      .max(300)
      .optional(),
    citySlug: z
      .string()
      .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
      .optional(),
  })
  .superRefine((b, ctx) => {
    if (b.type === 'AMUTA' && !AmutaNumberSchema.safeParse(b.registrationNumber ?? '').success) {
      ctx.addIssue({
        code: 'custom',
        message: 'Amutot must give their registration number (58-XXXXXXX)',
        path: ['registrationNumber'],
      });
    }
  })
  .meta({
    id: 'CreateOrganizationRequest',
    description: 'Applies for verification. Only verified organizations can hold pets.',
  });

export const OrganizationSchema = z
  .object({
    id: z.uuid(),
    name: LocalizedTextSchema,
    type: z.enum(['AMUTA', 'MUNICIPAL', 'OTHER']),
    registrationNumber: z.string().nullable(),
    phone: z.string(),
    email: z.string(),
    website: z.string().nullable(),
    citySlug: z.string().nullable(),
    status: z.enum(['PENDING', 'VERIFIED', 'REJECTED', 'SUSPENDED']),
    createdAt: Timestamp,
  })
  .meta({ id: 'Organization' });

export const OrgParams = z.object({ orgId: z.uuid() });
export const OrgPetParams = z.object({ orgId: z.uuid(), petId: z.uuid() });
export const OrgStaffParams = z.object({ orgId: z.uuid(), userId: z.uuid() });

export const OrgStaffBody = z
  .object({ email: EmailSchema, role: z.enum(['ORG_ADMIN', 'ORG_MEMBER']) })
  .meta({ id: 'AddOrganizationStaffRequest' });
export const OrgStaffSchema = z
  .object({
    userId: z.uuid(),
    firstName: z.string(),
    lastName: z.string(),
    email: z.string(),
    role: z.enum(['ORG_ADMIN', 'ORG_MEMBER']),
    since: Timestamp,
  })
  .meta({ id: 'OrganizationStaffMember' });

export const AdoptBody = z
  .object({ adopterEmail: EmailSchema.meta({ description: 'Must be a registered PetAuto user' }) })
  .meta({ id: 'AdoptionRequest' });

export const OrgReviewBody = z
  .object({ decision: z.enum(['VERIFIED', 'REJECTED', 'SUSPENDED']) })
  .meta({ id: 'OrganizationReview' });

export const MyOrgSchema = z
  .object({ organization: OrganizationSchema, role: z.enum(['ORG_ADMIN', 'ORG_MEMBER']) })
  .meta({ id: 'MyOrganization' });
