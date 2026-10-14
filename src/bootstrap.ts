import { loadConfig, type Config } from './config/env.js';
import type { Deps } from './deps.js';
import { createJwtService, generateDevKeyPair } from './lib/auth/jwt.js';
import { createPasswordHasher } from './lib/auth/passwords.js';
import { createAwsKms, createLocalKms } from './lib/crypto/kms.js';
import { createRecordCipher } from './lib/crypto/record-cipher.js';
import { createDb } from './lib/db.js';
import { createLogger } from './lib/logger.js';
import { createLogMailer } from './lib/mail/mailer.js';
import { createSesMailer } from './lib/mail/ses.js';
import { createFakePaymentsProvider } from './lib/payments/fake.js';
import { createStripePaymentsProvider } from './lib/payments/stripe.js';
import { createRedisRateLimitStore } from './lib/rate-limit.js';
import { createS3Storage } from './lib/storage/storage.js';

/** Wires real implementations from the environment. */
export async function createDeps(config: Config = loadConfig()): Promise<Deps> {
  const logger = createLogger(config.LOG_LEVEL, config.LOG_PRETTY);
  let keys = {
    privateKeyPem: config.JWT_PRIVATE_KEY ?? '',
    publicKeyPem: config.JWT_PUBLIC_KEY ?? '',
  };
  if (!keys.privateKeyPem || !keys.publicKeyPem) {
    logger.warn('JWT keys not configured; using an ephemeral key pair (tokens die with the process)');
    keys = await generateDevKeyPair();
  }
  const db = createDb(config.DATABASE_URL);
  const redis = config.REDIS_URL ? createRedisRateLimitStore(config.REDIS_URL, logger) : undefined;
  const kms =
    config.KMS_MODE === 'aws'
      ? createAwsKms({ keyId: config.KMS_KEY_ID, region: config.S3_REGION, endpoint: config.KMS_ENDPOINT })
      : createLocalKms(Buffer.from(config.LOCAL_KMS_MASTER_KEY!, 'base64'));
  return {
    config,
    logger,
    db,
    ...(redis ? { rateLimitStore: redis.factory, closeables: [{ close: () => redis.redis.quit() }] } : {}),
    cipher: createRecordCipher({ db, kms }),
    payments:
      config.PAYMENTS_PROVIDER === 'stripe'
        ? createStripePaymentsProvider({
            secretKey: config.STRIPE_SECRET_KEY!,
            webhookSecret: config.STRIPE_WEBHOOK_SECRET!,
          })
        : createFakePaymentsProvider(),
    storage: createS3Storage({
      bucket: config.S3_BUCKET,
      region: config.S3_REGION,
      endpoint: config.S3_ENDPOINT,
      publicEndpoint: config.S3_PUBLIC_ENDPOINT,
      forcePathStyle: config.S3_FORCE_PATH_STYLE,
    }),
    mailer:
      config.MAIL_PROVIDER === 'ses'
        ? createSesMailer({
            region: config.S3_REGION,
            from: config.MAIL_FROM,
            configurationSet: config.SES_CONFIGURATION_SET,
          })
        : createLogMailer(logger, config.NODE_ENV !== 'production'),
    passwords: createPasswordHasher(config.PASSWORD_HASH_PROFILE),
    jwt: await createJwtService({
      ...keys,
      issuer: config.JWT_ISSUER,
      audience: config.JWT_AUDIENCE,
      ttlSec: config.ACCESS_TOKEN_TTL_SEC,
    }),
  };
}
