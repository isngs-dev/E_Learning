import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { twoFactor } from 'better-auth/plugins/two-factor';
import { APIError } from 'better-auth/api';
import { eq } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import type { AppConfig } from '../../config/env.ts';
import type { Db } from '../../db/client.ts';
import { accounts, sessions, twoFactors, users, verifications } from '../../db/schema/index.ts';
import { hashPassword, verifyPassword } from './password-hashing.ts';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@elearning/contracts';

/** D-34: signed out after 60 minutes idle (sliding), and after 12 hours regardless. */
export const SESSION_IDLE_SECONDS = 60 * 60;
export const SESSION_REFRESH_SECONDS = 5 * 60;
export const SESSION_ABSOLUTE_MS = 12 * 60 * 60 * 1000;

export const ACCOUNT_DEACTIVATED = 'ACCOUNT_DEACTIVATED';
/** Name authenticator apps show next to the account. */
export const TWO_FACTOR_ISSUER = 'E-Learning';

interface AuthOptions {
  db: Db;
  config: Pick<AppConfig, 'PUBLIC_ORIGIN' | 'AUTH_SECRET'>;
  logger: FastifyBaseLogger;
}

/**
 * Better Auth handles credential verification, session creation, refresh and cookies.
 * Its HTTP router is deliberately not mounted: the platform exposes only its own
 * validated, documented routes, which call `auth.api.*` on the server.
 */
export function createAuth({ db, config, logger }: AuthOptions) {
  const secureCookies = config.PUBLIC_ORIGIN.startsWith('https://');
  return betterAuth({
    appName: 'E-Learning',
    baseURL: config.PUBLIC_ORIGIN,
    basePath: '/api/v1/auth',
    secret: config.AUTH_SECRET,
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema: {
        user: users,
        session: sessions,
        account: accounts,
        verification: verifications,
        twoFactor: twoFactors,
      },
    }),
    // D-35: authenticator-app codes for Admins. Secrets and recovery codes are stored
    // encrypted with AUTH_SECRET. Devices are never trusted: every sign-in asks for a code.
    plugins: [
      twoFactor({
        issuer: TWO_FACTOR_ISSUER,
        backupCodeOptions: { amount: 10, length: 10 },
        accountLockout: { enabled: true, maxFailedAttempts: 10, durationSeconds: 15 * 60 },
      }),
    ],
    user: {
      additionalFields: {
        role: { type: 'string', input: false, required: true },
        status: { type: 'string', input: false, required: true },
      },
    },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      autoSignIn: false,
      requireEmailVerification: false,
      minPasswordLength: PASSWORD_MIN_LENGTH,
      maxPasswordLength: PASSWORD_MAX_LENGTH,
      password: { hash: hashPassword, verify: verifyPassword },
    },
    session: {
      expiresIn: SESSION_IDLE_SECONDS,
      updateAge: SESSION_REFRESH_SECONDS,
      // Every request reads the database, so revocation takes effect immediately.
      cookieCache: { enabled: false },
    },
    // Our own PostgreSQL-backed limiter protects the routes we expose.
    rateLimit: { enabled: false },
    trustedOrigins: [config.PUBLIC_ORIGIN],
    telemetry: { enabled: false },
    advanced: {
      cookiePrefix: 'el',
      // Better Auth's own secure prefix is `__Secure-`; `__Host-` is stricter (no Domain,
      // Path=/), so the session cookie is named explicitly instead.
      useSecureCookies: false,
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure: secureCookies,
      },
      cookies: { session_token: { name: secureCookies ? '__Host-el.session' : 'el.session' } },
      database: { generateId: false },
    },
    logger: {
      level: 'warn',
      log: (level, message) => {
        logger[level === 'debug' ? 'debug' : level]({ component: 'better-auth' }, message);
      },
    },
    databaseHooks: {
      session: {
        create: {
          // Runs only after the password has been verified, so it reveals nothing to guessers.
          before: async (session) => {
            const [user] = await db
              .select({ status: users.status })
              .from(users)
              .where(eq(users.id, session.userId));
            if (user?.status !== 'ACTIVE') {
              throw new APIError('FORBIDDEN', {
                code: ACCOUNT_DEACTIVATED,
                message: 'Account is not active',
              });
            }
          },
          after: async (session) => {
            await db
              .update(users)
              .set({ lastSignInAt: new Date() })
              .where(eq(users.id, session.userId));
          },
        },
      },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;
