import { pino, type Logger } from 'pino';

// Anything that can carry credentials, PII or medical content is redacted.
// Request/response bodies are never logged at all (see pino-http config in app.ts).
export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  '*.password',
  '*.newPassword',
  '*.passwordHash',
  '*.token',
  '*.refreshToken',
  '*.accessToken',
  '*.email',
  '*.phoneE164',
  '*.phone',
  '*.diagnosis',
  '*.treatment',
  '*.notes',
];

export function createLogger(level: string, pretty = false): Logger {
  return pino({
    level,
    redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
    base: { service: 'petauto-api' },
    timestamp: pino.stdTimeFunctions.isoTime,
    ...(pretty ? { transport: { target: 'pino-pretty' } } : {}),
  });
}

export type { Logger };
