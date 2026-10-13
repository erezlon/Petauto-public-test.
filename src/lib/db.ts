import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';

export type Db = PrismaClient;

export function createDb(databaseUrl: string): Db {
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString: databaseUrl }),
  });
}

export { Prisma } from '../generated/prisma/client.js';

/**
 * Name of the unique index a write violated, if any. Covers Prisma model
 * calls (P2002) and raw SQL (P2010), both via the pg driver adapter.
 */
export function violatedUniqueIndex(err: unknown): string | null {
  const e = err as {
    code?: string;
    meta?: { driverAdapterError?: { cause?: { kind?: string; constraint?: { index?: string } } } };
  };
  const cause = e?.meta?.driverAdapterError?.cause;
  if (e?.code === 'P2002' || cause?.kind === 'UniqueConstraintViolation') return cause?.constraint?.index ?? '';
  return null;
}
