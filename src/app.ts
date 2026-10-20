import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import type { Deps } from './deps.js';
import { createApolloClient, type ApolloClient } from './integrations/apollo/client.js';
import { registerGrowthRoutes } from './integrations/apollo/routes.js';
import { errorHandler, notFoundHandler } from './middleware/error-handler.js';
import { requestContext } from './middleware/request-context.js';
import { registerAuthRoutes } from './modules/auth/routes.js';
import { registerClinicRoutes } from './modules/clinics/routes.js';
import { registerMembershipRoutes } from './modules/membership/routes.js';
import { registerNotificationRoutes } from './modules/notifications/routes.js';
import { registerOrganizationRoutes } from './modules/organizations/routes.js';
import { registerPetRoutes } from './modules/pets/routes.js';
import { registerPrivacyRoutes } from './modules/privacy/routes.js';
import { registerRecordRoutes } from './modules/records/routes.js';
import { registerRewardRoutes } from './modules/rewards/routes.js';
import { registerSocialRoutes } from './modules/social/routes.js';
import { registerChatRoutes } from './modules/chat/routes.js';
import { registerAiRoutes } from './modules/ai/routes.js';
import { featuresOf } from './lib/features.js';
import { registerAppConfigRoutes } from './modules/app-config/routes.js';
import { registerFxRoutes } from './modules/fx/routes.js';
import { registerPlaceRoutes } from './modules/places/routes.js';
import { registerGroupRoutes } from './modules/groups/routes.js';
import { registerStoreRoutes } from './modules/store/routes.js';
import { registerTrainerRoutes } from './modules/trainers/routes.js';
import { registerCareRoutes } from './modules/care/routes.js';
import { registerUserRoutes } from './modules/users/routes.js';
import { buildOpenApiDocument, createRegistry } from './openapi/document.js';
import { ApiRouter } from './openapi/route.js';

export interface AppOptions {
  /** Overrides the Apollo client (tests); otherwise built from config when growth is enabled. */
  apollo?: ApolloClient;
}

export function createApp(
  deps: Deps,
  options: AppOptions = {},
): {
  app: Express;
  openApi: ReturnType<typeof buildOpenApiDocument>;
} {
  const { config, logger, db } = deps;
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.TRUST_PROXY);
  app.set('query parser', 'simple');

  // Signed-link file routes (DEMO_MODE storage) come first: like an S3 bucket they
  // set their own CORS and are loaded cross-origin (images), which the API-wide
  // CORS allow-list and helmet's same-origin resource policy would block.
  for (const r of deps.routers ?? []) app.use(r.path, r.router);
  app.use(helmet());
  app.use(
    cors({
      origin: config.CORS_ORIGINS,
      credentials: false,
      exposedHeaders: ['X-Request-Id', 'Content-Language', 'X-Text-Direction'],
    }),
  );
  app.use(requestContext);
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => (req as express.Request).ctx.requestId,
      // Never log bodies; URLs are logged without query strings (tokens, search terms).
      serializers: {
        req: (req: { id: string; method: string; url: string }) => ({
          id: req.id,
          method: req.method,
          path: req.url.split('?')[0],
        }),
        res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
      },
      autoLogging: {
        ignore: (req) => req.url === '/healthz' || req.url === '/readyz',
      },
    }),
  );
  // Webhooks need the exact raw bytes to verify signatures; express.json skips already-read bodies.
  app.use('/v1/webhooks', express.raw({ type: '*/*', limit: '1mb' }));
  app.use(express.json({ limit: '100kb' }));

  app.get('/healthz', (_req, res) => void res.json({ status: 'ok' }));
  app.get('/readyz', async (_req, res) => {
    try {
      await db.$queryRaw`SELECT 1`;
      res.json({ status: 'ready' });
    } catch {
      res.status(503).json({ status: 'unavailable' });
    }
  });

  const registry = createRegistry();
  const api = new ApiRouter(deps, registry);
  registerAuthRoutes(api, deps);
  registerUserRoutes(api, deps);
  registerRecordRoutes(api, deps); // before pets: /v1/pets/lookup must win over /v1/pets/:petId
  registerPetRoutes(api, deps);
  registerPrivacyRoutes(api, deps);
  registerClinicRoutes(api, deps);
  registerNotificationRoutes(api, deps);
  registerRewardRoutes(api, deps);
  registerOrganizationRoutes(api, deps);
  const features = featuresOf(config);
  if (features.plans) registerMembershipRoutes(api, deps);
  registerSocialRoutes(api, deps);
  registerChatRoutes(api, deps);
  if (features.ai) registerAiRoutes(api, deps);
  registerGroupRoutes(api, deps);
  if (features.store) registerStoreRoutes(api, deps);
  registerTrainerRoutes(api, deps);
  registerCareRoutes(api, deps);
  registerAppConfigRoutes(api, deps, features);
  registerFxRoutes(api, deps);
  registerPlaceRoutes(api, deps);
  // Isolated integration, mounted only when enabled.
  if (config.GROWTH_APOLLO_ENABLED || options.apollo) {
    registerGrowthRoutes(
      api,
      deps,
      options.apollo ?? createApolloClient({ apiKey: config.APOLLO_API_KEY!, baseUrl: config.APOLLO_BASE_URL }),
    );
  }
  app.use(api.router);

  const openApi = buildOpenApiDocument(registry);
  app.get('/v1/openapi.json', (_req, res) => void res.json(openApi));
  if (config.EXPOSE_API_DOCS ?? (config.NODE_ENV !== 'production' || config.DEMO_MODE)) {
    app.use('/docs', swaggerUi.serve, swaggerUi.setup(openApi));
  }

  app.use(notFoundHandler);
  app.use(errorHandler(logger));
  return { app, openApi };
}
