import type { Locale } from '../lib/i18n/index.js';
import type { Actor } from '../middleware/authenticate.js';

declare global {
  namespace Express {
    interface Request {
      ctx: {
        requestId: string;
        locale: Locale;
        actor?: Actor;
      };
    }
  }
}

export {};
