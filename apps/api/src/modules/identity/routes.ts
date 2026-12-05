import {
  ChangePasswordRequestSchema,
  ForgotPasswordRequestSchema,
  InspectPasswordTokenRequestSchema,
  InspectPasswordTokenResponseSchema,
  SessionResponseSchema,
  SetPasswordRequestSchema,
  SignInRequestSchema,
  SignInResponseSchema,
  TwoFactorCodeRequestSchema,
  TwoFactorConfirmRequestSchema,
  TwoFactorSetupRequestSchema,
  TwoFactorSetupResponseSchema,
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
import {
  auditContext,
  currentUser,
  forwardCookies,
  requireAuth,
  resolveSession,
} from './access.ts';
import { ACCOUNT_DEACTIVATED, type Auth } from './auth.ts';
import { changePassword, inspectPasswordToken, setPasswordWithToken } from './password-service.ts';
import { hashToken } from './tokens.ts';

export interface IdentityRouteOptions {
  auth: Auth;
  database: Database;
  jobs: JobQueue;
  adminMfaRequired: boolean;
}

const MINUTE = 60;
export const RATE_LIMITS = {
  signInPerIp: { limit: 30, windowSeconds: 15 * MINUTE },
  signInPerEmail: { limit: 10, windowSeconds: 15 * MINUTE },
  resetPerIp: { limit: 10, windowSeconds: 60 * MINUTE },
  resetPerEmail: { limit: 3, windowSeconds: 60 * MINUTE },
  tokenPerIp: { limit: 30, windowSeconds: 15 * MINUTE },
  changePasswordPerUser: { limit: 10, windowSeconds: 15 * MINUTE },
  // Better Auth also allows 5 codes per password step and locks the account after 10 in a row.
  twoFactorPerIp: { limit: 30, windowSeconds: 15 * MINUTE },
  twoFactorSetupPerUser: { limit: 10, windowSeconds: 15 * MINUTE },
} satisfies Record<string, RateLimitRule>;

const NoContent = z.undefined().describe('No content');

export const identityRoutes: FastifyPluginCallbackZod<IdentityRouteOptions> = (
  app,
  { auth, database, jobs, adminMfaRequired },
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
  /** Read back from the database, so the answer reflects the stored role and factor. */
  async function describeUser(userId: string) {
    const [row] = await database.db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        role: users.role,
        twoFactorEnabled: users.twoFactorEnabled,
      })
      .from(users)
      .where(eq(users.id, userId));
    if (row === undefined) throw new Error('signed-in user not found');
    return currentUser(row, adminMfaRequired);
  }

  app.post(
    '/api/v1/auth/sign-in',
    {
      config: { access: 'public' },
      schema: {
        summary: 'Sign in with email and password',
        tags: ['auth'],
        body: SignInRequestSchema,
        response: { 200: SignInResponseSchema },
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
        if ('twoFactorRedirect' in response) {
          // Password accepted; no session until the code is entered (D-35).
          const [user] = await database.db
            .select({ id: users.id })
            .from(users)
            .where(eq(users.email, email));
          await recordAudit(
            database.db,
            { ...context, actorUserId: user?.id ?? null },
            {
              action: 'auth.sign_in.code_requested',
              ...(user && { entityType: 'user', entityId: user.id }),
            },
          );
          return { twoFactorRequired: true as const };
        }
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
        return { user: await describeUser(user.id) };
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
    '/api/v1/auth/two-factor',
    {
      config: { access: 'public' },
      schema: {
        summary: 'Finish signing in with an authenticator code or a recovery code',
        tags: ['auth'],
        body: TwoFactorCodeRequestSchema,
        response: { 200: SessionResponseSchema },
      },
    },
    async (request, reply) => {
      await enforce(reply, `two-factor:ip:${request.ip}`, RATE_LIMITS.twoFactorPerIp);
      const { code } = request.body;
      const recovery = code.length === 10;
      const context = auditContext(request);
      const options = { headers: fromNodeHeaders(request.headers), returnHeaders: true } as const;
      let verified;
      try {
        verified = recovery
          ? await auth.api.verifyBackupCode({
              ...options,
              body: { code: `${code.slice(0, 5)}-${code.slice(5)}` },
            })
          : await auth.api.verifyTOTP({ ...options, body: { code } });
      } catch (error) {
        const method = recovery ? 'recovery-code' : 'authenticator';
        if (!isAPIError(error)) {
          // Usually a key encrypted under another AUTH_SECRET (rotated, or a restore into
          // another environment). Runbook: reset the Admin's second factor.
          request.log.error({ err: error }, 'second factor could not be checked');
          await recordAudit(database.db, context, {
            action: 'auth.sign_in.code_failed',
            metadata: { reason: 'unreadable', method },
          });
          throw new AppError(
            500,
            'two-factor-unavailable',
            'Your code could not be checked. Try again. If this keeps happening, ask the platform operator to reset your two-step sign-in.',
          );
        }
        const errorCode: unknown = error.body?.code;
        const reason = typeof errorCode === 'string' ? errorCode : 'unknown';
        await recordAudit(database.db, context, {
          action: 'auth.sign_in.code_failed',
          metadata: { reason, method },
        });
        switch (reason) {
          case ACCOUNT_DEACTIVATED:
            throw new AppError(
              403,
              'account-not-active',
              'Your account is not active. Contact your administrator.',
            );
          case 'INVALID_TWO_FACTOR_COOKIE':
          case 'TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE':
            throw new AppError(
              401,
              'sign-in-expired',
              'This sign-in has expired. Enter your email and password again.',
            );
          case 'ACCOUNT_TEMPORARILY_LOCKED':
            throw new AppError(
              429,
              'account-locked',
              'Too many wrong codes. Wait 15 minutes, then sign in again.',
            );
          default:
            throw new AppError(401, 'invalid-code', 'The code is incorrect or has expired.');
        }
      }
      forwardCookies(reply, verified.headers);
      const user = verified.response.user;
      await recordAudit(
        database.db,
        { ...context, actorUserId: user.id },
        {
          action: 'auth.sign_in.succeeded',
          entityType: 'user',
          entityId: user.id,
          metadata: { secondFactor: recovery ? 'recovery-code' : 'authenticator' },
        },
      );
      return { user: await describeUser(user.id) };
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
    (request: FastifyRequest) => ({
      user: currentUser(requireAuth(request).user, adminMfaRequired),
    }),
  );

  /** Admins only (D-35); Learners keep password-only sign-in. */
  const requireAdminWithoutMfa = (request: FastifyRequest) => {
    const { user } = requireAuth(request);
    if (user.role !== 'ADMIN') {
      throw new AppError(403, 'forbidden', 'You do not have permission to do this.');
    }
    if (user.twoFactorEnabled) {
      throw new AppError(409, 'mfa-already-enabled', 'Two-step sign-in is already set up.');
    }
    return user;
  };

  app.post(
    '/api/v1/me/two-factor/setup',
    {
      config: { access: 'authenticated' },
      schema: {
        summary: 'Start setting up an authenticator app (Admins)',
        tags: ['account'],
        body: TwoFactorSetupRequestSchema,
        response: { 200: TwoFactorSetupResponseSchema },
      },
    },
    async (request, reply) => {
      const user = requireAdminWithoutMfa(request);
      await enforce(reply, `two-factor-setup:user:${user.id}`, RATE_LIMITS.twoFactorSetupPerUser);
      try {
        // Replaces any unfinished set-up, so only the newest QR code works.
        const result = await auth.api.enableTwoFactor({
          body: { password: request.body.password, method: 'totp' },
          headers: fromNodeHeaders(request.headers),
        });
        await recordAudit(database.db, auditContext(request), {
          action: 'auth.two_factor.setup_started',
          entityType: 'user',
          entityId: user.id,
        });
        if (!('totpURI' in result)) throw new Error('authenticator set-up returned no key');
        return { totpUri: result.totpURI, recoveryCodes: result.backupCodes };
      } catch (error) {
        if (isAPIError(error) && error.body?.code === 'INVALID_PASSWORD') {
          throw new AppError(400, 'invalid-password', 'The password is incorrect.');
        }
        throw error;
      }
    },
  );

  app.post(
    '/api/v1/me/two-factor/confirm',
    {
      config: { access: 'authenticated' },
      schema: {
        summary: 'Finish setting up the authenticator app with its first code (Admins)',
        tags: ['account'],
        body: TwoFactorConfirmRequestSchema,
        response: { 200: SessionResponseSchema },
      },
    },
    async (request, reply) => {
      const user = requireAdminWithoutMfa(request);
      await enforce(reply, `two-factor-setup:user:${user.id}`, RATE_LIMITS.twoFactorSetupPerUser);
      try {
        const { headers } = await auth.api.verifyTOTP({
          body: { code: request.body.code },
          headers: fromNodeHeaders(request.headers),
          returnHeaders: true,
        });
        forwardCookies(reply, headers);
      } catch (error) {
        if (!isAPIError(error)) throw error;
        if (error.body?.code === 'TOTP_NOT_ENABLED') {
          throw new AppError(409, 'mfa-setup-not-started', 'Start the set-up again.');
        }
        throw new AppError(400, 'invalid-code', 'The code is incorrect or has expired.');
      }
      await recordAudit(database.db, auditContext(request), {
        action: 'auth.two_factor.enabled',
        entityType: 'user',
        entityId: user.id,
      });
      return { user: currentUser({ ...user, twoFactorEnabled: true }, adminMfaRequired) };
    },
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
