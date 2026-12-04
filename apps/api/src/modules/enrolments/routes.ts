import {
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
import type { Database } from '../../db/client.ts';
import { auditContext, requireAuth } from '../identity/access.ts';
import {
  changeEnrolmentBatch,
  createBatch,
  enrolLearners,
  listBatches,
  listEnrolments,
  setBatchArchived,
  updateBatch,
  withdrawEnrolment,
} from './service.ts';

export interface EnrolmentRouteOptions {
  database: Database;
}

export const enrolmentRoutes: FastifyPluginCallbackZod<EnrolmentRouteOptions> = (
  app,
  { database },
  done,
) => {
  const admin = { access: 'admin' as const };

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
