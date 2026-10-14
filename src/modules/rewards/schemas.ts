import { z } from 'zod';
import { LatLngSchema } from '../../lib/geo.js';
import { Timestamp } from '../../openapi/schemas.js';
import { IsraeliPhoneSchema } from '../auth/schemas.js';
import { MAX_REWARD_AGOROT, MIN_REWARD_AGOROT } from './state.js';

export const Money = z
  .object({ amountAgorot: z.number().int(), currency: z.literal('ILS') })
  .meta({ id: 'Money', description: 'Integer agorot (₪1 = 100)' });

export const CreateReportBody = z
  .object({
    petId: z.uuid(),
    lastSeenAt: z.iso
      .datetime({ offset: true })
      .refine((t) => new Date(t).getTime() <= Date.now() + 5 * 60_000, 'Cannot be in the future'),
    location: LatLngSchema,
    description: z.string().trim().min(1).max(2000).optional(),
    rewardAgorot: z
      .number()
      .int()
      .min(MIN_REWARD_AGOROT, '₪50 minimum')
      .max(MAX_REWARD_AGOROT, '₪10,000 maximum')
      .optional()
      .meta({ description: 'Optional reward in agorot (₪50–₪10,000), held by the platform until the pet is returned' }),
    expiresInDays: z.number().int().min(1).max(90).default(30),
  })
  .strict()
  .meta({ id: 'CreateLostReportRequest' });

const PublicPet = z.object({
  name: z.string(),
  species: z.string(),
  breed: z.string().nullable(),
  sex: z.string(),
  photoUrl: z.string().nullable(),
});

export const PublicReportSchema = z
  .object({
    id: z.uuid(),
    status: z.enum(['OPEN', 'FOUND', 'CLOSED', 'EXPIRED']),
    pet: PublicPet,
    lastSeenAt: Timestamp,
    approximateLocation: LatLngSchema.meta({ description: 'Snapped to a ~300 m grid; the exact point is private' }),
    description: z.string().nullable(),
    reward: Money.nullable().meta({ description: 'Shown only once the funds are actually held' }),
    expiresAt: Timestamp,
    createdAt: Timestamp,
  })
  .meta({ id: 'LostReportPublic' });

export const NearbyReportSchema = PublicReportSchema.extend({
  distanceMeters: z.number().int().meta({ description: 'Approximate, rounded to 100 m' }),
}).meta({ id: 'LostReportNearby' });

export const OwnerReportSchema = PublicReportSchema.extend({
  petId: z.uuid(),
  exactLocation: LatLngSchema,
  rewardStatus: z
    .enum([
      'AWAITING_PAYMENT',
      'HELD',
      'RELEASE_PENDING',
      'RELEASED',
      'DISPUTED',
      'REFUND_PENDING',
      'REFUNDED',
      'CANCELLED',
    ])
    .nullable(),
  rewardId: z.uuid().nullable(),
  releaseEligibleAt: Timestamp.nullable(),
  claimsCount: z.number().int(),
}).meta({ id: 'LostReportOwner' });

export const CreatedReportSchema = z
  .object({
    report: OwnerReportSchema,
    payment: z
      .object({ provider: z.enum(['stripe', 'fake']), clientSecret: z.string() })
      .nullable()
      .meta({
        description: 'Complete the payment client-side (Stripe Payment Element). The reward is held once it succeeds.',
      }),
  })
  .meta({ id: 'CreatedLostReport' });

export const NearReportsQuery = z.object({
  lat: LatLngSchema.shape.lat,
  lng: LatLngSchema.shape.lng,
  radiusKm: z.coerce.number().gt(0).max(30).default(5),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const ReportParams = z.object({ reportId: z.uuid() });
export const ClaimParams = z.object({ reportId: z.uuid(), claimId: z.uuid() });

export const ClaimBody = z
  .object({
    message: z.string().trim().min(1).max(1000).meta({ description: 'Where and when you found the pet' }),
    contactPhone: IsraeliPhoneSchema.optional().meta({ description: 'Shared with the owner only' }),
  })
  .meta({ id: 'FinderClaimRequest' });

export const ClaimSchema = z
  .object({
    id: z.uuid(),
    reportId: z.uuid(),
    status: z.enum(['SUBMITTED', 'ACCEPTED', 'REJECTED', 'WITHDRAWN']),
    message: z.string().nullable(),
    finder: z
      .object({ firstName: z.string(), contactPhone: z.string().nullable() })
      .nullable()
      .meta({ description: 'Owner view only' }),
    createdAt: Timestamp,
    decidedAt: Timestamp.nullable(),
  })
  .meta({ id: 'FinderClaim' });

export const MyClaimSchema = ClaimSchema.extend({
  pet: z.object({ name: z.string(), species: z.string() }),
  reward: Money.nullable(),
  rewardStatus: z.string().nullable(),
}).meta({ id: 'MyFinderClaim' });

export const DisputeBody = z.object({ reason: z.string().trim().min(10).max(2000) }).meta({ id: 'OpenDisputeRequest' });

export const DisputeSchema = z
  .object({
    id: z.uuid(),
    rewardId: z.uuid(),
    reportId: z.uuid(),
    openedBy: z.enum(['OWNER', 'FINDER', 'PAYMENT_PROVIDER']),
    reason: z.string(),
    status: z.enum(['OPEN', 'RESOLVED_RELEASE', 'RESOLVED_REFUND', 'NOTED']),
    rewardStatus: z.string(),
    amount: Money,
    claims: z.array(z.object({ id: z.uuid(), status: z.string(), finderId: z.uuid(), message: z.string().nullable() })),
    resolutionNote: z.string().nullable(),
    createdAt: Timestamp,
  })
  .meta({ id: 'RewardDispute' });

export const ResolveDisputeBody = z
  .discriminatedUnion('outcome', [
    z.object({
      outcome: z.literal('RELEASE'),
      claimId: z.uuid().meta({ description: 'The claim to pay' }),
      note: z.string().trim().min(1).max(2000),
    }),
    z.object({ outcome: z.literal('REFUND'), note: z.string().trim().min(1).max(2000) }),
  ])
  .meta({ id: 'ResolveDisputeRequest' });

export const PayoutAccountSchema = z
  .object({
    provider: z.enum(['stripe', 'fake']),
    payoutsEnabled: z.boolean(),
    detailsSubmitted: z.boolean(),
    onboardingUrl: z.string().nullable().meta({ description: 'Present when onboarding is incomplete' }),
  })
  .meta({ id: 'PayoutAccount' });

export const AdminRewardSchema = z
  .object({
    id: z.uuid(),
    reportId: z.uuid(),
    status: z.string(),
    amount: Money,
    paymentId: z.string().nullable(),
    transferId: z.string().nullable(),
    refundId: z.string().nullable(),
    releaseEligibleAt: Timestamp.nullable(),
    refundEligibleAt: Timestamp.nullable(),
    createdAt: Timestamp,
    events: z.array(
      z.object({ from: z.string(), to: z.string(), event: z.string(), detail: z.string().nullable(), at: Timestamp }),
    ),
  })
  .meta({ id: 'AdminReward' });
