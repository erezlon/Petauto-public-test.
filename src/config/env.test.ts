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
    expect(() => loadConfig({ ...base, NODE_ENV: 'production', JWT_PRIVATE_KEY: 'k', JWT_PUBLIC_KEY: 'k' })).toThrow(
      /KMS_MODE=aws/,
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
