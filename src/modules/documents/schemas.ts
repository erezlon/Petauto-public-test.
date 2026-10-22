import { z } from 'zod';
import { InvoiceStatusSchema } from '../billing/schemas.js';

export const ClinicIdParams = z.object({ clinicId: z.uuid() });
export const PetIdParams = z.object({ petId: z.uuid() });
export const ClinicPetParams = ClinicIdParams.extend({ petId: z.uuid() });

export const CertificateQuery = z.object({
  clinicId: z
    .uuid()
    .optional()
    .meta({ description: 'Clinic staff: the clinic you are acting for (issues the certificate). Owners: omit.' }),
});

export const InvoicesCsvQuery = z.object({
  status: InvoiceStatusSchema.optional(),
  from: z.iso.date().optional().meta({ description: 'Invoice date (issued, or created while draft) from, YYYY-MM-DD' }),
  to: z.iso.date().optional().meta({ description: 'Invoice date to (inclusive), YYYY-MM-DD' }),
});

export const SendAllRecallsBody = z
  .object({
    days: z.coerce.number().int().min(0).max(365).default(30).meta({ description: 'Due within this many days' }),
  })
  .strict()
  .meta({ id: 'SendAllRecallsRequest' });

export const SendAllRecallsSchema = z
  .object({
    sent: z.number().int().meta({ description: 'Recalls sent now' }),
    skipped: z.number().int().meta({ description: 'Rows reminded in the last 14 days' }),
  })
  .meta({ id: 'SendAllRecallsResult' });

export const ContactOwnerSchema = z
  .object({ conversationId: z.uuid() })
  .meta({ id: 'ContactOwnerResult', description: 'The one-to-one conversation between you and the pet’s owner' });
