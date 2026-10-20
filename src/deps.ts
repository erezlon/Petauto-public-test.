import type { Config } from './config/env.js';
import type { JwtService } from './lib/auth/jwt.js';
import type { PasswordHasher } from './lib/auth/passwords.js';
import type { RecordCipher } from './lib/crypto/record-cipher.js';
import type { Db } from './lib/db.js';
import type { Logger } from './lib/logger.js';
import type { Mailer } from './lib/mail/mailer.js';
import type { PaymentsProvider } from './lib/payments/provider.js';
import type { RateLimitStoreFactory } from './lib/rate-limit.js';
import type { AiAssistant } from './lib/ai/provider.js';
import type { ObjectStorage } from './lib/storage/storage.js';

/** Everything with I/O is injected, so tests can swap in fakes. */
export interface Deps {
  config: Config;
  db: Db;
  logger: Logger;
  storage: ObjectStorage;
  mailer: Mailer;
  passwords: PasswordHasher;
  jwt: JwtService;
  cipher: RecordCipher;
  payments: PaymentsProvider;
  /** Shared rate-limit counters (Redis); absent = per-process memory. */
  rateLimitStore?: RateLimitStoreFactory;
  /** AI assistant; absent when no ANTHROPIC_API_KEY is configured. */
  ai?: AiAssistant;
  /** Outbound HTTP for small public lookups (exchange rates); tests pass a stub. */
  fetch?: typeof fetch;
  /** Extra Express routes some implementations need (DEMO_MODE file storage). */
  routers?: { path: string; router: import('express').Router }[];
  /** Closed on shutdown. */
  closeables?: { close(): Promise<unknown> }[];
}
