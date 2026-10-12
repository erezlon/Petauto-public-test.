import { loadConfig, type Config } from './config/env.js';
import type { Deps } from './deps.js';
import { createJwtService, generateDevKeyPair } from './lib/auth/jwt.js';
import { createPasswordHasher } from './lib/auth/passwords.js';
import { createDb } from './lib/db.js';
import { createLogger } from './lib/logger.js';
import { createLogMailer } from './lib/mail/mailer.js';
import { createS3Storage } from './lib/storage/storage.js';

/** Wires real implementations from the environment. */
export async function createDeps(config: Config = loadConfig()): Promise<Deps> {
  const logger = createLogger(config.LOG_LEVEL, config.NODE_ENV === 'development');
  let keys = {
    privateKeyPem: config.JWT_PRIVATE_KEY ?? '',
    publicKeyPem: config.JWT_PUBLIC_KEY ?? '',
  };
  if (!keys.privateKeyPem || !keys.publicKeyPem) {
    logger.warn('JWT keys not configured; using an ephemeral key pair (tokens die with the process)');
    keys = await generateDevKeyPair();
  }
  return {
    config,
    logger,
    db: createDb(config.DATABASE_URL),
    storage: createS3Storage({
      bucket: config.S3_BUCKET,
      region: config.S3_REGION,
      endpoint: config.S3_ENDPOINT,
      forcePathStyle: config.S3_FORCE_PATH_STYLE,
    }),
    mailer: createLogMailer(logger, config.NODE_ENV !== 'production'),
    passwords: createPasswordHasher(config.PASSWORD_HASH_PROFILE),
    jwt: await createJwtService({
      ...keys,
      issuer: config.JWT_ISSUER,
      audience: config.JWT_AUDIENCE,
      ttlSec: config.ACCESS_TOKEN_TTL_SEC,
    }),
  };
}
