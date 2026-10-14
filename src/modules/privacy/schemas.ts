import { z } from 'zod';
import { PageQuery, Timestamp } from '../../openapi/schemas.js';

export const DataRequestSchema = z
  .object({
    id: z.uuid(),
    type: z.enum(['EXPORT', 'ERASURE']),
    status: z.enum(['PENDING', 'PROCESSING', 'COMPLETED', 'CANCELLED', 'FAILED']),
    executeAfter: Timestamp.meta({
      description: 'For erasure: end of the grace period; cancellable until then',
    }),
    createdAt: Timestamp,
    completedAt: Timestamp.nullable(),
    downloadUrl: z.string().nullable().meta({
      description: 'Completed exports only; signed URL valid for 15 minutes',
    }),
  })
  .meta({ id: 'DataRequest' });

export const AdminDataRequestSchema = DataRequestSchema.omit({
  downloadUrl: true,
})
  .extend({ userId: z.uuid(), error: z.string().nullable() })
  .meta({ id: 'AdminDataRequest' });

export const ErasureBody = z
  .object({
    password: z.string().min(1).max(128).meta({ description: 'Re-authentication' }),
  })
  .meta({ id: 'ErasureRequest' });

export const AdminDataRequestsQuery = PageQuery.extend({
  status: z.enum(['PENDING', 'PROCESSING', 'COMPLETED', 'CANCELLED', 'FAILED']).optional(),
  type: z.enum(['EXPORT', 'ERASURE']).optional(),
});
