import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';

export type Db = PrismaClient;

export function createDb(databaseUrl: string): Db {
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString: databaseUrl }),
  });
}

export { Prisma } from '../generated/prisma/client.js';

/** Name of the unique index a write violated (Prisma P2002 via the pg adapter), if any. */
export function violatedUniqueIndex(err: unknown): string | null {
  const e = err as {
    code?: string;
    meta?: {
      driverAdapterError?: { cause?: { constraint?: { index?: string } } };
    };
  };
  if (e?.code !== 'P2002') return null;
  return e.meta?.driverAdapterError?.cause?.constraint?.index ?? '';
}
