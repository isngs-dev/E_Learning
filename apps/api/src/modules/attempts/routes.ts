import {
  AdminAttemptSchema,
  AssessmentAttemptsResponseSchema,
  GradeRequestSchema,
  GradingQueueResponseSchema,
  GrantAttemptRequestSchema,
  IdParamsSchema,
  LearnerAssessmentSchema,
  SavedResponseSchema,
  SaveResponseRequestSchema,
} from '@elearning/contracts';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Database } from '../../db/client.ts';
import { actorOf } from '../courses/routes.ts';
import { requireAuth } from '../identity/access.ts';
import {
  expireOverdue,
  getAdminAttempt,
  getLearnerAssessment,
  gradeAttempt,
  gradingQueue,
  grantAttempt,
  listAssessmentAttempts,
  releaseResult,
  saveResponse,
  startAttempt,
  submitAttempt,
} from './service.ts';

export interface AttemptRouteOptions {
  database: Database;
}

export const attemptRoutes: FastifyPluginCallbackZod<AttemptRouteOptions> = (
  app,
  { database },
  done,
) => {
  const admin = { access: 'admin' as const };
  const learner = { access: 'learner' as const };
  const tags = ['attempts'];
  const params = IdParamsSchema;
  const learnerView = { 200: LearnerAssessmentSchema };
  const adminView = { 200: AdminAttemptSchema };

  // --- Learner ---------------------------------------------------------------

  app.get(
    '/api/v1/learner/assessments/:id',
    {
      config: learner,
      schema: { summary: 'One of my assessments', tags, params, response: learnerView },
    },
    async (request) => {
      const learnerId = requireAuth(request).user.id;
      await expireOverdue(database, learnerId);
      return getLearnerAssessment(database.db, learnerId, request.params.id);
    },
  );

  app.post(
    '/api/v1/learner/assessments/:id/attempts',
    {
      config: learner,
      schema: {
        summary: 'Start an attempt, or continue the one in progress',
        tags,
        params,
        response: learnerView,
      },
    },
    (request) => startAttempt(database, actorOf(request), request.params.id),
  );

  app.put(
    '/api/v1/learner/attempts/:id/responses/:itemId',
    {
      config: learner,
      schema: {
        summary: 'Save an answer',
        tags,
        params: z.object({ id: z.uuid(), itemId: z.uuid() }),
        body: SaveResponseRequestSchema,
        response: { 200: SavedResponseSchema },
      },
    },
    (request) =>
      saveResponse(
        database,
        requireAuth(request).user.id,
        request.params.id,
        request.params.itemId,
        request.body.answer,
      ),
  );

  app.post(
    '/api/v1/learner/attempts/:id/submit',
    {
      config: learner,
      schema: { summary: 'Submit an attempt', tags, params, response: learnerView },
    },
    (request) => submitAttempt(database, actorOf(request), request.params.id),
  );

  // --- Admin -----------------------------------------------------------------

  app.get(
    '/api/v1/admin/grading',
    {
      config: admin,
      schema: {
        summary: 'Attempts waiting for grading, oldest first',
        tags,
        response: { 200: GradingQueueResponseSchema },
      },
    },
    () => gradingQueue(database.db),
  );

  app.get(
    '/api/v1/admin/attempts/:id',
    { config: admin, schema: { summary: 'Review an attempt', tags, params, response: adminView } },
    (request) => getAdminAttempt(database.db, request.params.id),
  );

  app.post(
    '/api/v1/admin/attempts/:id/grades',
    {
      config: admin,
      schema: {
        summary: 'Grade descriptive answers',
        tags,
        params,
        body: GradeRequestSchema,
        response: adminView,
      },
    },
    (request) => gradeAttempt(database, actorOf(request), request.params.id, request.body.grades),
  );

  app.post(
    '/api/v1/admin/attempts/:id/release',
    {
      config: admin,
      schema: { summary: 'Release a held result', tags, params, response: adminView },
    },
    (request) => releaseResult(database, actorOf(request), request.params.id),
  );

  app.get(
    '/api/v1/admin/assessments/:id/attempts',
    {
      config: admin,
      schema: {
        summary: 'Attempts at an assessment',
        tags,
        params,
        response: { 200: AssessmentAttemptsResponseSchema },
      },
    },
    (request) => listAssessmentAttempts(database.db, request.params.id),
  );

  app.post(
    '/api/v1/admin/assessments/:id/attempt-grants',
    {
      config: admin,
      schema: {
        summary: 'Allow a learner one more attempt',
        tags,
        params,
        body: GrantAttemptRequestSchema,
        response: { 200: AssessmentAttemptsResponseSchema },
      },
    },
    (request) =>
      grantAttempt(database, actorOf(request), request.params.id, request.body.enrolmentId),
  );

  done();
};
