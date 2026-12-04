import {
  AdminAssessmentSchema,
  AssessmentItemInputSchema,
  BenchmarkInputSchema,
  BenchmarkListResponseSchema,
  BenchmarkSchema,
  CourseAssessmentsSchema,
  CreateAssessmentRequestSchema,
  DraftSettingsRequestSchema,
  IdParamsSchema,
  MoveRequestSchema,
  ObjectiveInputSchema,
  ObjectiveListResponseSchema,
  ObjectiveSchema,
  RenameAssessmentRequestSchema,
} from '@elearning/contracts';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Database } from '../../db/client.ts';
import { actorOf } from '../courses/routes.ts';
import {
  addItem,
  archiveAssessment,
  copyPreQuestions,
  createAssessment,
  createBenchmark,
  createObjective,
  createVersion,
  getAssessment,
  listBenchmarks,
  listCourseAssessments,
  listObjectives,
  moveItem,
  publishAssessment,
  removeItem,
  renameAssessment,
  updateBenchmark,
  updateDraftSettings,
  updateItem,
  updateObjective,
} from './service.ts';

export interface AssessmentRouteOptions {
  database: Database;
}

export const assessmentRoutes: FastifyPluginCallbackZod<AssessmentRouteOptions> = (
  app,
  { database },
  done,
) => {
  const admin = { access: 'admin' as const };
  const params = IdParamsSchema;

  // --- Learning objectives -------------------------------------------------

  app.get(
    '/api/v1/admin/courses/:id/objectives',
    {
      config: admin,
      schema: {
        summary: 'List a course’s learning objectives',
        tags: ['assessments'],
        params,
        response: { 200: ObjectiveListResponseSchema },
      },
    },
    (request) => listObjectives(database.db, request.params.id),
  );

  app.post(
    '/api/v1/admin/courses/:id/objectives',
    {
      config: admin,
      schema: {
        summary: 'Add a learning objective',
        tags: ['assessments'],
        params,
        body: ObjectiveInputSchema,
        response: { 201: ObjectiveSchema },
      },
    },
    async (request, reply) =>
      reply
        .status(201)
        .send(await createObjective(database, actorOf(request), request.params.id, request.body)),
  );

  app.put(
    '/api/v1/admin/objectives/:id',
    {
      config: admin,
      schema: {
        summary: 'Reword a learning objective',
        tags: ['assessments'],
        params,
        body: ObjectiveInputSchema,
        response: { 200: ObjectiveSchema },
      },
    },
    (request) => updateObjective(database, actorOf(request), request.params.id, request.body),
  );

  for (const [action, archived] of [
    ['archive', true],
    ['reactivate', false],
  ] as const) {
    app.post(
      `/api/v1/admin/objectives/:id/${action}`,
      {
        config: admin,
        schema: {
          summary: archived ? 'Archive a learning objective' : 'Reactivate a learning objective',
          tags: ['assessments'],
          params,
          response: { 200: ObjectiveSchema },
        },
      },
      (request) => updateObjective(database, actorOf(request), request.params.id, { archived }),
    );
  }

  // --- Assessments ---------------------------------------------------------

  app.get(
    '/api/v1/admin/courses/:id/assessments',
    {
      config: admin,
      schema: {
        summary: 'List a course’s assessment stages',
        tags: ['assessments'],
        params,
        response: { 200: CourseAssessmentsSchema },
      },
    },
    (request) => listCourseAssessments(database.db, request.params.id),
  );

  app.post(
    '/api/v1/admin/courses/:id/assessments',
    {
      config: admin,
      schema: {
        summary: 'Set up an assessment for a stage',
        tags: ['assessments'],
        params,
        body: CreateAssessmentRequestSchema,
        response: { 201: AdminAssessmentSchema },
      },
    },
    async (request, reply) =>
      reply
        .status(201)
        .send(await createAssessment(database, actorOf(request), request.params.id, request.body)),
  );

  app.get(
    '/api/v1/admin/assessments/:id',
    {
      config: admin,
      schema: {
        summary: 'Get an assessment with its working version',
        tags: ['assessments'],
        params,
        response: { 200: AdminAssessmentSchema },
      },
    },
    (request) => getAssessment(database.db, request.params.id),
  );

  app.put(
    '/api/v1/admin/assessments/:id',
    {
      config: admin,
      schema: {
        summary: 'Rename an assessment',
        tags: ['assessments'],
        params,
        body: RenameAssessmentRequestSchema,
        response: { 200: AdminAssessmentSchema },
      },
    },
    (request) =>
      renameAssessment(database, actorOf(request), request.params.id, request.body.title),
  );

  app.post(
    '/api/v1/admin/assessments/:id/archive',
    {
      config: admin,
      schema: {
        summary: 'Remove an assessment that was never published',
        tags: ['assessments'],
        params,
        response: { 204: z.undefined() },
      },
    },
    async (request, reply) => {
      await archiveAssessment(database, actorOf(request), request.params.id);
      return reply.status(204).send();
    },
  );

  app.put(
    '/api/v1/admin/assessments/:id/draft',
    {
      config: admin,
      schema: {
        summary: 'Change the draft’s pass mark and pairing mode',
        tags: ['assessments'],
        params,
        body: DraftSettingsRequestSchema,
        response: { 200: AdminAssessmentSchema },
      },
    },
    (request) => updateDraftSettings(database, actorOf(request), request.params.id, request.body),
  );

  const actions = [
    ['versions', 'Start a new draft version from the published one', createVersion],
    ['publish', 'Publish the draft version', publishAssessment],
    [
      'copy-pre-questions',
      'Replace the draft’s questions with the pre-assessment’s',
      copyPreQuestions,
    ],
  ] as const;
  for (const [path, summary, run] of actions) {
    app.post(
      `/api/v1/admin/assessments/:id/${path}`,
      {
        config: admin,
        schema: {
          summary,
          tags: ['assessments'],
          params,
          response: { 200: AdminAssessmentSchema },
        },
      },
      (request) => run(database, actorOf(request), request.params.id),
    );
  }

  // --- Draft questions -----------------------------------------------------

  app.post(
    '/api/v1/admin/assessments/:id/items',
    {
      config: admin,
      schema: {
        summary: 'Add a question to the draft',
        tags: ['assessments'],
        params,
        body: AssessmentItemInputSchema,
        response: { 200: AdminAssessmentSchema },
      },
    },
    (request) => addItem(database, actorOf(request), request.params.id, request.body),
  );

  app.put(
    '/api/v1/admin/assessment-items/:id',
    {
      config: admin,
      schema: {
        summary: 'Edit a draft question',
        tags: ['assessments'],
        params,
        body: AssessmentItemInputSchema,
        response: { 200: AdminAssessmentSchema },
      },
    },
    (request) => updateItem(database, actorOf(request), request.params.id, request.body),
  );

  app.post(
    '/api/v1/admin/assessment-items/:id/move',
    {
      config: admin,
      schema: {
        summary: 'Move a draft question up or down',
        tags: ['assessments'],
        params,
        body: MoveRequestSchema,
        response: { 200: AdminAssessmentSchema },
      },
    },
    (request) => moveItem(database, actorOf(request), request.params.id, request.body.direction),
  );

  app.delete(
    '/api/v1/admin/assessment-items/:id',
    {
      config: admin,
      schema: {
        summary: 'Remove a draft question',
        tags: ['assessments'],
        params,
        response: { 200: AdminAssessmentSchema },
      },
    },
    (request) => removeItem(database, actorOf(request), request.params.id),
  );

  // --- Benchmarks and KRAs -------------------------------------------------

  app.get(
    '/api/v1/admin/courses/:id/benchmarks',
    {
      config: admin,
      schema: {
        summary: 'List a course’s benchmarks and KRAs',
        tags: ['assessments'],
        params,
        response: { 200: BenchmarkListResponseSchema },
      },
    },
    (request) => listBenchmarks(database.db, request.params.id),
  );

  app.post(
    '/api/v1/admin/courses/:id/benchmarks',
    {
      config: admin,
      schema: {
        summary: 'Add a benchmark or KRA',
        tags: ['assessments'],
        params,
        body: BenchmarkInputSchema,
        response: { 201: BenchmarkSchema },
      },
    },
    async (request, reply) =>
      reply
        .status(201)
        .send(await createBenchmark(database, actorOf(request), request.params.id, request.body)),
  );

  app.put(
    '/api/v1/admin/benchmarks/:id',
    {
      config: admin,
      schema: {
        summary: 'Edit a benchmark or KRA',
        tags: ['assessments'],
        params,
        body: BenchmarkInputSchema,
        response: { 200: BenchmarkSchema },
      },
    },
    (request) => updateBenchmark(database, actorOf(request), request.params.id, request.body),
  );

  for (const [action, archived] of [
    ['archive', true],
    ['reactivate', false],
  ] as const) {
    app.post(
      `/api/v1/admin/benchmarks/:id/${action}`,
      {
        config: admin,
        schema: {
          summary: archived ? 'Archive a benchmark' : 'Reactivate a benchmark',
          tags: ['assessments'],
          params,
          response: { 200: BenchmarkSchema },
        },
      },
      (request) => updateBenchmark(database, actorOf(request), request.params.id, { archived }),
    );
  }

  done();
};
