import {
  CatalogueResponseSchema,
  BatchInputSchema,
  BatchListQuerySchema,
  BatchListResponseSchema,
  BatchSchema,
  EnrolmentListQuerySchema,
  EnrolmentListResponseSchema,
  EnrolmentSchema,
  EnrolRequestSchema,
  EnrolResponseSchema,
  IdParamsSchema,
  UpdateEnrolmentRequestSchema,
} from '@elearning/contracts';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Database } from '../../db/client.ts';
import type { JobQueue } from '../../jobs/queue.ts';
import { auditContext, requireAuth } from '../identity/access.ts';
import { listCatalogue } from './catalogue.ts';
import {
  changeEnrolmentBatch,
  createBatch,
  enrolLearners,
  listBatches,
  listEnrolments,
  selfEnrol,
  setBatchArchived,
  updateBatch,
  withdrawEnrolment,
} from './service.ts';

export interface EnrolmentRouteOptions {
  database: Database;
  jobs: JobQueue;
}

export const enrolmentRoutes: FastifyPluginCallbackZod<EnrolmentRouteOptions> = (
  app,
  { database, jobs },
  done,
) => {
  const admin = { access: 'admin' as const };
  const learner = { access: 'learner' as const };

  app.get(
    '/api/v1/learner/catalogue',
    {
      config: learner,
      schema: {
        summary: 'Every published course, with my enrolment state',
        tags: ['enrolments'],
        response: { 200: CatalogueResponseSchema },
      },
    },
    async (request) => ({
      items: await listCatalogue(database.db, requireAuth(request).user.id),
    }),
  );

  app.post(
    '/api/v1/learner/catalogue/:id/enrol',
    {
      config: learner,
      schema: {
        summary: 'Enrol myself into a published course (no batch)',
        tags: ['enrolments'],
        params: IdParamsSchema,
        response: { 204: z.undefined().describe('No content') },
      },
    },
    async (request, reply) => {
      await selfEnrol(
        database,
        { ...auditContext(request), actorUserId: requireAuth(request).user.id },
        request.params.id,
      );
      return reply.status(204).send();
    },
  );

  app.get(
    '/api/v1/admin/batches',
    {
      config: admin,
      schema: {
        summary: 'List batches',
        tags: ['batches'],
        querystring: BatchListQuerySchema,
        response: { 200: BatchListResponseSchema },
      },
    },
    (request) => listBatches(database, request.query),
  );

  app.post(
    '/api/v1/admin/batches',
    {
      config: admin,
      schema: {
        summary: 'Create a batch',
        tags: ['batches'],
        body: BatchInputSchema,
        response: { 201: BatchSchema },
      },
    },
    async (request, reply) =>
      reply.status(201).send(await createBatch(database, auditContext(request), request.body)),
  );

  app.put(
    '/api/v1/admin/batches/:id',
    {
      config: admin,
      schema: {
        summary: 'Rename or describe a batch',
        tags: ['batches'],
        params: IdParamsSchema,
        body: BatchInputSchema,
        response: { 200: BatchSchema },
      },
    },
    (request) => updateBatch(database, auditContext(request), request.params.id, request.body),
  );

  for (const [action, archived] of [
    ['archive', true],
    ['reactivate', false],
  ] as const) {
    app.post(
      `/api/v1/admin/batches/:id/${action}`,
      {
        config: admin,
        schema: {
          summary: archived
            ? 'Archive a batch (kept on existing enrolments)'
            : 'Reactivate an archived batch',
          tags: ['batches'],
          params: IdParamsSchema,
          response: { 200: BatchSchema },
        },
      },
      (request) => setBatchArchived(database, auditContext(request), request.params.id, archived),
    );
  }

  app.get(
    '/api/v1/admin/enrolments',
    {
      config: admin,
      schema: {
        summary: 'List enrolments',
        tags: ['enrolments'],
        querystring: EnrolmentListQuerySchema,
        response: { 200: EnrolmentListResponseSchema },
      },
    },
    (request) => listEnrolments(database, request.query),
  );

  app.post(
    '/api/v1/admin/courses/:id/enrolments',
    {
      config: admin,
      schema: {
        summary: 'Enrol learners into a published course (restores withdrawn enrolments)',
        tags: ['enrolments'],
        params: IdParamsSchema,
        body: EnrolRequestSchema,
        response: { 200: EnrolResponseSchema },
      },
    },
    (request) =>
      enrolLearners(
        database,
        jobs,
        { ...auditContext(request), actorUserId: requireAuth(request).user.id },
        request.params.id,
        request.body,
      ),
  );

  app.put(
    '/api/v1/admin/enrolments/:id',
    {
      config: admin,
      schema: {
        summary: "Change an enrolment's batch",
        tags: ['enrolments'],
        params: IdParamsSchema,
        body: UpdateEnrolmentRequestSchema,
        response: { 200: EnrolmentSchema },
      },
    },
    (request) =>
      changeEnrolmentBatch(
        database,
        jobs,
        auditContext(request),
        request.params.id,
        request.body.batchId,
      ),
  );

  app.post(
    '/api/v1/admin/enrolments/:id/withdraw',
    {
      config: admin,
      schema: {
        summary: 'Withdraw a learner from a course (history is kept)',
        tags: ['enrolments'],
        params: IdParamsSchema,
        response: { 200: EnrolmentSchema },
      },
    },
    (request) => withdrawEnrolment(database, auditContext(request), request.params.id),
  );

  done();
};
