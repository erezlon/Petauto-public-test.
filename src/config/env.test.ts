import { describe, expect, it } from 'vitest';
import { loadConfig } from './env.js';

const base = { DATABASE_URL: 'postgresql://x/y', LOCAL_KMS_MASTER_KEY: Buffer.alloc(32, 7).toString('base64') };

describe('loadConfig', () => {
  it('applies defaults', () => {
    const config = loadConfig(base);
    expect(config.S3_REGION).toBe('il-central-1');
    expect(config.ERASURE_GRACE_DAYS).toBe(30);
    expect(config.CORS_ORIGINS).toEqual([]);
  });

  it('requires JWT keys and standard hashing in production', () => {
    expect(() => loadConfig({ ...base, NODE_ENV: 'production' })).toThrow(/JWT keys are required/);
    expect(() =>
      loadConfig({
        ...base,
        NODE_ENV: 'production',
        JWT_PRIVATE_KEY: 'k',
        JWT_PUBLIC_KEY: 'k',
        PASSWORD_HASH_PROFILE: 'fast',
      }),
    ).toThrow(/test-only/);
  });

  it('requires a 32-byte local KMS master key outside tests, and AWS KMS in production', () => {
    expect(() => loadConfig({ DATABASE_URL: 'postgresql://x/y' })).toThrow(/LOCAL_KMS_MASTER_KEY/);
    expect(() => loadConfig({ ...base, LOCAL_KMS_MASTER_KEY: Buffer.alloc(16).toString('base64') })).toThrow(
      /LOCAL_KMS_MASTER_KEY/,
    );
    expect(() => loadConfig({ DATABASE_URL: 'postgresql://x/y', NODE_ENV: 'test' })).not.toThrow();
    const prod = { ...base, NODE_ENV: 'production', JWT_PRIVATE_KEY: 'k', JWT_PUBLIC_KEY: 'k' };
    expect(() => loadConfig({ ...prod, LOCAL_KMS_MASTER_KEY: undefined })).toThrow(/KMS_MODE=aws/);
    expect(() => loadConfig(prod)).toThrow(/MAIL_PROVIDER=ses or smtp/);
    expect(() => loadConfig({ ...prod, MAIL_PROVIDER: 'smtp' })).toThrow(/SMTP_URL/);
    // Hosted production (docs/ship.md): SMTP mail, Stripe, the record key in an environment secret.
    expect(() =>
      loadConfig({
        ...prod,
        MAIL_PROVIDER: 'smtp',
        SMTP_URL: 'smtps://u:p@smtp.example.com:465',
        PAYMENTS_PROVIDER: 'stripe',
        STRIPE_SECRET_KEY: 'sk_test_abc',
        STRIPE_WEBHOOK_SECRET: 'whsec_x',
      }),
    ).not.toThrow();
  });

  it('allows only Stripe test keys unless live payments are explicitly enabled', () => {
    const stripe = { ...base, PAYMENTS_PROVIDER: 'stripe', STRIPE_WEBHOOK_SECRET: 'whsec_x' };
    expect(() => loadConfig({ ...stripe, STRIPE_SECRET_KEY: 'sk_test_abc' })).not.toThrow();
    expect(() => loadConfig({ ...stripe, STRIPE_SECRET_KEY: 'sk_live_abc' })).toThrow(/sk_test_/);
    expect(() =>
      loadConfig({ ...stripe, STRIPE_SECRET_KEY: 'sk_live_abc', ALLOW_LIVE_PAYMENTS: 'true' }),
    ).not.toThrow();
    expect(() => loadConfig({ ...base, PAYMENTS_PROVIDER: 'stripe' })).toThrow(/STRIPE_SECRET_KEY/);
  });

  it('DEMO_MODE runs a production build without the AWS services, given a DEMO_SECRET', () => {
    const demo = { DATABASE_URL: 'postgresql://x/y', NODE_ENV: 'production', DEMO_MODE: 'true' };
    expect(() => loadConfig(demo)).toThrow(/DEMO_SECRET/);
    expect(() => loadConfig({ ...demo, DEMO_SECRET: 'too-short' })).toThrow(/DEMO_SECRET/);
    const config = loadConfig({ ...demo, DEMO_SECRET: 'x'.repeat(44) });
    expect(config).toMatchObject({ KMS_MODE: 'local', MAIL_PROVIDER: 'log', PAYMENTS_PROVIDER: 'fake' });
    expect(() => loadConfig({ ...demo, DEMO_SECRET: 'x'.repeat(44), ALLOW_LIVE_PAYMENTS: 'true' })).toThrow(
      /live payments/,
    );
    expect(() => loadConfig({ ...demo, DEMO_SECRET: 'x'.repeat(44), PASSWORD_HASH_PROFILE: 'fast' })).toThrow(
      /test-only/,
    );
  });

  it('reports variable names but never values', () => {
    try {
      loadConfig({ DATABASE_URL: '', PORT: 'super-secret-value' });
      expect.unreachable();
    } catch (err) {
      expect(String(err)).toContain('PORT');
      expect(String(err)).not.toContain('super-secret-value');
    }
  });
});
