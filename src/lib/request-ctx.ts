import type { Request } from 'express';
import type { Locale } from './i18n/index.js';
import type { Actor } from '../middleware/authenticate.js';

/** Who is asking and from where; carried into services for authorization and audit. */
export interface RequestCtx {
  actor: Actor;
  requestId: string;
  ip: string | undefined;
  userAgent: string | undefined;
  locale: Locale;
}

export const requestCtx = (req: Request, actor: Actor): RequestCtx => ({
  actor,
  requestId: req.ctx.requestId,
  ip: req.ip,
  userAgent: req.header('user-agent')?.slice(0, 255),
  locale: req.ctx.locale,
});
