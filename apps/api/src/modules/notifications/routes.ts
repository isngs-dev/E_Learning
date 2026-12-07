import { NotificationListResponseSchema } from '@elearning/contracts';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Database } from '../../db/client.ts';
import { requireAuth } from '../identity/access.ts';
import { listNotifications, markNotificationsRead } from './service.ts';

export const notificationRoutes: FastifyPluginCallbackZod<{ database: Database }> = (
  app,
  { database },
  done,
) => {
  const learner = { access: 'learner' as const };
  const tags = ['notifications'];

  app.get(
    '/api/v1/learner/notifications',
    {
      config: learner,
      schema: {
        summary: 'My latest notifications and the unread count',
        tags,
        response: { 200: NotificationListResponseSchema },
      },
    },
    (request) => listNotifications(database.db, requireAuth(request).user.id),
  );

  app.post(
    '/api/v1/learner/notifications/read',
    {
      config: learner,
      schema: {
        summary: 'Mark all my notifications read',
        tags,
        response: { 204: z.undefined().describe('No content') },
      },
    },
    async (request, reply) => {
      await markNotificationsRead(database.db, requireAuth(request).user.id);
      return reply.status(204).send();
    },
  );

  done();
};
