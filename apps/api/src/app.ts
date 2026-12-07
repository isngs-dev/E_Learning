import Fastify, { LogController } from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import type { AppConfig } from './config/env.ts';
import type { Database } from './db/client.ts';
import type { JobQueue } from './jobs/queue.ts';
import { loggerOptions } from './lib/logger.ts';
import { createStorage } from './lib/storage.ts';
import { generateRequestId, REQUEST_ID_HEADER } from './lib/request-id.ts';
import { courseRoutes } from './modules/courses/routes.ts';
import { assessmentRoutes } from './modules/assessments/routes.ts';
import { attemptRoutes } from './modules/attempts/routes.ts';
import { performanceRoutes } from './modules/performance/routes.ts';
import { enrolmentRoutes } from './modules/enrolments/routes.ts';
import { healthRoutes } from './modules/health/routes.ts';
import { aiRoutes } from './modules/ai/routes.ts';
import { certificateRoutes } from './modules/certificates/routes.ts';
import { registerAccessControl } from './modules/identity/access.ts';
import { createAuth } from './modules/identity/auth.ts';
import { identityRoutes } from './modules/identity/routes.ts';
import { notificationRoutes } from './modules/notifications/routes.ts';
import { userRoutes } from './modules/users/routes.ts';
import { registerCsrfProtection } from './plugins/csrf.ts';
import { notFoundProblem, registerErrorHandling } from './plugins/errors.ts';
import { registerOpenApi } from './plugins/openapi.ts';
import { registerSecurityHeaders } from './plugins/security.ts';
import { registerStaticWeb, sendAppShell, shouldServeAppShell } from './plugins/static-web.ts';

export interface AppDependencies {
  config: AppConfig;
  database: Database;
  jobs: JobQueue;
}

const ONE_MEGABYTE = 1_048_576;

export async function buildApp({ config, database, jobs }: AppDependencies) {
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

  const storage = createStorage(config);
  await registerSecurityHeaders(app, { storageOrigin: storage.origin });
  // Order matters: cross-site requests are rejected before any session lookup.
  registerCsrfProtection(app, config.PUBLIC_ORIGIN);
  const auth = createAuth({ db: database.db, config, logger: app.log });
  registerAccessControl(app, { auth, database, adminMfaRequired: config.ADMIN_MFA_REQUIRED });
  if (config.NODE_ENV !== 'production') {
    await registerOpenApi(app);
  }
  registerErrorHandling(app);

  await app.register(healthRoutes, { pingDatabase: database.ping });
  await app.register(identityRoutes, {
    auth,
    database,
    jobs,
    adminMfaRequired: config.ADMIN_MFA_REQUIRED,
  });
  await app.register(userRoutes, { database, jobs });
  await app.register(courseRoutes, { database, storage, jobs });
  await app.register(enrolmentRoutes, { database, jobs });
  await app.register(notificationRoutes, { database });
  await app.register(assessmentRoutes, { database });
  await app.register(attemptRoutes, { database });
  await app.register(performanceRoutes, { database });
  await app.register(certificateRoutes, {
    database,
    settings: { issuer: config.CERTIFICATE_ISSUER_NAME, publicOrigin: config.PUBLIC_ORIGIN },
  });
  await app.register(aiRoutes, {
    database,
    jobs,
    settings: { enabled: config.AI_ENABLED, monthlyBudgetUsd: config.AI_MONTHLY_BUDGET_USD },
  });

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
    await jobs.stop();
    await database.close();
  });

  return app;
}
