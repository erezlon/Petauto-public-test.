import { describe, expect, it } from 'vitest';
import { createJwtService, generateDevKeyPair } from './jwt.js';
import { createPasswordHasher } from './passwords.js';
import { generateOpaqueToken, hashToken } from './tokens.js';

describe('opaque tokens', () => {
  it('are unique, URL-safe and hashed deterministically', () => {
    const a = generateOpaqueToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(generateOpaqueToken());
    expect(hashToken(a)).toBe(hashToken(a));
    expect(hashToken(a)).not.toContain(a);
  });
});

describe('passwords', () => {
  const hasher = createPasswordHasher('fast');
  it('hashes with argon2id and verifies', async () => {
    const hash = await hasher.hash('correct horse battery');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(await hasher.verify(hash, 'correct horse battery')).toBe(true);
    expect(await hasher.verify(hash, 'wrong')).toBe(false);
  });
  it('treats a non-hash (erased account) as never matching', async () => {
    expect(await hasher.verify('!erased:abc', 'anything')).toBe(false);
  });
});

describe('jwt', () => {
  it('round-trips claims and rejects tokens from another key or audience', async () => {
    const keys = await generateDevKeyPair();
    const opts = {
      ...keys,
      issuer: 'petauto-api',
      audience: 'petauto',
      ttlSec: 60,
    };
    const jwt = await createJwtService(opts);
    const { token } = await jwt.sign({ sub: 'user-1', role: 'USER' });
    expect(await jwt.verify(token)).toEqual({ sub: 'user-1', role: 'USER' });

    const otherKey = await createJwtService({
      ...opts,
      ...(await generateDevKeyPair()),
    });
    await expect(otherKey.verify(token)).rejects.toThrow();
    const otherAudience = await createJwtService({
      ...opts,
      audience: 'someone-else',
    });
    await expect(otherAudience.verify(token)).rejects.toThrow();
  });

  it('DEMO_MODE HS256 tokens round-trip and never cross with RS256', async () => {
    const base = { issuer: 'petauto-api', audience: 'petauto', ttlSec: 60 };
    const demo = await createJwtService({ ...base, demoHmacKey: new Uint8Array(32).fill(7) });
    const { token } = await demo.sign({ sub: 'user-1', role: 'USER' });
    expect(await demo.verify(token)).toEqual({ sub: 'user-1', role: 'USER' });

    const otherSecret = await createJwtService({ ...base, demoHmacKey: new Uint8Array(32).fill(8) });
    await expect(otherSecret.verify(token)).rejects.toThrow();
    const rsa = await createJwtService({ ...base, ...(await generateDevKeyPair()) });
    await expect(rsa.verify(token)).rejects.toThrow();
    await expect(demo.verify((await rsa.sign({ sub: 'user-1', role: 'USER' })).token)).rejects.toThrow();
    await expect(createJwtService({ ...base, demoHmacKey: new Uint8Array(16) })).rejects.toThrow(/32 bytes/);
  });
});
