import argon2 from 'argon2';

export type PasswordHashProfile = 'standard' | 'fast';

// OWASP-recommended argon2id baseline. "fast" exists only so the test suite
// does not spend seconds hashing; config refuses it in production.
const PROFILES = {
  standard: {
    type: argon2.argon2id,
    memoryCost: 19_456,
    timeCost: 2,
    parallelism: 1,
  },
  fast: {
    type: argon2.argon2id,
    memoryCost: 1024,
    timeCost: 1,
    parallelism: 1,
  },
} as const;

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(hash: string, password: string): Promise<boolean>;
  /** Burns comparable time when the user does not exist (login timing). */
  dummyVerify(password: string): Promise<void>;
}

export function createPasswordHasher(profile: PasswordHashProfile): PasswordHasher {
  const options = PROFILES[profile];
  let dummyHash: Promise<string> | undefined;
  return {
    hash: (password) => argon2.hash(password, options),
    verify: async (hash, password) => {
      try {
        return await argon2.verify(hash, password);
      } catch {
        return false;
      }
    },
    dummyVerify: async (password) => {
      dummyHash ??= argon2.hash('dummy-password-for-timing', options);
      await argon2.verify(await dummyHash, password).catch(() => false);
    },
  };
}
