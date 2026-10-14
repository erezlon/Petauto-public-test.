import type { ErrorRequestHandler, RequestHandler } from 'express';
import { AppError, type FieldError } from '../lib/errors.js';
import { DEFAULT_LOCALE } from '../lib/i18n/index.js';
import { t, type MessageKey } from '../lib/i18n/messages.js';
import { violatedUniqueIndex } from '../lib/db.js';
import type { Logger } from '../lib/logger.js';

const PROBLEM_TYPE_BASE = 'urn:petauto:problem:';

interface Problem {
  type: string;
  title: string;
  status: number;
  code: MessageKey;
  detail?: string;
  errors?: FieldError[];
  requestId?: string;
}

// A unique index that lost a race with a concurrent request (the services check
// first, so this is the rare path) maps to a specific, user-facing code.
const UNIQUE_INDEX_CODES: Record<string, MessageKey> = {
  User_email_key: 'email_taken',
  User_phoneE164_key: 'phone_taken',
  Pet_microchipNumber_key: 'microchip_taken',
};

/** Unknown routes are problems too. */
export const notFoundHandler: RequestHandler = (_req, _res, next) => next(new AppError(404, 'not_found'));

function toAppError(err: unknown): AppError | null {
  if (err instanceof AppError) return err;
  const e = err as { type?: string; status?: number; code?: string };
  if (e?.type === 'entity.parse.failed') return new AppError(400, 'validation_failed', 'Malformed JSON body');
  if (e?.type === 'entity.too.large') return new AppError(413, 'validation_failed', 'Request body too large');
  const index = violatedUniqueIndex(err);
  if (index !== null) return new AppError(409, UNIQUE_INDEX_CODES[index] ?? 'conflict');
  return null;
}

/** Maps every error to RFC 9457 application/problem+json. Internals never leak. */
export function errorHandler(logger: Logger): ErrorRequestHandler {
  return (err, req, res, _next) => {
    const locale = req.ctx?.locale ?? DEFAULT_LOCALE;
    const known = toAppError(err);
    if (!known) logger.error({ err, requestId: req.ctx?.requestId }, 'unhandled error');
    const appErr = known ?? new AppError(500, 'internal_error');
    const body: Problem = {
      type: `${PROBLEM_TYPE_BASE}${appErr.code}`,
      title: t(appErr.code, locale),
      status: appErr.status,
      code: appErr.code,
      ...(known && appErr.message !== appErr.code ? { detail: appErr.message } : {}),
      ...(appErr.errors ? { errors: appErr.errors } : {}),
      ...(req.ctx?.requestId ? { requestId: req.ctx.requestId } : {}),
    };
    res.status(appErr.status).type('application/problem+json').json(body);
  };
}
