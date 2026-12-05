import { AiAnalysesResponseSchema, AiAnalysisSchema, IdParamsSchema } from '@elearning/contracts';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import type { Database } from '../../db/client.ts';
import type { JobQueue } from '../../jobs/queue.ts';
import { actorOf } from '../courses/routes.ts';
import { type AiSettings, listAnalyses, requestAnalysis, reviewAnalysis } from './service.ts';

export interface AiRouteOptions {
  database: Database;
  jobs: JobQueue;
  settings: AiSettings;
}

export const aiRoutes: FastifyPluginCallbackZod<AiRouteOptions> = (
  app,
  { database, jobs, settings },
  done,
) => {
  const admin = { access: 'admin' as const };
  const tags = ['ai'];

  app.get(
    '/api/v1/admin/enrolments/:id/ai-analyses',
    {
      config: admin,
      schema: {
        summary: 'AI analyses of one learner in a course, newest first, with this month’s budget',
        tags,
        params: IdParamsSchema,
        response: { 200: AiAnalysesResponseSchema },
      },
    },
    async (request) => listAnalyses(database.db, settings, request.params.id),
  );

  app.post(
    '/api/v1/admin/enrolments/:id/ai-analyses',
    {
      config: admin,
      schema: {
        summary: 'Queue an AI analysis of one learner’s results (advisory only)',
        tags,
        params: IdParamsSchema,
        response: { 202: AiAnalysisSchema },
      },
    },
    async (request, reply) =>
      reply
        .code(202)
        .send(await requestAnalysis(database, jobs, settings, actorOf(request), request.params.id)),
  );

  for (const [path, decision] of [
    ['approve', 'APPROVED'],
    ['reject', 'REJECTED'],
  ] as const) {
    app.post(
      `/api/v1/admin/ai-analyses/:id/${path}`,
      {
        config: admin,
        schema: {
          summary:
            decision === 'APPROVED'
              ? 'Approve an AI analysis so the learner can see it'
              : 'Reject an AI analysis; the learner never sees it',
          tags,
          params: IdParamsSchema,
          response: { 200: AiAnalysisSchema },
        },
      },
      async (request) => reviewAnalysis(database, actorOf(request), request.params.id, decision),
    );
  }

  done();
};
