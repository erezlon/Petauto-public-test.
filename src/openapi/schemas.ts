import { z } from 'zod';

export const ProblemSchema = z
  .object({
    type: z.string(),
    title: z.string().meta({ description: 'Localized per Accept-Language (he, en, ar)' }),
    status: z.number().int(),
    code: z.string().meta({ description: 'Stable machine-readable error code' }),
    detail: z.string().optional(),
    errors: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
    requestId: z.string().optional(),
  })
  .meta({ id: 'Problem', description: 'RFC 9457 problem details' });

export const IdParams = z.object({ id: z.uuid() });

export const Timestamp = z.iso.datetime({ offset: true }).meta({ description: 'ISO-8601 timestamp (UTC)' });

export const PageQuery = z.object({
  cursor: z.uuid().optional().meta({ description: 'Opaque cursor from the previous page' }),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const page = <T extends z.ZodType>(item: T) =>
  z.object({ items: z.array(item), nextCursor: z.uuid().nullable() });
