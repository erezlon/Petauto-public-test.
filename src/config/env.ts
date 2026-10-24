import { z } from 'zod';

const bool = z.enum(['true', 'false', '1', '0']).transform((v) => v === 'true' || v === '1');

// Every runtime setting comes from the environment. On ECS, secrets are injected
// into the environment from AWS Secrets Manager by the task definition, so the
// app never talks to Secrets Manager itself and nothing secret lives in code.
const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(3000),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    LOG_PRETTY: bool.default(false), // human-readable logs; needs the pino-pretty dev dependency
    TRUST_PROXY: z.coerce.number().int().min(0).default(0), // number of trusted hops (1 behind ALB)
    CORS_ORIGINS: z
      .string()
      .default('')
      .transform((s) =>
        s
          .split(',')
          .map((o) => o.trim())
          .filter(Boolean),
      ),
    APP_BASE_URL: z.url().default('http://localhost:5173'), // used in e-mail links

    DATABASE_URL: z.string().min(1),

    JWT_PRIVATE_KEY: z.string().optional(), // PKCS#8 PEM (RS256)
    JWT_PUBLIC_KEY: z.string().optional(), // SPKI PEM
    JWT_ISSUER: z.string().default('petauto-api'),
    JWT_AUDIENCE: z.string().default('petauto'),
    ACCESS_TOKEN_TTL_SEC: z.coerce.number().int().positive().default(900),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
    PASSWORD_HASH_PROFILE: z.enum(['standard', 'fast']).default('standard'),

    AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20), // per IP per 15 min
    RATE_LIMIT_MULTIPLIER: z.coerce.number().positive().default(1), // scales the other per-IP limits
    REDIS_URL: z.string().optional(), // shared rate-limit counters (ElastiCache); required with >1 task

    S3_BUCKET: z.string().default('petauto-local'),
    S3_REGION: z.string().default('il-central-1'),
    S3_ENDPOINT: z.url().optional(), // LocalStack in dev
    S3_PUBLIC_ENDPOINT: z.url().optional(), // endpoint in presigned URLs, if different (e.g. localhost vs. container name)
    S3_FORCE_PATH_STYLE: bool.default(false),
    AUDIT_ANCHOR_BUCKET: z.string().optional(), // write-once (Object Lock) bucket for audit chain anchors

    KMS_MODE: z.enum(['aws', 'local']).default('local'),
    KMS_KEY_ID: z.string().default('alias/petauto-records'), // CMK for medical-record data keys
    KMS_ENDPOINT: z.url().optional(), // LocalStack in dev
    LOCAL_KMS_MASTER_KEY: z.string().optional(), // base64, 32 bytes; dev/test only
    // On account erasure: keep medical records for the authoring clinics, or
    // crypto-shred them. Pending legal decision (flag F3).
    ERASURE_RECORDS_MODE: z.enum(['retain', 'shred']).default('retain'),

    PAYMENTS_PROVIDER: z.enum(['stripe', 'fake']).default('fake'),
    STRIPE_SECRET_KEY: z.string().optional(),
    STRIPE_WEBHOOK_SECRET: z.string().optional(),
    // Requirement: Stripe in test mode only. Live keys need this explicit flag.
    ALLOW_LIVE_PAYMENTS: bool.default(false),
    REWARD_COOL_OFF_HOURS: z.coerce.number().min(0).max(720).default(48),
    // A finder who never sets up payouts: the owner is refunded this long after the release was due.
    REWARD_UNCLAIMED_REFUND_DAYS: z.coerce.number().int().min(1).max(365).default(60),

    // AI assistant (owner opt-in). Off unless a key is set.
    ANTHROPIC_API_KEY: z.string().optional(),
    AI_MODEL: z.string().default('claude-opus-5-5'),
    AI_DAILY_MESSAGES_PER_USER: z.coerce.number().int().positive().default(60),
    AI_TRIAGE_DAILY_PER_VET: z.coerce.number().int().positive().default(40), // vet triage requests per day

    // Growth: Apollo.io company enrichment for clinic outreach (isolated module).
    GROWTH_APOLLO_ENABLED: bool.default(false),
    APOLLO_API_KEY: z.string().optional(),
    APOLLO_BASE_URL: z.url().default('https://api.apollo.io'),

    MAIL_PROVIDER: z.enum(['log', 'ses', 'smtp']).default('log'),
    MAIL_FROM: z.string().default('PetAuto <no-reply@petauto.example>'),
    // smtp: any mailbox provider (smtps://user:password@smtp.example.com:465, or smtp://…:587 with STARTTLS).
    SMTP_URL: z.string().optional(),
    SES_CONFIGURATION_SET: z.string().optional(),

    TERMS_VERSION: z.string().default('2026-10'),
    PRIVACY_POLICY_VERSION: z.string().default('2026-10'),
    ERASURE_GRACE_DAYS: z.coerce.number().int().min(0).default(30),
    EXPOSE_API_DOCS: bool.optional(),

    // Free-hosting test deployment (docs/free-test-deploy.md). Production
    // build, but with stand-ins for the paid AWS services: DEMO_SECRET replaces
    // KMS and the JWT key pair, e-mails go to the log, payments are simulated.
    // Test data only.
    DEMO_MODE: bool.default(false),
    DEMO_SECRET: z.string().optional(),
    // Public address of this API, for links it hands out (DEMO_MODE file storage).
    // Render sets RENDER_EXTERNAL_URL automatically.
    PUBLIC_API_URL: z.url().optional(),
    RENDER_EXTERNAL_URL: z.url().optional(),
    DEMO_JOBS_INTERVAL_MIN: z.coerce.number().int().min(0).default(5), // 0 disables in-process jobs
    // Hosted production without a cloud scheduler (Render, a VM): run the scheduled jobs inside the API,
    // every DEMO_JOBS_INTERVAL_MIN minutes. Off in AWS, where EventBridge runs them.
    JOBS_IN_PROCESS: bool.default(false),
    // Clinic pilot: only the health file and what supports it. The shop, plans
    // and sponsoring, and the AI assistant are switched off (their endpoints are
    // not mounted) and the app hides them. See docs/pilot.md.
    PILOT_MODE: bool.default(false),
    // Presentations only: one-tap login as the seeded demo accounts, without a
    // password (POST /v1/auth/demo-login). Needs DEMO_MODE; off by default.
    DEMO_LOGIN_ENABLED: bool.default(false),
    // The seeded platform admin (prisma/seed); listed among the demo accounts.
    SEED_ADMIN_EMAIL: z.email().default('admin@petauto.local'),
    // World cities for place search (scripts/build-cities.mjs), relative to the working directory.
    CITIES_FILE: z.string().default('data/cities.json.gz'),
    // The app's web build (mobile/dist, see docs/mobile-app.md "Web app and PWA"),
    // relative to the working directory. Served at /app and /clinic when the
    // directory exists; otherwise the API serves no web app.
    WEB_DIR: z.string().default('web'),
  })
  .superRefine((env, ctx) => {
    if (env.DEMO_MODE) {
      if (!env.DEMO_SECRET || env.DEMO_SECRET.length < 32) {
        ctx.addIssue({ code: 'custom', message: 'DEMO_MODE needs DEMO_SECRET (32+ chars)', path: ['DEMO_SECRET'] });
      }
      if (env.ALLOW_LIVE_PAYMENTS) {
        ctx.addIssue({
          code: 'custom',
          message: 'live payments are not allowed in DEMO_MODE',
          path: ['ALLOW_LIVE_PAYMENTS'],
        });
      }
    }
    if (env.DEMO_LOGIN_ENABLED && !env.DEMO_MODE) {
      ctx.addIssue({ code: 'custom', message: 'DEMO_LOGIN_ENABLED needs DEMO_MODE', path: ['DEMO_LOGIN_ENABLED'] });
    }
    if (env.KMS_MODE === 'local' && env.NODE_ENV !== 'test' && !env.DEMO_MODE) {
      const key = env.LOCAL_KMS_MASTER_KEY ? Buffer.from(env.LOCAL_KMS_MASTER_KEY, 'base64') : undefined;
      if (key?.length !== 32) {
        ctx.addIssue({
          code: 'custom',
          message: 'KMS_MODE=local needs LOCAL_KMS_MASTER_KEY (32 bytes, base64: openssl rand -base64 32)',
          path: ['LOCAL_KMS_MASTER_KEY'],
        });
      }
    }
    if (env.PAYMENTS_PROVIDER === 'stripe') {
      if (!env.STRIPE_SECRET_KEY || !env.STRIPE_WEBHOOK_SECRET) {
        ctx.addIssue({
          code: 'custom',
          message: 'Stripe needs STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET',
          path: ['STRIPE_SECRET_KEY'],
        });
      } else if (!env.STRIPE_SECRET_KEY.startsWith('sk_test_') && !env.ALLOW_LIVE_PAYMENTS) {
        ctx.addIssue({
          code: 'custom',
          message: 'Only Stripe test keys (sk_test_) are allowed unless ALLOW_LIVE_PAYMENTS=true',
          path: ['STRIPE_SECRET_KEY'],
        });
      }
    }
    if (env.GROWTH_APOLLO_ENABLED && !env.APOLLO_API_KEY) {
      ctx.addIssue({ code: 'custom', message: 'GROWTH_APOLLO_ENABLED needs APOLLO_API_KEY', path: ['APOLLO_API_KEY'] });
    }
    if (env.MAIL_PROVIDER === 'smtp' && !env.SMTP_URL) {
      ctx.addIssue({ code: 'custom', message: 'MAIL_PROVIDER=smtp needs SMTP_URL', path: ['SMTP_URL'] });
    }
    if (env.NODE_ENV === 'production' && !env.DEMO_MODE) {
      if (env.MAIL_PROVIDER === 'log') {
        ctx.addIssue({
          code: 'custom',
          message: 'production needs a real mail provider: MAIL_PROVIDER=ses or smtp',
          path: ['MAIL_PROVIDER'],
        });
      }
      if (env.PAYMENTS_PROVIDER !== 'stripe') {
        ctx.addIssue({
          code: 'custom',
          message: 'production requires PAYMENTS_PROVIDER=stripe',
          path: ['PAYMENTS_PROVIDER'],
        });
      }
      if (!env.JWT_PRIVATE_KEY || !env.JWT_PUBLIC_KEY) {
        ctx.addIssue({
          code: 'custom',
          message: 'JWT keys are required in production',
          path: ['JWT_PRIVATE_KEY'],
        });
      }
      // Hosted production (docs/ship.md) may keep the record master key in an environment secret
      // (KMS_MODE=local with LOCAL_KMS_MASTER_KEY, checked above); AWS deployments use KMS.
      if (env.KMS_MODE !== 'aws' && !env.LOCAL_KMS_MASTER_KEY) {
        ctx.addIssue({
          code: 'custom',
          message: 'production requires KMS_MODE=aws, or LOCAL_KMS_MASTER_KEY for hosted deployments',
          path: ['KMS_MODE'],
        });
      }
    }
    if (env.NODE_ENV === 'production' && env.PASSWORD_HASH_PROFILE !== 'standard') {
      ctx.addIssue({
        code: 'custom',
        message: 'fast password hashing is test-only',
        path: ['PASSWORD_HASH_PROFILE'],
      });
    }
  });

export type Config = z.infer<typeof EnvSchema>;

export function loadConfig(source: NodeJS.ProcessEnv = process.env): Config {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    // Print variable names only; values may be secrets.
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n  ');
    throw new Error(`Invalid environment configuration:\n  ${issues}`);
  }
  return parsed.data;
}
