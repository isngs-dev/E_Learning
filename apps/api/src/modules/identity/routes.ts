import {
  ChangePasswordRequestSchema,
  ForgotPasswordRequestSchema,
  InspectPasswordTokenRequestSchema,
  InspectPasswordTokenResponseSchema,
  SessionResponseSchema,
  SetPasswordRequestSchema,
  SignInRequestSchema,
  type Role,
} from '@elearning/contracts';
import { isAPIError } from 'better-auth/api';
import { fromNodeHeaders } from 'better-auth/node';
import { eq } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Database } from '../../db/client.ts';
import { users } from '../../db/schema/index.ts';
import type { JobQueue } from '../../jobs/queue.ts';
import { QUEUES, type SendPasswordLinkJob } from '../../jobs/queues.ts';
import { AppError } from '../../lib/errors.ts';
import { consumeRateLimit, type RateLimitRule } from '../../lib/rate-limit.ts';
import { recordAudit } from '../audit/record.ts';
import { auditContext, forwardCookies, requireAuth, resolveSession } from './access.ts';
import { ACCOUNT_DEACTIVATED, type Auth } from './auth.ts';
import { changePassword, inspectPasswordToken, setPasswordWithToken } from './password-service.ts';
import { hashToken } from './tokens.ts';

export interface IdentityRouteOptions {
  auth: Auth;
  database: Database;
  jobs: JobQueue;
}

const MINUTE = 60;
export const RATE_LIMITS = {
  signInPerIp: { limit: 30, windowSeconds: 15 * MINUTE },
  signInPerEmail: { limit: 10, windowSeconds: 15 * MINUTE },
  resetPerIp: { limit: 10, windowSeconds: 60 * MINUTE },
  resetPerEmail: { limit: 3, windowSeconds: 60 * MINUTE },
  tokenPerIp: { limit: 30, windowSeconds: 15 * MINUTE },
  changePasswordPerUser: { limit: 10, windowSeconds: 15 * MINUTE },
} satisfies Record<string, RateLimitRule>;

const NoContent = z.undefined().describe('No content');

export const identityRoutes: FastifyPluginCallbackZod<IdentityRouteOptions> = (
  app,
  { auth, database, jobs },
  done,
) => {
  async function enforce(reply: FastifyReply, key: string, rule: RateLimitRule): Promise<void> {
    const result = await consumeRateLimit(database.db, key, rule);
    if (!result.allowed) {
      reply.header('retry-after', String(result.retryAfterSeconds));
      throw new AppError(
        429,
        'rate-limited',
        'Too many attempts. Wait a few minutes and try again.',
      );
    }
  }
  const emailKey = (email: string) => hashToken(email.toLowerCase());

  app.post(
    '/api/v1/auth/sign-in',
    {
      config: { access: 'public' },
      schema: {
        summary: 'Sign in with email and password',
        tags: ['auth'],
        body: SignInRequestSchema,
        response: { 200: SessionResponseSchema },
      },
    },
    async (request, reply) => {
      const { email, password } = request.body;
      await enforce(reply, `sign-in:ip:${request.ip}`, RATE_LIMITS.signInPerIp);
      await enforce(reply, `sign-in:email:${emailKey(email)}`, RATE_LIMITS.signInPerEmail);
      const context = auditContext(request);
      try {
        const { headers, response } = await auth.api.signInEmail({
          body: { email, password, rememberMe: true },
          headers: fromNodeHeaders(request.headers),
          returnHeaders: true,
        });
        forwardCookies(reply, headers);
        const user = response.user;
        await recordAudit(
          database.db,
          { ...context, actorUserId: user.id },
          {
            action: 'auth.sign_in.succeeded',
            entityType: 'user',
            entityId: user.id,
          },
        );
        return {
          user: { id: user.id, name: user.name, email: user.email, role: user.role as Role },
        };
      } catch (error) {
        if (!isAPIError(error)) throw error;
        const deactivated = error.body?.code === ACCOUNT_DEACTIVATED;
        await recordAudit(database.db, context, {
          action: 'auth.sign_in.failed',
          metadata: {
            reason: deactivated ? 'not-active' : 'invalid-credentials',
            emailHash: emailKey(email),
          },
        });
        if (deactivated) {
          throw new AppError(
            403,
            'account-not-active',
            'Your account is not active. Contact your administrator.',
          );
        }
        throw new AppError(401, 'invalid-credentials', 'The email or password is incorrect.');
      }
    },
  );

  app.post(
    '/api/v1/auth/sign-out',
    {
      config: { access: 'public' },
      schema: {
        summary: 'Sign out and revoke the current session',
        tags: ['auth'],
        response: { 204: NoContent },
      },
    },
    async (request, reply) => {
      const current = await resolveSession(auth, database, request, reply);
      try {
        const { headers } = await auth.api.signOut({
          headers: fromNodeHeaders(request.headers),
          returnHeaders: true,
        });
        forwardCookies(reply, headers);
      } catch (error) {
        if (!isAPIError(error)) throw error;
      }
      if (current !== null) {
        await recordAudit(
          database.db,
          { ...auditContext(request), actorUserId: current.user.id },
          {
            action: 'auth.sign_out',
            entityType: 'user',
            entityId: current.user.id,
          },
        );
      }
      return reply.status(204).send();
    },
  );

  app.post(
    '/api/v1/auth/password/forgot',
    {
      config: { access: 'public' },
      schema: {
        summary: 'Request a password-reset email. Always answers 202 to avoid revealing accounts.',
        tags: ['auth'],
        body: ForgotPasswordRequestSchema,
        response: { 202: NoContent },
      },
    },
    async (request, reply) => {
      await enforce(reply, `reset:ip:${request.ip}`, RATE_LIMITS.resetPerIp);
      const email = request.body.email;
      const [user] = await database.db
        .select({ id: users.id, status: users.status })
        .from(users)
        .where(eq(users.email, email));
      const perEmail = await consumeRateLimit(
        database.db,
        `reset:email:${emailKey(email)}`,
        RATE_LIMITS.resetPerEmail,
      );
      if (user !== undefined && user.status !== 'DEACTIVATED' && perEmail.allowed) {
        const job: SendPasswordLinkJob = {
          userId: user.id,
          purpose: user.status === 'INVITED' ? 'INVITATION' : 'PASSWORD_RESET',
        };
        await database.transaction(async (tx) => {
          await jobs.send(QUEUES.sendPasswordLink, job, tx.sql);
          await recordAudit(tx.db, auditContext(request), {
            action: 'auth.password.reset_requested',
            entityType: 'user',
            entityId: user.id,
          });
        });
      }
      return reply.status(202).send();
    },
  );

  app.post(
    '/api/v1/auth/password/inspect',
    {
      config: { access: 'public' },
      schema: {
        summary: 'Check whether a password link is still usable',
        tags: ['auth'],
        body: InspectPasswordTokenRequestSchema,
        response: { 200: InspectPasswordTokenResponseSchema },
      },
    },
    async (request, reply) => {
      await enforce(reply, `token:ip:${request.ip}`, RATE_LIMITS.tokenPerIp);
      const token = await inspectPasswordToken(database, request.body.token);
      return token === null
        ? { status: 'invalid' as const }
        : { status: 'valid' as const, purpose: token.purpose };
    },
  );

  app.post(
    '/api/v1/auth/password/set',
    {
      config: { access: 'public' },
      schema: {
        summary: 'Set a password using an invitation or reset link',
        tags: ['auth'],
        body: SetPasswordRequestSchema,
        response: { 204: NoContent },
      },
    },
    async (request, reply) => {
      await enforce(reply, `token:ip:${request.ip}`, RATE_LIMITS.tokenPerIp);
      await setPasswordWithToken(
        database,
        auditContext(request),
        request.body.token,
        request.body.password,
      );
      return reply.status(204).send();
    },
  );

  app.get(
    '/api/v1/me',
    {
      config: { access: 'authenticated' },
      schema: {
        summary: 'The signed-in user',
        tags: ['account'],
        response: { 200: SessionResponseSchema },
      },
    },
    (request: FastifyRequest) => ({ user: requireAuth(request).user }),
  );

  app.post(
    '/api/v1/me/password',
    {
      config: { access: 'authenticated' },
      schema: {
        summary: 'Change the signed-in user’s password',
        tags: ['account'],
        body: ChangePasswordRequestSchema,
        response: { 204: NoContent },
      },
    },
    async (request, reply) => {
      const { user, sessionId } = requireAuth(request);
      await enforce(reply, `change-password:user:${user.id}`, RATE_LIMITS.changePasswordPerUser);
      await changePassword(database, auditContext(request), {
        userId: user.id,
        email: user.email,
        sessionId,
        currentPassword: request.body.currentPassword,
        newPassword: request.body.newPassword,
      });
      return reply.status(204).send();
    },
  );
  done();
};
