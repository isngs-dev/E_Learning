import {
  CoursePerformanceQuerySchema,
  CoursePerformanceSchema,
  IdParamsSchema,
  LearnerPerformanceSchema,
} from '@elearning/contracts';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import type { Database } from '../../db/client.ts';
import { coursePerformance, enrolmentPerformance } from './service.ts';

export interface PerformanceRouteOptions {
  database: Database;
}

export const performanceRoutes: FastifyPluginCallbackZod<PerformanceRouteOptions> = (
  app,
  { database },
  done,
) => {
  const admin = { access: 'admin' as const };
  const tags = ['performance'];

  app.get(
    '/api/v1/admin/courses/:id/performance',
    {
      config: admin,
      schema: {
        summary: 'Progress, results, change and benchmarks for a course, or one batch in it',
        tags,
        params: IdParamsSchema,
        querystring: CoursePerformanceQuerySchema,
        response: { 200: CoursePerformanceSchema },
      },
    },
    async (request) =>
      coursePerformance(database.db, request.params.id, request.query.batchId ?? null),
  );

  app.get(
    '/api/v1/admin/enrolments/:id/performance',
    {
      config: admin,
      schema: {
        summary: 'One learner’s progress, results, objectives and benchmarks in a course',
        tags,
        params: IdParamsSchema,
        response: { 200: LearnerPerformanceSchema },
      },
    },
    async (request) => enrolmentPerformance(database.db, request.params.id),
  );

  done();
};
