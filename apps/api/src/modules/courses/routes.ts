import {
  AdminCourseSchema,
  CourseInputSchema,
  CourseListQuerySchema,
  CourseListResponseSchema,
  IdParamsSchema,
  ItemInputSchema,
  LearnerCourseListResponseSchema,
  LearnerCourseSchema,
  LearnerResultsSchema,
  MoveRequestSchema,
  ResourceInputSchema,
  UploadCompleteRequestSchema,
  UploadPartsRequestSchema,
  UploadPartsResponseSchema,
  UploadStartRequestSchema,
  UploadStartResponseSchema,
} from '@elearning/contracts';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Database } from '../../db/client.ts';
import type { JobQueue } from '../../jobs/queue.ts';
import type { Storage } from '../../lib/storage.ts';
import { suggestedCourses } from '../ai/service.ts';
import { expireOverdue } from '../attempts/service.ts';
import { auditContext, requireAuth } from '../identity/access.ts';
import {
  adminResourceLink,
  getLearnerCourse,
  getLearnerResults,
  learnerResourceLink,
  listLearnerCourses,
  setResourceCompletion,
} from './delivery.ts';
import {
  addModule,
  addTopic,
  archiveCurriculumItem,
  changeCourseStatus,
  createCourse,
  getAdminCourse,
  listCourses,
  moveCurriculumItem,
  updateCourse,
  updateItem,
  type Actor,
  type ItemKind,
} from './service.ts';
import { cancelUpload, completeUpload, presignParts, startUpload } from './uploads.ts';

export interface CourseRouteOptions {
  database: Database;
  storage: Storage;
  jobs: JobQueue;
}

const NoContent = z.undefined();

export function actorOf(request: FastifyRequest): Actor {
  return { ...auditContext(request), actorUserId: requireAuth(request).user.id };
}

/** Sends the browser to a short-lived storage link; never cached. */
function redirectTo(reply: FastifyReply, url: string) {
  return reply.header('cache-control', 'no-store').redirect(url, 302);
}

export const courseRoutes: FastifyPluginCallbackZod<CourseRouteOptions> = (
  app,
  { database, storage, jobs },
  done,
) => {
  const admin = { access: 'admin' as const };
  const learner = { access: 'learner' as const };
  const tags = ['courses'];
  const course = { 200: AdminCourseSchema };

  // --- Admin: courses ------------------------------------------------------

  app.get(
    '/api/v1/admin/courses',
    {
      config: admin,
      schema: {
        summary: 'List courses',
        tags,
        querystring: CourseListQuerySchema,
        response: { 200: CourseListResponseSchema },
      },
    },
    (request) => listCourses(database, request.query),
  );

  app.post(
    '/api/v1/admin/courses',
    {
      config: admin,
      schema: {
        summary: 'Create a draft course',
        tags,
        body: CourseInputSchema,
        response: { 201: AdminCourseSchema },
      },
    },
    async (request, reply) =>
      reply.status(201).send(await createCourse(database, actorOf(request), request.body)),
  );

  app.get(
    '/api/v1/admin/courses/:id',
    {
      config: admin,
      schema: {
        summary: 'Get a course with its curriculum',
        tags,
        params: IdParamsSchema,
        response: course,
      },
    },
    (request) => getAdminCourse(database.db, request.params.id),
  );

  app.put(
    '/api/v1/admin/courses/:id',
    {
      config: admin,
      schema: {
        summary: 'Edit course details',
        tags,
        params: IdParamsSchema,
        body: CourseInputSchema,
        response: course,
      },
    },
    (request) => updateCourse(database, actorOf(request), request.params.id, request.body),
  );

  for (const transition of ['publish', 'deactivate', 'reactivate'] as const) {
    app.post(
      `/api/v1/admin/courses/:id/${transition}`,
      {
        config: admin,
        schema: {
          summary: `${transition[0]?.toUpperCase()}${transition.slice(1)} a course`,
          tags,
          params: IdParamsSchema,
          response: course,
        },
      },
      (request) => changeCourseStatus(database, actorOf(request), request.params.id, transition),
    );
  }

  // --- Admin: curriculum ---------------------------------------------------

  app.post(
    '/api/v1/admin/courses/:id/modules',
    {
      config: admin,
      schema: {
        summary: 'Add a module',
        tags,
        params: IdParamsSchema,
        body: ItemInputSchema,
        response: course,
      },
    },
    (request) => addModule(database, actorOf(request), request.params.id, request.body),
  );

  app.post(
    '/api/v1/admin/modules/:id/topics',
    {
      config: admin,
      schema: {
        summary: 'Add a topic to a module',
        tags,
        params: IdParamsSchema,
        body: ItemInputSchema,
        response: course,
      },
    },
    (request) => addTopic(database, actorOf(request), request.params.id, request.body),
  );

  const itemPaths: [ItemKind, string, z.ZodType<{ title: string; description: string }>][] = [
    ['module', 'modules', ItemInputSchema],
    ['topic', 'topics', ItemInputSchema],
    ['resource', 'resources', ResourceInputSchema],
  ];
  for (const [kind, path, body] of itemPaths) {
    app.put(
      `/api/v1/admin/${path}/:id`,
      {
        config: admin,
        schema: { summary: `Edit a ${kind}`, tags, params: IdParamsSchema, body, response: course },
      },
      (request) => updateItem(database, actorOf(request), kind, request.params.id, request.body),
    );
    app.post(
      `/api/v1/admin/${path}/:id/move`,
      {
        config: admin,
        schema: {
          summary: `Move a ${kind} up or down`,
          tags,
          params: IdParamsSchema,
          body: MoveRequestSchema,
          response: course,
        },
      },
      (request) =>
        moveCurriculumItem(
          database,
          actorOf(request),
          kind,
          request.params.id,
          request.body.direction,
        ),
    );
    app.post(
      `/api/v1/admin/${path}/:id/archive`,
      {
        config: admin,
        schema: {
          summary: `Remove a ${kind} (archived, not deleted)`,
          tags,
          params: IdParamsSchema,
          response: course,
        },
      },
      (request) => archiveCurriculumItem(database, actorOf(request), kind, request.params.id),
    );
  }

  // --- Admin: uploads and preview -------------------------------------------

  app.post(
    '/api/v1/admin/topics/:id/uploads',
    {
      config: admin,
      schema: {
        summary: 'Start uploading a file for a new resource',
        tags,
        params: IdParamsSchema,
        body: UploadStartRequestSchema,
        response: { 201: UploadStartResponseSchema },
      },
    },
    async (request, reply) =>
      reply
        .status(201)
        .send(
          await startUpload(database, storage, actorOf(request), request.params.id, request.body),
        ),
  );

  app.post(
    '/api/v1/admin/uploads/:id/parts',
    {
      config: admin,
      schema: {
        summary: 'Get upload links for file parts',
        tags,
        params: IdParamsSchema,
        body: UploadPartsRequestSchema,
        response: { 200: UploadPartsResponseSchema },
      },
    },
    (request) => presignParts(database, storage, request.params.id, request.body.partNumbers),
  );

  app.post(
    '/api/v1/admin/uploads/:id/complete',
    {
      config: admin,
      schema: {
        summary: 'Finish an upload and add the resource',
        tags,
        params: IdParamsSchema,
        body: UploadCompleteRequestSchema,
        response: course,
      },
    },
    (request) =>
      completeUpload(database, storage, jobs, actorOf(request), request.params.id, request.body),
  );

  app.delete(
    '/api/v1/admin/uploads/:id',
    {
      config: admin,
      schema: {
        summary: 'Cancel an unfinished upload',
        tags,
        params: IdParamsSchema,
        response: { 204: NoContent },
      },
    },
    async (request, reply) => {
      await cancelUpload(database, storage, request.params.id);
      return reply.status(204).send();
    },
  );

  app.get(
    '/api/v1/admin/resources/:id/file',
    {
      config: admin,
      schema: {
        summary: 'Open a verified file (redirects to a 5-minute link)',
        tags,
        params: IdParamsSchema,
      },
    },
    async (request, reply) =>
      redirectTo(reply, await adminResourceLink(database, storage, request.params.id)),
  );

  // --- Learner ---------------------------------------------------------------

  app.get(
    '/api/v1/learner/courses',
    {
      config: learner,
      schema: { summary: 'My courses', tags, response: { 200: LearnerCourseListResponseSchema } },
    },
    async (request) => {
      const learnerId = requireAuth(request).user.id;
      await expireOverdue(database, learnerId);
      return {
        items: await listLearnerCourses(database, learnerId),
        suggestions: await suggestedCourses(database.db, learnerId),
      };
    },
  );

  app.get(
    '/api/v1/learner/courses/:id/results',
    {
      config: learner,
      schema: {
        summary: 'My pre/post and objective figures for one course (results shown to me only)',
        tags,
        params: IdParamsSchema,
        response: { 200: LearnerResultsSchema },
      },
    },
    async (request) => getLearnerResults(database, requireAuth(request).user.id, request.params.id),
  );

  app.get(
    '/api/v1/learner/courses/:id',
    {
      config: learner,
      schema: {
        summary: 'One of my courses',
        tags,
        params: IdParamsSchema,
        response: { 200: LearnerCourseSchema },
      },
    },
    async (request) => {
      const learnerId = requireAuth(request).user.id;
      // Timed attempts that ran out are submitted first, so gating and states are current.
      await expireOverdue(database, learnerId);
      return getLearnerCourse(database, learnerId, request.params.id);
    },
  );

  for (const [method, completed] of [
    ['put', true],
    ['delete', false],
  ] as const) {
    app[method](
      '/api/v1/learner/resources/:id/completion',
      {
        config: learner,
        schema: {
          summary: completed ? 'Mark a resource complete' : 'Undo marking a resource complete',
          tags,
          params: IdParamsSchema,
          response: { 204: NoContent },
        },
      },
      async (request, reply) => {
        await setResourceCompletion(
          database,
          requireAuth(request).user.id,
          request.params.id,
          completed,
        );
        return reply.status(204).send();
      },
    );
  }

  app.get(
    '/api/v1/learner/resources/:id/file',
    {
      config: learner,
      schema: {
        summary: 'Open a resource file (redirects to a 5-minute link)',
        tags,
        params: IdParamsSchema,
      },
    },
    async (request, reply) =>
      redirectTo(
        reply,
        await learnerResourceLink(
          database,
          storage,
          requireAuth(request).user.id,
          request.params.id,
        ),
      ),
  );

  done();
};
