import type { RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import type { Config } from '../config/env.js';
import { AppError } from './errors.js';

/**
 * Per-IP limiter over a 15-minute window, scaled by RATE_LIMIT_MULTIPLIER
 * (1 in production; raised in tests). The in-memory store is per task: a
 * shared store (ElastiCache) is needed once the API runs on more than one task.
 * Behind the ALB, TRUST_PROXY must be set so the client IP is used.
 */
export function perIpLimit(config: Pick<Config, 'RATE_LIMIT_MULTIPLIER'>, limit: number): RequestHandler {
  return rateLimit({
    windowMs: 15 * 60_000,
    limit: Math.max(1, Math.round(limit * config.RATE_LIMIT_MULTIPLIER)),
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) => next(new AppError(429, 'too_many_requests')),
  });
}
