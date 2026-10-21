import { z } from 'zod';
import { TRIAGE_IMAGE_TYPES, TRIAGE_URGENCIES, TriageResultSchema } from '../../lib/ai/provider.js';
import { Timestamp } from '../../openapi/schemas.js';

/** Decoded size of one photo. */
export const MAX_IMAGE_BYTES = 1_572_864; // 1.5 MB
export const MAX_IMAGES = 4;
/** Base64 of MAX_IMAGE_BYTES, rounded up to whole quads. */
const MAX_IMAGE_BASE64_CHARS = Math.ceil(MAX_IMAGE_BYTES / 3) * 4;

export const TriageImageBody = z
  .object({
    contentType: z.enum(TRIAGE_IMAGE_TYPES),
    dataBase64: z
      .string()
      .min(1)
      .max(MAX_IMAGE_BASE64_CHARS, `Each photo may be at most ${MAX_IMAGE_BYTES} bytes`)
      .regex(/^[A-Za-z0-9+/]+={0,2}$/, 'Not base64'),
  })
  .meta({ id: 'TriageImage' });

export const CreateTriageBody = z
  .object({
    clinicId: z.uuid().meta({ description: 'The clinic you are acting for' }),
    description: z.string().trim().min(10).max(4000).meta({ description: 'The case: history, signs, findings' }),
    images: z
      .array(TriageImageBody)
      .max(MAX_IMAGES)
      .default([])
      .meta({ description: `Up to ${MAX_IMAGES} photos (JPEG, PNG or WebP, each at most 1.5 MB decoded)` }),
  })
  .meta({ id: 'CreateTriageRequest' });
export type CreateTriageBody = z.infer<typeof CreateTriageBody>;

export const TriageParams = z.object({ petId: z.uuid(), triageId: z.uuid() });

export const TriageNoteSchema = z
  .object({
    id: z.uuid(),
    petId: z.uuid(),
    clinicId: z.uuid(),
    vet: z.object({ id: z.uuid(), firstName: z.string(), lastName: z.string() }),
    description: z.string(),
    result: TriageResultSchema,
    images: z.array(z.object({ url: z.string().meta({ description: 'Signed GET URL, valid for 5 minutes' }) })),
    urgency: z.enum(TRIAGE_URGENCIES),
    model: z.string(),
    createdAt: Timestamp,
    disclaimer: z.string().meta({ description: 'Localized: AI decision support for the vet, not a diagnosis' }),
  })
  .meta({ id: 'TriageNote' });
