import { z } from 'zod';
import { LocaleSchema, LocalizedTextSchema } from '../../lib/i18n/index.js';
import { PageQuery, Timestamp } from '../../openapi/schemas.js';
import { PhoneSchema, NameSchema } from '../auth/schemas.js';

export const VetProfileSchema = z
  .object({
    licenseNumber: z.string(),
    status: z.enum(['PENDING', 'VERIFIED', 'REJECTED']),
    bio: LocalizedTextSchema.nullable(),
    reviewedAt: Timestamp.nullable(),
  })
  .meta({ id: 'VetProfile' });

export const MeSchema = z
  .object({
    id: z.uuid(),
    email: z.string(),
    emailVerified: z.boolean(),
    phone: z.string().nullable().meta({ description: 'E.164' }),
    firstName: z.string(),
    lastName: z.string(),
    photoUrl: z.string().nullable().meta({ description: 'Signed link to the profile photo, short-lived' }),
    locale: LocaleSchema,
    country: z.string().meta({ description: 'ISO 3166-1 alpha-2' }),
    currency: z.string().meta({ description: 'ISO 4217; prices are shown in it, charges stay in ILS' }),
    platformRole: z.enum(['USER', 'PLATFORM_ADMIN']),
    status: z.enum(['ACTIVE', 'SUSPENDED', 'PENDING_ERASURE', 'ERASED']),
    vetProfile: VetProfileSchema.nullable(),
    createdAt: Timestamp,
  })
  .meta({ id: 'Me' });

const KNOWN_CURRENCIES = new Set(Intl.supportedValuesOf('currency'));
export const CountrySchema = z
  .string()
  .regex(/^[A-Z]{2}$/, 'ISO 3166-1 alpha-2 country code, e.g. IL')
  .meta({ example: 'IL' });
export const CurrencySchema = z
  .string()
  .refine((c) => KNOWN_CURRENCIES.has(c), 'ISO 4217 currency code, e.g. ILS')
  .meta({ example: 'EUR' });

export const UpdateMeBody = z
  .object({
    firstName: NameSchema.optional(),
    lastName: NameSchema.optional(),
    phone: PhoneSchema.nullable().optional(),
    locale: LocaleSchema.optional(),
    country: CountrySchema.optional(),
    currency: CurrencySchema.optional(),
  })
  .strict()
  .refine((b) => Object.keys(b).length > 0, 'At least one field is required')
  .meta({
    id: 'UpdateMeRequest',
    description: 'E-mail changes are not supported in the MVP.',
  });

export const ConsentTypeSchema = z.enum([
  'TERMS_OF_SERVICE',
  'PRIVACY_POLICY',
  'MEDICAL_DATA_PROCESSING',
  'MARKETING',
  'AI_ASSISTANT',
]);

export const ConsentSchema = z
  .object({
    type: ConsentTypeSchema,
    version: z.string(),
    granted: z.boolean(),
    recordedAt: Timestamp,
  })
  .meta({ id: 'Consent' });

export const ConsentUpdateBody = z
  .object({
    type: ConsentTypeSchema,
    granted: z.boolean(),
  })
  .refine((b) => b.granted || (b.type !== 'TERMS_OF_SERVICE' && b.type !== 'PRIVACY_POLICY'), {
    message: 'The terms and the privacy policy can only be accepted; delete the account to withdraw',
    path: ['granted'],
  })
  .meta({
    id: 'ConsentUpdate',
    description:
      'Terms/Privacy consent cannot be withdrawn here; withdrawing them means closing the account (POST /v1/me/erasure).',
  });

export const VetProfileBody = z
  .object({
    licenseNumber: z
      .string()
      .trim()
      .regex(/^[0-9A-Za-z-]{2,20}$/, 'Invalid licence number'),
    bio: LocalizedTextSchema.optional(),
  })
  .meta({ id: 'VetProfileRequest' });

export const AdminUserSchema = MeSchema.omit({ vetProfile: true }).meta({
  id: 'AdminUser',
});

export const AdminUsersQuery = PageQuery.extend({
  q: z.string().trim().min(2).max(100).optional().meta({ description: 'Matches email, first or last name' }),
  status: z.enum(['ACTIVE', 'SUSPENDED', 'PENDING_ERASURE', 'ERASED']).optional(),
});

export const AdminUpdateUserBody = z
  .object({
    status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
    platformRole: z.enum(['USER', 'PLATFORM_ADMIN']).optional(),
  })
  .strict()
  .refine((b) => b.status !== undefined || b.platformRole !== undefined, 'Nothing to update')
  .meta({ id: 'AdminUpdateUser' });

export const VetReviewBody = z.object({ decision: z.enum(['VERIFIED', 'REJECTED']) }).meta({ id: 'VetReview' });

export const AdminVetsQuery = PageQuery.extend({
  status: z.enum(['PENDING', 'VERIFIED', 'REJECTED']).default('PENDING'),
});

export const AdminVetSchema = VetProfileSchema.extend({
  userId: z.uuid(),
  firstName: z.string(),
  lastName: z.string(),
  email: z.string().meta({ description: 'For adding the vet to a clinic' }),
  submittedAt: Timestamp,
}).meta({ id: 'AdminVet' });
