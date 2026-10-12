import { OpenAPIRegistry, OpenApiGeneratorV31 } from '@asteasolutions/zod-to-openapi';

export function createRegistry(): OpenAPIRegistry {
  const registry = new OpenAPIRegistry();
  registry.registerComponent('securitySchemes', 'bearerAuth', {
    type: 'http',
    scheme: 'bearer',
    bearerFormat: 'JWT',
  });
  return registry;
}

export function buildOpenApiDocument(registry: OpenAPIRegistry) {
  return new OpenApiGeneratorV31(registry.definitions).generateDocument({
    openapi: '3.1.0',
    info: {
      title: 'PetAuto API',
      version: '0.1.0',
      description:
        'PetAuto MVP API. Errors use application/problem+json. Send Accept-Language (he, en, ar) for localized messages; ' +
        'responses carry Content-Language and X-Text-Direction (rtl/ltr). Money is integer agorot with an ISO-4217 currency.',
    },
    servers: [{ url: '/' }],
  });
}
