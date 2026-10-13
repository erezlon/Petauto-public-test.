import type { Config } from '../../src/config/env.js';
import { loadConfig } from '../../src/config/env.js';
import type { Deps } from '../../src/deps.js';
import { createJwtService, generateDevKeyPair } from '../../src/lib/auth/jwt.js';
import { createPasswordHasher } from '../../src/lib/auth/passwords.js';
import { randomBytes } from 'node:crypto';
import { createLocalKms } from '../../src/lib/crypto/kms.js';
import { createRecordCipher } from '../../src/lib/crypto/record-cipher.js';
import { createFakePaymentsProvider } from '../../src/lib/payments/fake.js';
import { createDb } from '../../src/lib/db.js';
import { createLogger } from '../../src/lib/logger.js';
import { createMemoryMailer } from '../../src/lib/mail/mailer.js';
import { createMemoryStorage } from '../../src/lib/storage/storage.js';

export type TestDeps = Deps & {
  mailer: ReturnType<typeof createMemoryMailer>;
  storage: ReturnType<typeof createMemoryStorage>;
  payments: ReturnType<typeof createFakePaymentsProvider>;
};

let keys: Awaited<ReturnType<typeof generateDevKeyPair>> | undefined;

export const testConfig = (overrides: Partial<Record<string, string>> = {}): Config =>
  loadConfig({
    NODE_ENV: 'test',
    LOG_LEVEL: process.env.TEST_LOG_LEVEL ?? 'silent',
    DATABASE_URL: process.env.DATABASE_URL_TEST ?? 'postgresql://petauto:petauto@localhost:5432/petauto_test',
    PASSWORD_HASH_PROFILE: 'fast',
    AUTH_RATE_LIMIT_MAX: '1000',
    RATE_LIMIT_MULTIPLIER: '100',
    ...overrides,
  });

/** Real database, in-memory storage and mailer, fast password hashing. */
export async function createTestDeps(config: Config = testConfig()): Promise<TestDeps> {
  keys ??= await generateDevKeyPair();
  const db = createDb(config.DATABASE_URL);
  return {
    config,
    logger: createLogger(config.LOG_LEVEL),
    db,
    cipher: createRecordCipher({ db, kms: createLocalKms(randomBytes(32)) }),
    payments: createFakePaymentsProvider(),
    storage: createMemoryStorage(),
    mailer: createMemoryMailer(),
    passwords: createPasswordHasher('fast'),
    jwt: await createJwtService({
      ...keys,
      issuer: config.JWT_ISSUER,
      audience: config.JWT_AUDIENCE,
      ttlSec: config.ACCESS_TOKEN_TTL_SEC,
    }),
  };
}
