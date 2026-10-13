import type { RequestHandler } from 'express';
import { rateLimit, type Store } from 'express-rate-limit';
import { Redis } from 'ioredis';
import { RedisStore, type RedisReply } from 'rate-limit-redis';
import type { Config } from '../config/env.js';
import { AppError } from './errors.js';
import type { Logger } from './logger.js';

/** Builds a store per limiter. Absent: in-memory counters (per process). */
export type RateLimitStoreFactory = (name: string) => Store;

export interface RateLimitDeps {
  config: Pick<Config, 'RATE_LIMIT_MULTIPLIER'>;
  rateLimitStore?: RateLimitStoreFactory | undefined;
  logger?: Logger;
}

/**
 * Per-IP limiter over a 15-minute window. `limit` is scaled by
 * RATE_LIMIT_MULTIPLIER unless `absolute` (1 in production; raised in tests).
 *
 * With a shared store (Redis) the limit holds across all API tasks. If the
 * store is unreachable the limiter fails OPEN (logs, lets the request
 * through) rather than taking the API down; the WAF rate rule is the
 * backstop. Behind the ALB, TRUST_PROXY must be set so the client IP is used.
 */
export function perIpLimit(
  deps: RateLimitDeps,
  name: string,
  limit: number,
  opts: { absolute?: boolean } = {},
): RequestHandler {
  const max = opts.absolute ? limit : Math.max(1, Math.round(limit * deps.config.RATE_LIMIT_MULTIPLIER));
  return rateLimit({
    windowMs: 15 * 60_000,
    limit: max,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    ...(deps.rateLimitStore ? { store: deps.rateLimitStore(name), passOnStoreError: true } : {}),
    handler: (_req, _res, next) => next(new AppError(429, 'too_many_requests')),
  });
}

/** Shared Redis-backed counters (ElastiCache in AWS). */
export function createRedisRateLimitStore(
  url: string,
  logger?: Logger,
): { factory: RateLimitStoreFactory; redis: Redis } {
  // Commands queue while (re)connecting, but each gives up after 500 ms, so a
  // Redis outage costs at most that much latency before failing open.
  const redis = new Redis(url, { maxRetriesPerRequest: 1, connectTimeout: 2_000, commandTimeout: 500 });
  redis.on('error', (err) => logger?.warn({ err: err.message }, 'rate-limit redis error'));
  return {
    redis,
    factory: (name) =>
      new RedisStore({
        prefix: `petauto:rl:${name}:`,
        sendCommand: (command: string, ...args: string[]) => redis.call(command, ...args) as Promise<RedisReply>,
      }),
  };
}
