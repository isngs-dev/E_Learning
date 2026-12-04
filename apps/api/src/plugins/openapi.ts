import swagger from '@fastify/swagger';
import type { FastifyInstance } from 'fastify';
import { jsonSchemaTransform } from 'fastify-type-provider-zod';

export const OPENAPI_JSON_PATH = '/api/docs/openapi.json';

/** OpenAPI 3.1 document generated from the same Zod schemas that validate requests. */
export async function registerOpenApi(app: FastifyInstance): Promise<void> {
  await app.register(swagger, {
    openapi: {
      openapi: '3.1.0',
      info: {
        title: 'E-Learning & Training Performance Analytics API',
        version: '0.0.0',
      },
    },
    transform: jsonSchemaTransform,
  });
  app.get(OPENAPI_JSON_PATH, { config: { access: 'public' }, schema: { hide: true } }, () =>
    app.swagger(),
  );
}
