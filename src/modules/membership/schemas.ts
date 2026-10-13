import { z } from 'zod';
import { LocalizedTextSchema } from '../../lib/i18n/index.js';
import { Timestamp } from '../../openapi/schemas.js';
import { Money } from '../rewards/schemas.js';
import { SpeciesSchema } from '../pets/schemas.js';
import { SERVICE_CATEGORIES } from '../clinics/schemas.js';

const CoverageRuleIn = z.object({
  serviceCategory: z.enum(SERVICE_CATEGORIES),
  coveragePercent: z.number().int().min(0).max(100),
  perVisitDeductibleAgorot: z.number().int().min(0).default(0),
  annualCapAgorot: z.number().int().positive().nullable().default(null),
  waitingPeriodDays: z.number().int().min(0).max(365).default(0),
  excludesPreexisting: z.boolean().default(true),
});

export const CoverageRuleSchema = z
  .object({
    serviceCategory: z.string(),
    coveragePercent: z.number().int(),
    perVisitDeductible: Money,
    annualCap: Money.nullable(),
    waitingPeriodDays: z.number().int(),
    excludesPreexisting: z.boolean(),
  })
  .meta({ id: 'CoverageRule' });

export const PlanSchema = z
  .object({
    id: z.uuid(),
    code: z.string(),
    name: LocalizedTextSchema,
    description: LocalizedTextSchema.nullable(),
    price: Money.meta({ description: 'Per pet, per interval, before multi-pet discount' }),
    interval: z.enum(['MONTH', 'YEAR']),
    species: z.array(SpeciesSchema).meta({ description: 'Empty = all species' }),
    maxEntryAgeMonths: z.number().int().nullable(),
    insured: z.boolean().meta({ description: 'Backed by a licensed insurance partner (otherwise perks only)' }),
    active: z.boolean(),
    coverage: z.array(CoverageRuleSchema),
    multiPetDiscounts: z.array(z.object({ fromCount: z.number().int(), discountPercent: z.number().int() })),
  })
  .meta({ id: 'MembershipPlan' });

export const CreatePlanBody = z
  .object({
    code: z.string().regex(/^[A-Z0-9_]{2,40}$/),
    name: LocalizedTextSchema,
    description: LocalizedTextSchema.optional(),
    priceAgorot: z.number().int().positive().max(10_000_000),
    interval: z.enum(['MONTH', 'YEAR']),
    species: z.array(SpeciesSchema).default([]),
    maxEntryAgeMonths: z.number().int().positive().max(360).optional(),
    partnerCode: z
      .string()
      .regex(/^[a-z0-9-]{2,40}$/)
      .optional(),
    coverage: z
      .array(CoverageRuleIn)
      .max(20)
      .refine((r) => new Set(r.map((x) => x.serviceCategory)).size === r.length, 'One rule per service category')
      .default([]),
  })
  .meta({ id: 'CreatePlanRequest' });

export const UpdatePlanBody = z
  .object({
    name: LocalizedTextSchema,
    description: LocalizedTextSchema.nullable(),
    priceAgorot: z.number().int().positive().max(10_000_000).meta({ description: 'Applies to new enrollments only' }),
    active: z.boolean(),
    maxEntryAgeMonths: z.number().int().positive().max(360).nullable(),
  })
  .partial()
  .strict()
  .refine((b) => Object.keys(b).length > 0, 'Nothing to update')
  .meta({ id: 'UpdatePlanRequest' });

export const PricingRulesBody = z
  .object({
    rules: z
      .array(z.object({ fromCount: z.number().int().min(2).max(50), discountPercent: z.number().int().min(1).max(50) }))
      .max(10)
      .refine((r) => new Set(r.map((x) => x.fromCount)).size === r.length, 'One rule per fromCount'),
  })
  .meta({ id: 'PricingRulesRequest', description: 'Replaces the global multi-pet discount rules' });

export const QuoteBody = z.object({ planId: z.uuid(), petIds: z.array(z.uuid()).min(1).max(20) }).meta({
  id: 'MembershipQuoteRequest',
  description: 'Your pets, or pets listed for sponsorship. Discounts count memberships you already pay for.',
});

export const QuoteSchema = z
  .object({
    plan: z.object({ id: z.uuid(), code: z.string(), interval: z.enum(['MONTH', 'YEAR']) }),
    existingMemberships: z.number().int(),
    lines: z.array(
      z.object({
        petId: z.uuid(),
        eligible: z.boolean(),
        reason: z.string().nullable(),
        position: z.number().int().nullable(),
        basePrice: Money,
        discountPercent: z.number().int(),
        price: Money.nullable(),
      }),
    ),
    total: Money.meta({ description: 'Per interval, eligible pets only' }),
  })
  .meta({ id: 'MembershipQuote' });

export const CoverageCheckBody = z
  .object({
    planId: z.uuid(),
    serviceCode: z
      .string()
      .regex(/^[A-Z_]{2,40}$/)
      .optional(),
    serviceCategory: z.enum(SERVICE_CATEGORIES).optional(),
    amountAgorot: z.number().int().positive().max(100_000_000),
    membershipStartDate: z.iso.date().optional().meta({ description: 'Defaults to today' }),
    visitDate: z.iso.date().optional().meta({ description: 'Defaults to today' }),
  })
  .refine((b) => !!b.serviceCode !== !!b.serviceCategory, 'Give exactly one of serviceCode or serviceCategory')
  .meta({ id: 'CoverageCheckRequest' });

export const CoverageCheckSchema = z
  .object({
    covered: z.boolean(),
    reason: z.string().nullable(),
    planPays: Money,
    ownerPays: Money,
    notes: z.array(z.string()),
    disclaimer: z.string(),
  })
  .meta({ id: 'CoverageEstimate', description: 'Illustrative only. Not a claim decision.' });

export const MembershipSchema = z
  .object({
    id: z.uuid(),
    petId: z.uuid(),
    plan: z.object({ id: z.uuid(), code: z.string(), name: LocalizedTextSchema }),
    payerUserId: z.uuid(),
    sponsored: z.boolean(),
    status: z.enum(['PENDING', 'ACTIVE', 'LAPSED', 'CANCELLED']),
    basePrice: Money,
    discountPercent: z.number().int(),
    price: Money,
    interval: z.enum(['MONTH', 'YEAR']),
    startsAt: Timestamp.nullable(),
    endsAt: Timestamp.nullable(),
    renews: z.boolean(),
    insured: z.boolean(),
    externalPolicyRef: z.string().nullable(),
    createdAt: Timestamp,
  })
  .meta({ id: 'Membership' });

export const EnrollBody = z.object({ planId: z.uuid() }).meta({ id: 'EnrollRequest' });

export const SponsorableSchema = z
  .object({
    petId: z.uuid(),
    name: z.string(),
    species: SpeciesSchema,
    breed: z.string().nullable(),
    sex: z.string(),
    dateOfBirth: z.string().nullable(),
    photoUrl: z.string().nullable(),
    organization: z.object({ id: z.uuid(), name: LocalizedTextSchema, citySlug: z.string().nullable() }),
  })
  .meta({ id: 'SponsorablePet' });

export const SponsorshipSchema = z
  .object({
    id: z.uuid(),
    petId: z.uuid(),
    petName: z.string(),
    organization: z.object({ id: z.uuid(), name: LocalizedTextSchema }),
    status: z.enum(['ACTIVE', 'ENDED', 'ADOPTED']),
    membership: MembershipSchema,
    startedAt: Timestamp,
    endedAt: Timestamp.nullable(),
  })
  .meta({ id: 'Sponsorship' });
