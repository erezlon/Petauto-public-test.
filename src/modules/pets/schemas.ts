import { z } from 'zod';
import { Timestamp } from '../../openapi/schemas.js';

export const SpeciesSchema = z
  .enum(['DOG', 'CAT', 'RABBIT', 'BIRD', 'REPTILE', 'RODENT', 'OTHER'])
  .meta({ id: 'Species' });
export const SexSchema = z.enum(['MALE', 'FEMALE', 'UNKNOWN']).meta({ id: 'Sex' });

export const MicrochipSchema = z
  .string()
  .trim()
  .regex(/^[0-9]{15}$/, 'Microchip number must be 15 digits (ISO 11784/11785)')
  .meta({ example: '376098100123456' });

const DateOnly = z.iso.date().meta({ description: 'YYYY-MM-DD' });

export const DateOfBirthSchema = DateOnly.refine(
  (d) => d <= new Date().toISOString().slice(0, 10),
  'Date of birth is in the future',
).refine((d) => d >= '1980-01-01', 'Date of birth is too far in the past');

const PetFields = {
  name: z.string().trim().min(1).max(50),
  species: SpeciesSchema,
  breed: z.string().trim().min(1).max(80).nullable(),
  sex: SexSchema,
  neutered: z.boolean().nullable(),
  dateOfBirth: DateOfBirthSchema.nullable(),
  dobIsEstimate: z.boolean(),
  microchipNumber: MicrochipSchema.nullable(),
  emergencyAccessAllowed: z.boolean().meta({
    description: 'Whether vets may open this pet’s records in an emergency without your grant (you are notified)',
  }),
};

export const CreatePetBody = z
  .object({
    ...PetFields,
    breed: PetFields.breed.optional(),
    sex: PetFields.sex.default('UNKNOWN'),
    neutered: PetFields.neutered.optional(),
    dateOfBirth: PetFields.dateOfBirth.optional(),
    dobIsEstimate: PetFields.dobIsEstimate.default(false),
    microchipNumber: PetFields.microchipNumber.optional(),
    emergencyAccessAllowed: PetFields.emergencyAccessAllowed.default(true),
  })
  .strict()
  .meta({ id: 'CreatePetRequest' });

export const UpdatePetBody = z
  .object({ ...PetFields, listedForSponsorship: z.boolean().meta({ description: 'Organization pets only' }) })
  .partial()
  .strict()
  .refine((b) => Object.keys(b).length > 0, 'At least one field is required')
  .meta({ id: 'UpdatePetRequest' });

export const PetSchema = z
  .object({
    id: z.uuid(),
    ownerId: z.uuid().nullable(),
    organizationId: z.uuid().nullable().meta({ description: 'Set when a verified organization holds the pet' }),
    listedForSponsorship: z.boolean(),
    name: z.string().meta({
      description: 'User-entered; may be in any script. Render with dir="auto".',
    }),
    species: SpeciesSchema,
    breed: z.string().nullable(),
    sex: SexSchema,
    neutered: z.boolean().nullable(),
    dateOfBirth: DateOnly.nullable(),
    dobIsEstimate: z.boolean(),
    microchipNumber: z.string().nullable(),
    emergencyAccessAllowed: z.boolean(),
    photoUrl: z.string().nullable().meta({ description: 'Short-lived signed URL (5 minutes)' }),
    createdAt: Timestamp,
    updatedAt: Timestamp,
  })
  .meta({ id: 'Pet' });

export const PetIdParams = z.object({ petId: z.uuid() });

export const PHOTO_CONTENT_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic'] as const;
export const PHOTO_MAX_BYTES = 5 * 1024 * 1024;

export const PhotoUploadBody = z
  .object({
    contentType: z.enum(PHOTO_CONTENT_TYPES),
    sizeBytes: z.number().int().min(1).max(PHOTO_MAX_BYTES),
  })
  .meta({ id: 'PhotoUploadRequest' });

export const PhotoUploadSchema = z
  .object({
    key: z.string().meta({
      description: 'Pass to PUT /v1/pets/{petId}/photo after uploading',
    }),
    upload: z.object({
      url: z.string(),
      method: z.literal('PUT'),
      headers: z.record(z.string(), z.string()).meta({ description: 'Send exactly these headers with the upload' }),
      expiresAt: Timestamp,
    }),
  })
  .meta({ id: 'PhotoUpload' });

export const SetPhotoBody = z.object({ key: z.string().min(1).max(300) }).meta({ id: 'SetPhotoRequest' });
