import { LivenessResponseSchema, ReadinessResponseSchema } from '@elearning/contracts';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';

export interface HealthDependencies {
  /** Resolves true when the database answers within its timeout; never throws. */
  pingDatabase: () => Promise<boolean>;
}

export const healthRoutes: FastifyPluginCallbackZod<HealthDependencies> = (app, deps, done) => {
  app.addHook('onSend', async (_request, reply) => {
    reply.header('cache-control', 'no-store');
  });

  app.get(
    '/health/live',
    {
      schema: {
        summary: 'Liveness: the process is running',
        tags: ['health'],
        response: { 200: LivenessResponseSchema },
      },
    },
    () => ({ status: 'ok' as const }),
  );

  app.get(
    '/health/ready',
    {
      schema: {
        summary: 'Readiness: the service can handle traffic',
        tags: ['health'],
        response: { 200: ReadinessResponseSchema, 503: ReadinessResponseSchema },
      },
    },
    async (_request, reply) => {
      const database = (await deps.pingDatabase()) ? 'ok' : 'unavailable';
      const status = database === 'ok' ? 'ok' : 'unavailable';
      return reply.status(status === 'ok' ? 200 : 503).send({ status, checks: { database } });
    },
  );

  done();
};
