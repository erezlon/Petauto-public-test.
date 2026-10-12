import { z } from 'zod';
import { badRequest } from './errors.js';

/** Opaque keyset cursors: base64url JSON validated on the way back in. */
export const encodeCursor = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString('base64url');

export function decodeCursor<T extends z.ZodType>(schema: T, cursor: string | undefined): z.infer<T> | undefined {
  if (cursor === undefined) return undefined;
  try {
    return schema.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')));
  } catch {
    throw badRequest([{ path: 'query.cursor', message: 'Invalid cursor' }]);
  }
}

export const CursorQuerySchema = z
  .string()
  .max(500)
  .optional()
  .meta({ description: 'Opaque cursor from the previous page' });
