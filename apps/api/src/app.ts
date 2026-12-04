import Fastify, { LogController } from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import type { AppConfig } from './config/env.ts';
import { loggerOptions } from './lib/logger.ts';
import { generateRequestId, REQUEST_ID_HEADER } from './lib/request-id.ts';
import { healthRoutes } from './modules/health/routes.ts';
import { notFoundProblem, registerErrorHandling } from './plugins/errors.ts';
import { registerOpenApi } from './plugins/openapi.ts';
import { registerSecurityHeaders } from './plugins/security.ts';
import { registerStaticWeb, sendAppShell, shouldServeAppShell } from './plugins/static-web.ts';

export interface AppDependencies {
  config: AppConfig;
  database: {
    ping: () => Promise<boolean>;
    close: () => Promise<void>;
  };
}

const ONE_MEGABYTE = 1_048_576;

export async function buildApp({ config, database }: AppDependencies) {
  const app = Fastify({
    logger: loggerOptions(config.LOG_LEVEL, 'api'),
    trustProxy: config.TRUST_PROXY,
    genReqId: generateRequestId,
    logController: new LogController({ requestIdLogLabel: 'requestId' }),
    bodyLimit: ONE_MEGABYTE,
    requestTimeout: 30_000,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  app.addHook('onRequest', async (request, reply) => {
    reply.header(REQUEST_ID_HEADER, request.id);
  });

  await registerSecurityHeaders(app);
  if (config.NODE_ENV !== 'production') {
    await registerOpenApi(app);
  }
  registerErrorHandling(app);

  await app.register(healthRoutes, { pingDatabase: database.ping });

  const webDistDir = config.WEB_DIST_DIR;
  if (webDistDir !== undefined) {
    await registerStaticWeb(app, webDistDir);
  }
  app.setNotFoundHandler((request, reply) =>
    webDistDir !== undefined && shouldServeAppShell(request)
      ? sendAppShell(reply)
      : notFoundProblem(request, reply),
  );

  app.addHook('onClose', async () => {
    await database.close();
  });

  return app;
}
