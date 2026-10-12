import type { Request } from 'express';
import type { Deps } from '../deps.js';
import type { AccountStatus, Locale, PlatformRole } from '../generated/prisma/enums.js';
import { forbidden, unauthenticated } from '../lib/errors.js';

export interface Actor {
  id: string;
  platformRole: PlatformRole;
  status: AccountStatus;
  locale: Locale;
}

/**
 * Verifies the bearer token and reloads the user, so suspension or erasure
 * takes effect immediately rather than when the access token expires.
 */
export async function authenticate(deps: Pick<Deps, 'jwt' | 'db'>, req: Request): Promise<Actor> {
  const header = req.header('authorization');
  if (!header?.startsWith('Bearer ')) throw unauthenticated();
  let sub: string;
  try {
    ({ sub } = await deps.jwt.verify(header.slice('Bearer '.length).trim()));
  } catch {
    throw unauthenticated('invalid_token');
  }
  const user = await deps.db.user.findUnique({
    where: { id: sub },
    select: { id: true, platformRole: true, status: true, locale: true },
  });
  if (!user || user.status === 'ERASED') throw unauthenticated('invalid_token');
  if (user.status === 'SUSPENDED') throw forbidden('account_suspended');
  return user;
}
