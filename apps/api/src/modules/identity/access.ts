import type { CurrentUser, Role } from '@elearning/contracts';
import { eq } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { fromNodeHeaders } from 'better-auth/node';
import type { Database } from '../../db/client.ts';
import { sessions } from '../../db/schema/index.ts';
import { AppError } from '../../lib/errors.ts';
import { sendProblem } from '../../plugins/errors.ts';
import { recordAudit } from '../audit/record.ts';
import { SESSION_ABSOLUTE_MS, type Auth } from './auth.ts';

/**
 * Every /api route must declare who may call it. Routes without a declaration
 * fail at startup (deny by default), and this hook is the single enforcement point.
 */
export type RouteAccess = 'public' | 'authenticated' | 'admin' | 'learner';

export interface AuthContext {
  user: { id: string; name: string; email: string; role: Role; twoFactorEnabled: boolean };
  sessionId: string;
}

/** D-35: an Admin without an authenticator app may only reach the set-up routes. */
export function mfaSetupRequired(user: AuthContext['user'], adminMfaRequired: boolean): boolean {
  return adminMfaRequired && user.role === 'ADMIN' && !user.twoFactorEnabled;
}

/** The signed-in user as the API describes it. */
export function currentUser(user: AuthContext['user'], adminMfaRequired: boolean): CurrentUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    mfaSetupRequired: mfaSetupRequired(user, adminMfaRequired),
    twoFactorEnabled: user.twoFactorEnabled,
  };
}

declare module 'fastify' {
  interface FastifyContextConfig {
    access?: RouteAccess;
  }
  interface FastifyRequest {
    auth: AuthContext | null;
  }
}

const REQUIRED_ROLE: Partial<Record<RouteAccess, Role>> = { admin: 'ADMIN', learner: 'LEARNER' };

/** Route groups whose access level is fixed by their URL prefix (S1.5). */
const PREFIX_ACCESS: [prefix: string, access: RouteAccess][] = [
  ['/api/v1/admin/', 'admin'],
  ['/api/v1/learner/', 'learner'],
];

/** Startup check for one route: returns an error message, or null when the declaration is valid. */
export function routeAccessError(url: string, access: RouteAccess | undefined): string | null {
  if (!url.startsWith('/api/')) return null;
  if (access === undefined) return `must declare config.access`;
  const required = PREFIX_ACCESS.find(([prefix]) => url.startsWith(prefix))?.[1];
  if (required !== undefined && access !== required) return `must use access '${required}'`;
  return null;
}

/**
 * Learner-owned resources: answers 404, not 403, so other learners' records are not
 * revealed to exist. Admins pass (they manage every learner's data).
 */
export function assertOwnsResource(auth: AuthContext, ownerUserId: string): void {
  if (auth.user.role === 'ADMIN' || auth.user.id === ownerUserId) return;
  throw new AppError(404, 'not-found', 'This item does not exist.');
}

/** Forwards refreshed/cleared session cookies from Better Auth to the client. */
export function forwardCookies(reply: FastifyReply, headers: Headers | null | undefined): void {
  const cookies = headers?.getSetCookie() ?? [];
  if (cookies.length > 0) reply.header('set-cookie', cookies);
}

/** Resolves and validates the caller's session; null when absent, expired or revoked. */
export async function resolveSession(
  auth: Auth,
  database: Database,
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<AuthContext | null> {
  const { headers, response } = await auth.api.getSession({
    headers: fromNodeHeaders(request.headers),
    returnHeaders: true,
  });
  forwardCookies(reply, headers);
  if (response === null) return null;

  const { session, user } = response;
  const overAbsoluteLimit =
    Date.now() - new Date(session.createdAt).getTime() > SESSION_ABSOLUTE_MS;
  if (user.status !== 'ACTIVE' || overAbsoluteLimit) {
    await database.db.delete(sessions).where(eq(sessions.id, session.id));
    return null;
  }
  return {
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role as Role,
      twoFactorEnabled: user.twoFactorEnabled === true,
    },
    sessionId: session.id,
  };
}

export function registerAccessControl(
  app: FastifyInstance,
  {
    auth,
    database,
    adminMfaRequired,
  }: { auth: Auth; database: Database; adminMfaRequired: boolean },
): void {
  app.decorateRequest('auth', null);

  app.addHook('onRoute', (route) => {
    const problem = routeAccessError(route.url, route.config?.access);
    if (problem !== null) throw new Error(`Route ${String(route.method)} ${route.url} ${problem}`);
  });

  app.addHook('onRequest', async (request, reply) => {
    const access = request.routeOptions.config.access;
    if (access === undefined || access === 'public') return;

    const context = await resolveSession(auth, database, request, reply);
    if (context === null) {
      return sendProblem(reply, {
        type: 'urn:elearning:problem:authentication-required',
        title: 'Unauthorized',
        status: 401,
        detail: 'Sign in to continue.',
        requestId: request.id,
      });
    }

    const requiredRole = REQUIRED_ROLE[access];
    if (requiredRole !== undefined && context.user.role !== requiredRole) {
      request.log.warn({ userId: context.user.id, access }, 'access denied');
      await recordAudit(
        database.db,
        { actorUserId: context.user.id, requestId: request.id, ipAddress: request.ip },
        {
          action: 'authz.denied',
          metadata: { method: request.method, route: request.routeOptions.url ?? null },
        },
      );
      return sendProblem(reply, {
        type: 'urn:elearning:problem:forbidden',
        title: 'Forbidden',
        status: 403,
        detail: 'You do not have permission to do this.',
        requestId: request.id,
      });
    }
    if (access === 'admin' && mfaSetupRequired(context.user, adminMfaRequired)) {
      return sendProblem(reply, {
        type: 'urn:elearning:problem:mfa-setup-required',
        title: 'Forbidden',
        status: 403,
        detail: 'Set up two-step sign-in before using Admin screens.',
        requestId: request.id,
      });
    }
    request.auth = context;
  });
}

/** For handlers on non-public routes: the hook guarantees a context exists. */
export function requireAuth(request: FastifyRequest): AuthContext {
  if (request.auth === null) throw new Error('requireAuth used on a public route');
  return request.auth;
}

export function auditContext(request: FastifyRequest) {
  return {
    actorUserId: request.auth?.user.id ?? null,
    requestId: request.id,
    ipAddress: request.ip,
  };
}
