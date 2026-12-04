import {
  InviteUserRequestSchema,
  UpdateUserRequestSchema,
  UserIdParamsSchema,
  UserListQuerySchema,
  UserListResponseSchema,
  UserSummarySchema,
} from '@elearning/contracts';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import type { Database } from '../../db/client.ts';
import type { JobQueue } from '../../jobs/queue.ts';
import { AppError } from '../../lib/errors.ts';
import { consumeRateLimit } from '../../lib/rate-limit.ts';
import { auditContext, requireAuth } from '../identity/access.ts';
import {
  deactivateUser,
  getUser,
  inviteUser,
  listUsers,
  reactivateUser,
  renameUser,
  resendInvitation,
} from './service.ts';

export interface UserRouteOptions {
  database: Database;
  jobs: JobQueue;
}

const RESEND_LIMIT = { limit: 5, windowSeconds: 60 * 60 };

export const userRoutes: FastifyPluginCallbackZod<UserRouteOptions> = (
  app,
  { database, jobs },
  done,
) => {
  const admin = { access: 'admin' as const };
  const tags = ['users'];

  app.get(
    '/api/v1/admin/users',
    {
      config: admin,
      schema: {
        summary: 'List users',
        tags,
        querystring: UserListQuerySchema,
        response: { 200: UserListResponseSchema },
      },
    },
    (request) => listUsers(database, request.query),
  );

  app.post(
    '/api/v1/admin/users',
    {
      config: admin,
      schema: {
        summary: 'Invite a user (sends a set-password email)',
        tags,
        body: InviteUserRequestSchema,
        response: { 201: UserSummarySchema },
      },
    },
    async (request, reply) => {
      const user = await inviteUser(database, jobs, auditContext(request), request.body);
      return reply.status(201).send(user);
    },
  );

  app.get(
    '/api/v1/admin/users/:id',
    {
      config: admin,
      schema: {
        summary: 'Get a user',
        tags,
        params: UserIdParamsSchema,
        response: { 200: UserSummarySchema },
      },
    },
    (request) => getUser(database, request.params.id),
  );

  app.put(
    '/api/v1/admin/users/:id',
    {
      config: admin,
      schema: {
        summary: "Change a user's name (email stays fixed)",
        tags,
        params: UserIdParamsSchema,
        body: UpdateUserRequestSchema,
        response: { 200: UserSummarySchema },
      },
    },
    (request) => renameUser(database, auditContext(request), request.params.id, request.body.name),
  );

  app.post(
    '/api/v1/admin/users/:id/deactivate',
    {
      config: admin,
      schema: {
        summary: 'Deactivate a user and revoke their sessions',
        tags,
        params: UserIdParamsSchema,
        response: { 200: UserSummarySchema },
      },
    },
    (request) =>
      deactivateUser(
        database,
        { ...auditContext(request), actorUserId: requireAuth(request).user.id },
        request.params.id,
      ),
  );

  app.post(
    '/api/v1/admin/users/:id/reactivate',
    {
      config: admin,
      schema: {
        summary: 'Reactivate a deactivated user',
        tags,
        params: UserIdParamsSchema,
        response: { 200: UserSummarySchema },
      },
    },
    (request) => reactivateUser(database, auditContext(request), request.params.id),
  );

  app.post(
    '/api/v1/admin/users/:id/resend-invitation',
    {
      config: admin,
      schema: {
        summary: 'Send a new invitation email to a user who has not set a password',
        tags,
        params: UserIdParamsSchema,
        response: { 200: UserSummarySchema },
      },
    },
    async (request) => {
      const limit = await consumeRateLimit(
        database.db,
        `resend:user:${request.params.id}`,
        RESEND_LIMIT,
      );
      if (!limit.allowed) {
        throw new AppError(
          429,
          'rate-limited',
          'Too many invitations sent to this user. Try again later.',
        );
      }
      return resendInvitation(database, jobs, auditContext(request), request.params.id);
    },
  );
  done();
};
