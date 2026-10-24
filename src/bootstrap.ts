import { hkdfSync } from 'node:crypto';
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
import { createSmtpMailer } from './lib/mail/smtp.js';
import { createFakePaymentsProvider } from './lib/payments/fake.js';
import { createStripePaymentsProvider } from './lib/payments/stripe.js';
import { createRedisRateLimitStore } from './lib/rate-limit.js';
import { createAnthropicAssistant } from './lib/ai/anthropic.js';
import { createDbStorage } from './lib/storage/db-storage.js';
import { createS3Storage } from './lib/storage/storage.js';

/** DEMO_MODE: independent 32-byte keys derived from the one DEMO_SECRET. */
const demoKey = (secret: string, purpose: string) =>
  Buffer.from(hkdfSync('sha256', secret, 'petauto-demo', purpose, 32));

/** Wires real implementations from the environment. */
export async function createDeps(config: Config = loadConfig()): Promise<Deps> {
  const logger = createLogger(config.LOG_LEVEL, config.LOG_PRETTY);
  const demoSecret = config.DEMO_MODE ? config.DEMO_SECRET! : undefined;
  if (demoSecret) {
    logger.warn('DEMO_MODE: local encryption key, simulated payments, e-mails written to the log. Test data only.');
  }
  let keys: { privateKeyPem?: string; publicKeyPem?: string; demoHmacKey?: Uint8Array } = {
    privateKeyPem: config.JWT_PRIVATE_KEY ?? '',
    publicKeyPem: config.JWT_PUBLIC_KEY ?? '',
  };
  if (!keys.privateKeyPem || !keys.publicKeyPem) {
    if (demoSecret) {
      keys = { demoHmacKey: demoKey(demoSecret, 'jwt') };
    } else {
      logger.warn('JWT keys not configured; using an ephemeral key pair (tokens die with the process)');
      keys = await generateDevKeyPair();
    }
  }
  const db = createDb(config.DATABASE_URL);
  const redis = config.REDIS_URL ? createRedisRateLimitStore(config.REDIS_URL, logger) : undefined;
  const kms =
    config.KMS_MODE === 'aws'
      ? createAwsKms({ keyId: config.KMS_KEY_ID, region: config.S3_REGION, endpoint: config.KMS_ENDPOINT })
      : createLocalKms(
          demoSecret && !config.LOCAL_KMS_MASTER_KEY
            ? demoKey(demoSecret, 'kms')
            : Buffer.from(config.LOCAL_KMS_MASTER_KEY!, 'base64'),
        );
  let storage: Deps['storage'];
  let routers: Deps['routers'];
  if (demoSecret && !config.S3_ENDPOINT) {
    // Free hosting has no object store: keep files in Postgres behind signed links.
    const publicBaseUrl = config.PUBLIC_API_URL ?? config.RENDER_EXTERNAL_URL ?? `http://localhost:${config.PORT}`;
    const dbStorage = createDbStorage({
      db,
      publicBaseUrl,
      signingKey: demoKey(demoSecret, 'blobs'),
      maxUploadBytes: 25 * 1024 * 1024, // the attachment limit
    });
    logger.warn({ publicBaseUrl }, 'DEMO_MODE without S3_ENDPOINT: files are stored in the database');
    storage = dbStorage;
    routers = [{ path: '/v1/blobs', router: dbStorage.router }];
  } else {
    storage = createS3Storage({
      bucket: config.S3_BUCKET,
      region: config.S3_REGION,
      endpoint: config.S3_ENDPOINT,
      publicEndpoint: config.S3_PUBLIC_ENDPOINT,
      forcePathStyle: config.S3_FORCE_PATH_STYLE,
    });
  }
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
    storage,
    ...(routers ? { routers } : {}),
    ...(config.ANTHROPIC_API_KEY
      ? { ai: createAnthropicAssistant({ apiKey: config.ANTHROPIC_API_KEY, model: config.AI_MODEL }) }
      : {}),
    mailer:
      config.MAIL_PROVIDER === 'ses'
        ? createSesMailer({
            region: config.S3_REGION,
            from: config.MAIL_FROM,
            configurationSet: config.SES_CONFIGURATION_SET,
          })
        : config.MAIL_PROVIDER === 'smtp'
          ? createSmtpMailer({ url: config.SMTP_URL!, from: config.MAIL_FROM })
          : createLogMailer(logger, config.NODE_ENV !== 'production' || config.DEMO_MODE),
    passwords: createPasswordHasher(config.PASSWORD_HASH_PROFILE),
    jwt: await createJwtService({
      ...keys,
      issuer: config.JWT_ISSUER,
      audience: config.JWT_AUDIENCE,
      ttlSec: config.ACCESS_TOKEN_TTL_SEC,
    }),
  };
}
