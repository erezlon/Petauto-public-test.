import { z } from 'zod';
import type { Deps } from '../../deps.js';
import type { Features } from '../../lib/features.js';
import type { ApiRouter } from '../../openapi/route.js';
import { LocalizedTextSchema } from '../../lib/i18n/index.js';
import { DEMO_ROLES, demoAccounts } from '../auth/demo-accounts.js';

/** What the app should show on this server. Public: read before login. */
export function registerAppConfigRoutes(api: ApiRouter, deps: Deps, features: Features) {
  api.route({
    method: 'get',
    path: '/v1/app-config',
    tags: ['platform'],
    summary: 'Which parts of the product this server offers',
    description: 'Switched-off parts have no endpoints; the app hides them.',
    auth: 'public',
    status: 200,
    response: z
      .object({
        pilot: z.boolean().meta({ description: 'Clinic pilot: only the health file and what supports it' }),
        features: z.object({ store: z.boolean(), plans: z.boolean(), ai: z.boolean() }),
        policies: z
          .object({ terms: z.string(), privacy: z.string() })
          .meta({ description: 'Current versions; the app asks users on older ones to accept again' }),
        demo: z.boolean().meta({ description: 'DEMO_MODE: fictional data, simulated payments, test server' }),
        demoLogin: z.boolean().meta({ description: 'One-tap demo logins are on (presentations only)' }),
        demoAccounts: z
          .array(z.object({ email: z.string(), role: z.enum(DEMO_ROLES), name: LocalizedTextSchema }))
          .meta({ description: 'Accounts POST /v1/auth/demo-login accepts; empty unless demoLogin' }),
      })
      .meta({ id: 'AppConfig' }),
    handler: async () => ({
      pilot: deps.config.PILOT_MODE,
      features: { ...features, ai: features.ai && !!deps.ai },
      policies: { terms: deps.config.TERMS_VERSION, privacy: deps.config.PRIVACY_POLICY_VERSION },
      demo: deps.config.DEMO_MODE,
      demoLogin: deps.config.DEMO_MODE && deps.config.DEMO_LOGIN_ENABLED,
      demoAccounts: demoAccounts(deps.config),
    }),
  });
}
