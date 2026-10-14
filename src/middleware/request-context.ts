import type { RequestHandler } from 'express';
import { resolveLocale, textDirection } from '../lib/i18n/index.js';
import { newId } from '../lib/ids.js';

const SAFE_REQUEST_ID = /^[A-Za-z0-9-]{8,64}$/;

/** Assigns a request id (reusing a well-formed inbound one) and the response language. */
export const requestContext: RequestHandler = (req, res, next) => {
  const inbound = req.header('x-request-id');
  const requestId = inbound && SAFE_REQUEST_ID.test(inbound) ? inbound : newId();
  const locale = resolveLocale(req.header('accept-language'));
  req.ctx = { requestId, locale };
  res.setHeader('X-Request-Id', requestId);
  res.setHeader('Content-Language', locale);
  res.setHeader('X-Text-Direction', textDirection(locale));
  next();
};
