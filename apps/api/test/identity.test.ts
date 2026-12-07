import { randomBytes, randomUUID } from 'node:crypto';
import type {
  ProblemDetails,
  SessionResponse,
  SignInResponse,
  TwoFactorSetupResponse,
  UserListResponse,
  UserSummary,
} from '@elearning/contracts';
import { and, eq, sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { loadConfig } from '../src/config/env.ts';
import { createDatabase } from '../src/db/client.ts';
import {
  accounts,
  auditEvents,
  emailCodes,
  passwordTokens,
  sessions,
  users,
} from '../src/db/schema/index.ts';
import type { JobQueue } from '../src/jobs/queue.ts';
import { QUEUES, type SendEmailCodeJob } from '../src/jobs/queues.ts';
import type { EmailMessage } from '../src/lib/mailer.ts';
import { MAX_FAILED_ATTEMPTS, sendEmailCode } from '../src/modules/identity/email-codes.ts';
import { RATE_LIMITS } from '../src/modules/identity/routes.ts';
import { purgeExpired, sendPasswordLink } from '../src/modules/identity/jobs.ts';
import { resetSecondFactor } from '../src/modules/identity/mfa-reset.ts';
import { hashPassword } from '../src/modules/identity/password-hashing.ts';
import { generateToken, hashToken } from '../src/modules/identity/tokens.ts';
import { testEnv, testStorageEnv } from './env.ts';
import { totp } from './totp.ts';

const ORIGIN = 'http://localhost:3100';
/** Generated per run so no credential-like literal is committed. */
const testPassword = () => `Test-${randomBytes(12).toString('base64url')}`;
const PASSWORD = testPassword();
const NEW_PASSWORD = testPassword();
const silentLogger = { error: () => undefined, info: () => undefined };

const database = createDatabase({
  url: testEnv.TEST_DATABASE_URL,
  poolMax: 4,
  applicationName: 'identity-test',
  logger: silentLogger,
});
/** Owner connection, used only to reset tables the runtime role may not truncate. */
const owner = new pg.Pool({ connectionString: testEnv.TEST_DATABASE_MIGRATOR_URL, max: 1 });
const runtime = new pg.Pool({ connectionString: testEnv.TEST_DATABASE_URL, max: 1 });

const sentJobs: { name: string; data: unknown }[] = [];
const jobs: JobQueue = {
  send: (name, data) => {
    sentJobs.push({ name, data });
    return Promise.resolve();
  },
  stop: () => Promise.resolve(),
};

/** Runs the queued email-code jobs as the worker would, and returns what was emailed. */
async function deliverCodes(): Promise<EmailMessage[]> {
  const outbox: EmailMessage[] = [];
  const mailer = {
    send: (message: EmailMessage) => Promise.resolve(void outbox.push(message)),
    close: () => undefined,
  };
  const queued = sentJobs.filter((job) => job.name === QUEUES.sendEmailCode);
  sentJobs.length = 0;
  for (const job of queued) {
    await sendEmailCode(
      { database, mailer, publicOrigin: ORIGIN, logger: silentLogger },
      job.data as SendEmailCodeJob,
    );
  }
  return outbox;
}

const codeIn = (message?: EmailMessage) =>
  /Your code: (\d{6})/.exec(message?.text ?? '')?.[1] ?? '';
/** A 6-digit code that is certainly not `code`. */
const otherCode = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');

async function makeApp(publicOrigin = ORIGIN, adminMfaRequired = false) {
  const config = loadConfig({
    DATABASE_URL: testEnv.TEST_DATABASE_URL,
    LOG_LEVEL: 'silent',
    NODE_ENV: 'test',
    PUBLIC_ORIGIN: publicOrigin,
    AUTH_SECRET: randomBytes(32).toString('base64url'),
    ADMIN_MFA_REQUIRED: String(adminMfaRequired),
    ...testStorageEnv,
  });
  const app = await buildApp({
    config,
    database: { ...database, close: () => Promise.resolve() },
    jobs,
  });
  await app.ready();
  return app;
}

const app = await makeApp();
const mfaApp = await makeApp(ORIGIN, true);

afterAll(async () => {
  await app.close();
  await mfaApp.close();
  await database.close();
  await owner.end();
  await runtime.end();
});

beforeEach(async () => {
  sentJobs.length = 0;
  await owner.query(
    'truncate users, sessions, accounts, password_tokens, email_codes, verifications, rate_limits, audit_events cascade',
  );
});

type Role = 'ADMIN' | 'LEARNER';
type Status = 'INVITED' | 'ACTIVE' | 'DEACTIVATED';

async function createUser(
  role: Role,
  { status = 'ACTIVE', password = PASSWORD }: { status?: Status; password?: string | null } = {},
) {
  const email = `${role.toLowerCase()}-${randomUUID()}@example.test`;
  const [user] = await database.db
    .insert(users)
    .values({ name: `Test ${role}`, email, role, status, emailVerified: password !== null })
    .returning();
  if (user === undefined) throw new Error('insert failed');
  if (password !== null) {
    await database.db.insert(accounts).values({
      userId: user.id,
      accountId: user.id,
      providerId: 'credential',
      password: await hashPassword(password),
    });
  }
  return user;
}

async function issueToken(
  userId: string,
  purpose: 'INVITATION' | 'PASSWORD_RESET',
  expiresInMs = 3_600_000,
) {
  const token = generateToken();
  await database.db.insert(passwordTokens).values({
    userId,
    purpose,
    tokenHash: hashToken(token),
    expiresAt: new Date(Date.now() + expiresInMs),
  });
  return token;
}

function post(url: string, payload: object = {}, cookie?: string) {
  return app.inject({
    method: 'POST',
    url,
    payload,
    headers: { origin: ORIGIN, ...(cookie === undefined ? {} : { cookie }) },
  });
}

function get(url: string, cookie?: string) {
  return app.inject({ method: 'GET', url, headers: cookie === undefined ? {} : { cookie } });
}

async function signIn(email: string, password = PASSWORD): Promise<string> {
  const res = await post('/api/v1/auth/sign-in', { email, password });
  expect(res.statusCode).toBe(200);
  const cookie = res.cookies.find((c) => c.name === 'el.session');
  if (cookie === undefined) throw new Error('no session cookie');
  return `${cookie.name}=${cookie.value}`;
}

async function auditActions(): Promise<string[]> {
  const rows = await database.db
    .select({ action: auditEvents.action })
    .from(auditEvents)
    .orderBy(auditEvents.id);
  return rows.map((row) => row.action);
}

function withoutRequestId(res: { json: () => unknown }) {
  return { ...(res.json() as ProblemDetails), requestId: undefined };
}

describe('sign in and sign out (S1.2)', () => {
  it('signs in with a case-insensitive email and returns the user', async () => {
    const admin = await createUser('ADMIN');
    const res = await post('/api/v1/auth/sign-in', {
      email: admin.email.toUpperCase(),
      password: PASSWORD,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json<SessionResponse>().user).toEqual({
      id: admin.id,
      name: admin.name,
      email: admin.email,
      role: 'ADMIN',
      mfaSetupRequired: false,
      twoFactorEnabled: false,
    });
    const cookie = res.cookies.find((c) => c.name === 'el.session');
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/', maxAge: 3600 });

    const me = await get('/api/v1/me', `el.session=${cookie?.value ?? ''}`);
    expect(me.json<SessionResponse>().user.id).toBe(admin.id);
    const [row] = await database.db.select().from(users).where(eq(users.id, admin.id));
    expect(row?.lastSignInAt).toBeInstanceOf(Date);
    expect(await auditActions()).toEqual(['auth.sign_in.succeeded']);
  });

  it('gives the same answer for a wrong password, an unknown email and an invited user', async () => {
    const learner = await createUser('LEARNER');
    const invited = await createUser('LEARNER', { status: 'INVITED', password: null });
    const wrong = await post('/api/v1/auth/sign-in', {
      email: learner.email,
      password: 'Wrong-Password-123',
    });
    const unknown = await post('/api/v1/auth/sign-in', {
      email: 'nobody@example.test',
      password: PASSWORD,
    });
    const pending = await post('/api/v1/auth/sign-in', {
      email: invited.email,
      password: PASSWORD,
    });
    for (const res of [wrong, unknown, pending]) {
      expect(res.statusCode).toBe(401);
      expect(res.headers['set-cookie']).toBeUndefined();
    }
    expect(withoutRequestId(wrong)).toEqual(withoutRequestId(unknown));
    expect(withoutRequestId(pending)).toEqual(withoutRequestId(unknown));
    const failures = await database.db.select().from(auditEvents);
    expect(failures).toHaveLength(3);
    // The audit trail never stores the attempted email in clear text.
    expect(JSON.stringify(failures)).not.toContain('nobody@example.test');
  });

  it('refuses a deactivated user even with the right password', async () => {
    const learner = await createUser('LEARNER', { status: 'DEACTIVATED' });
    const res = await post('/api/v1/auth/sign-in', { email: learner.email, password: PASSWORD });
    expect(res.statusCode).toBe(403);
    expect(res.json<ProblemDetails>().type).toBe('urn:elearning:problem:account-not-active');
    expect(await database.db.select().from(sessions)).toHaveLength(0);
  });

  it('revokes the session on sign-out', async () => {
    const learner = await createUser('LEARNER');
    const cookie = await signIn(learner.email);
    const res = await post('/api/v1/auth/sign-out', {}, cookie);
    expect(res.statusCode).toBe(204);
    expect(res.cookies.find((c) => c.name === 'el.session')?.maxAge).toBe(0);
    expect((await get('/api/v1/me', cookie)).statusCode).toBe(401);
    expect(await database.db.select().from(sessions)).toHaveLength(0);
  });

  it('rate-limits sign-in attempts per email', async () => {
    const learner = await createUser('LEARNER');
    const attempt = () =>
      post('/api/v1/auth/sign-in', { email: learner.email, password: 'Wrong-Password-123' });
    for (let i = 0; i < RATE_LIMITS.signInPerEmail.limit; i += 1) {
      expect((await attempt()).statusCode).toBe(401);
    }
    const blocked = await attempt();
    expect(blocked.statusCode).toBe(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    // Even the right password is refused while the window is closed.
    const correct = await post('/api/v1/auth/sign-in', {
      email: learner.email,
      password: PASSWORD,
    });
    expect(correct.statusCode).toBe(429);
  });

  it('uses a __Host- Secure cookie when served over https', async () => {
    const httpsApp = await makeApp('https://learn.example.test');
    try {
      const learner = await createUser('LEARNER');
      const res = await httpsApp.inject({
        method: 'POST',
        url: '/api/v1/auth/sign-in',
        headers: { origin: 'https://learn.example.test' },
        payload: { email: learner.email, password: PASSWORD },
      });
      const cookie = res.cookies.find((c) => c.name === '__Host-el.session');
      expect(cookie).toMatchObject({ secure: true, httpOnly: true, path: '/' });
      expect(cookie?.domain).toBeUndefined();
      const me = await httpsApp.inject({
        method: 'GET',
        url: '/api/v1/me',
        headers: { cookie: `__Host-el.session=${cookie?.value ?? ''}` },
      });
      expect(me.statusCode).toBe(200);
    } finally {
      await httpsApp.close();
    }
  });
});

describe('session lifetime (S1.3)', () => {
  it('ends a session idle beyond its expiry', async () => {
    const learner = await createUser('LEARNER');
    const cookie = await signIn(learner.email);
    await database.db.update(sessions).set({ expiresAt: new Date(Date.now() - 1000) });
    expect((await get('/api/v1/me', cookie)).statusCode).toBe(401);
  });

  it('ends a session older than 12 hours even when active', async () => {
    const learner = await createUser('LEARNER');
    const cookie = await signIn(learner.email);
    await database.db
      .update(sessions)
      .set({ createdAt: sql`now() - interval '12 hours 1 minute'` });
    expect((await get('/api/v1/me', cookie)).statusCode).toBe(401);
    expect(await database.db.select().from(sessions)).toHaveLength(0);
  });

  it('revokes every session of a deactivated user immediately', async () => {
    const admin = await createUser('ADMIN');
    const learner = await createUser('LEARNER');
    const adminCookie = await signIn(admin.email);
    const learnerCookie = await signIn(learner.email);
    const res = await post(`/api/v1/admin/users/${learner.id}/deactivate`, {}, adminCookie);
    expect(res.statusCode).toBe(200);
    expect(res.json<UserSummary>().status).toBe('DEACTIVATED');
    expect((await get('/api/v1/me', learnerCookie)).statusCode).toBe(401);
  });
});

describe('password links (S1.4)', () => {
  it('sets the first password from an invitation, once', async () => {
    const invited = await createUser('LEARNER', { status: 'INVITED', password: null });
    const token = await issueToken(invited.id, 'INVITATION');

    const inspect = await post('/api/v1/auth/password/inspect', { token });
    expect(inspect.json()).toEqual({ status: 'valid', purpose: 'INVITATION' });

    expect(
      (await post('/api/v1/auth/password/set', { token, password: PASSWORD })).statusCode,
    ).toBe(204);
    const [row] = await database.db.select().from(users).where(eq(users.id, invited.id));
    expect(row).toMatchObject({ status: 'ACTIVE', emailVerified: true });
    await signIn(invited.email);

    const reuse = await post('/api/v1/auth/password/set', {
      token,
      password: 'Another-Long-Password-9',
    });
    expect(reuse.statusCode).toBe(400);
    expect(reuse.json<ProblemDetails>().type).toBe('urn:elearning:problem:invalid-link');
    expect((await post('/api/v1/auth/password/inspect', { token })).json()).toEqual({
      status: 'invalid',
    });
    expect(await auditActions()).toContain('auth.password.set');
  });

  it('rejects an expired link', async () => {
    const learner = await createUser('LEARNER');
    const token = await issueToken(learner.id, 'PASSWORD_RESET', -1000);
    expect((await post('/api/v1/auth/password/inspect', { token })).json()).toEqual({
      status: 'invalid',
    });
    expect(
      (await post('/api/v1/auth/password/set', { token, password: PASSWORD })).statusCode,
    ).toBe(400);
  });

  it('keeps the link usable when the new password fails the policy', async () => {
    const invited = await createUser('LEARNER', { status: 'INVITED', password: null });
    const token = await issueToken(invited.id, 'INVITATION');
    const weak = await post('/api/v1/auth/password/set', { token, password: 'password1234' });
    expect(weak.statusCode).toBe(400);
    expect(weak.json<ProblemDetails>().errors?.[0]?.path).toBe('/password');
    expect((await post('/api/v1/auth/password/inspect', { token })).json()).toMatchObject({
      status: 'valid',
    });
  });

  it('revokes existing sessions when a password is reset', async () => {
    const learner = await createUser('LEARNER');
    const cookie = await signIn(learner.email);
    const token = await issueToken(learner.id, 'PASSWORD_RESET');
    const newPassword = NEW_PASSWORD;
    expect(
      (await post('/api/v1/auth/password/set', { token, password: newPassword })).statusCode,
    ).toBe(204);
    expect((await get('/api/v1/me', cookie)).statusCode).toBe(401);
    await signIn(learner.email, newPassword);
    expect(
      (await post('/api/v1/auth/sign-in', { email: learner.email, password: PASSWORD })).statusCode,
    ).toBe(401);
  });

  it('answers forgot-password identically and queues codes only for eligible emails', async () => {
    const active = await createUser('LEARNER');
    const invited = await createUser('LEARNER', { status: 'INVITED', password: null });
    const deactivated = await createUser('LEARNER', { status: 'DEACTIVATED' });
    for (const email of [active.email, invited.email, deactivated.email, 'nobody@example.test']) {
      const res = await post('/api/v1/auth/password/forgot', { email });
      expect(res.statusCode).toBe(202);
      expect(res.body).toBe('');
    }
    expect(sentJobs.map((job) => job.name)).toEqual([QUEUES.sendEmailCode, QUEUES.sendEmailCode]);
    expect((await deliverCodes()).map((m) => m.to)).toEqual([active.email, invited.email]);
  });

  it('limits reset emails per address without changing the answer', async () => {
    const active = await createUser('LEARNER');
    for (let i = 0; i < RATE_LIMITS.resetPerEmail.limit + 2; i += 1) {
      expect((await post('/api/v1/auth/password/forgot', { email: active.email })).statusCode).toBe(
        202,
      );
    }
    expect(sentJobs).toHaveLength(RATE_LIMITS.resetPerEmail.limit);
  });

  it('resets a password with the emailed code, once, and ends every session (D-47)', async () => {
    const learner = await createUser('LEARNER');
    const cookie = await signIn(learner.email);
    await post('/api/v1/auth/password/forgot', { email: learner.email });
    const [message] = await deliverCodes();
    expect(message?.subject).toMatch(/password reset code/);
    const code = codeIn(message);
    // Only the hash is stored.
    expect(JSON.stringify(await database.db.select().from(emailCodes))).not.toContain(code);

    const reset = (body: object) =>
      post('/api/v1/auth/password/reset', { email: learner.email, ...body });
    const weak = await reset({ code, password: 'password1234' });
    expect(weak.statusCode).toBe(400);
    expect(weak.json<ProblemDetails>().errors?.[0]?.path).toBe('/password');
    const wrong = await reset({ code: otherCode(code), password: NEW_PASSWORD });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json<ProblemDetails>().type).toBe('urn:elearning:problem:invalid-code');

    expect((await reset({ code, password: NEW_PASSWORD })).statusCode).toBe(204);
    expect((await get('/api/v1/me', cookie)).statusCode).toBe(401);
    await signIn(learner.email, NEW_PASSWORD);
    expect((await reset({ code, password: testPassword() })).statusCode).toBe(400);
    expect(await auditActions()).toContain('auth.password.set');
  });

  it('ends a code after five wrong tries, on expiry, and when a newer one is sent', async () => {
    const learner = await createUser('LEARNER');
    const reset = (code: string) =>
      post('/api/v1/auth/password/reset', {
        email: learner.email,
        code,
        password: NEW_PASSWORD,
      });

    await post('/api/v1/auth/password/forgot', { email: learner.email });
    const first = codeIn((await deliverCodes())[0]);
    for (let i = 0; i < MAX_FAILED_ATTEMPTS; i += 1) {
      expect((await reset(otherCode(first))).statusCode).toBe(400);
    }
    expect((await reset(first)).statusCode).toBe(400);

    await post('/api/v1/auth/password/forgot', { email: learner.email });
    const older = codeIn((await deliverCodes())[0]);
    await post('/api/v1/auth/password/forgot', { email: learner.email });
    const newer = codeIn((await deliverCodes())[0]);
    if (older !== newer) expect((await reset(older)).statusCode).toBe(400);

    await database.db.update(emailCodes).set({ expiresAt: new Date(Date.now() - 1000) });
    expect((await reset(newer)).statusCode).toBe(400);
  });

  it('emails a fresh single-use link and invalidates older ones', async () => {
    const invited = await createUser('LEARNER', { status: 'INVITED', password: null });
    const older = await issueToken(invited.id, 'INVITATION');
    const outbox: EmailMessage[] = [];
    const deps = {
      database,
      mailer: {
        send: (message: EmailMessage) => Promise.resolve(void outbox.push(message)),
        close: () => undefined,
      },
      publicOrigin: ORIGIN,
      logger: silentLogger,
    };
    await sendPasswordLink(deps, { userId: invited.id, purpose: 'INVITATION' });

    expect(outbox).toHaveLength(1);
    const message = outbox[0];
    expect(message?.to).toBe(invited.email);
    const token = /#token=([A-Za-z0-9_-]+)/.exec(message?.text ?? '')?.[1] ?? '';
    expect(message?.text).toContain(`${ORIGIN}/set-password#token=`);
    expect((await post('/api/v1/auth/password/inspect', { token })).json()).toMatchObject({
      status: 'valid',
    });
    expect((await post('/api/v1/auth/password/inspect', { token: older })).json()).toEqual({
      status: 'invalid',
    });
    // Only the hash is stored.
    const stored = await database.db
      .select()
      .from(passwordTokens)
      .where(eq(passwordTokens.userId, invited.id));
    expect(JSON.stringify(stored)).not.toContain(token);

    // A user who is no longer invited gets nothing.
    await database.db.update(users).set({ status: 'ACTIVE' }).where(eq(users.id, invited.id));
    await sendPasswordLink(deps, { userId: invited.id, purpose: 'INVITATION' });
    expect(outbox).toHaveLength(1);
  });
});

describe('learner sign-up (S11.2)', () => {
  it('creates a signed-in, verified Learner only after the emailed code is accepted', async () => {
    const email = `new-${randomUUID()}@example.test`;
    expect((await post('/api/v1/auth/sign-up/code', { email })).statusCode).toBe(202);
    const [message] = await deliverCodes();
    expect(message?.to).toBe(email);
    expect(message?.subject).toMatch(/sign-up code/);
    expect(await database.db.select().from(users)).toHaveLength(0);

    const body = { name: 'Sam Signup', email, password: PASSWORD };
    const wrong = await post('/api/v1/auth/sign-up', { ...body, code: otherCode(codeIn(message)) });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json<ProblemDetails>().errors?.[0]?.path).toBe('/code');
    expect(await database.db.select().from(users)).toHaveLength(0);

    const res = await post('/api/v1/auth/sign-up', { ...body, code: codeIn(message) });
    expect(res.statusCode).toBe(201);
    expect(res.json<SessionResponse>().user).toMatchObject({ email, role: 'LEARNER' });
    const [row] = await database.db.select().from(users).where(eq(users.email, email));
    expect(row).toMatchObject({ status: 'ACTIVE', emailVerified: true, role: 'LEARNER' });
    const cookie = res.cookies.find((c) => c.name === 'el.session');
    expect((await get('/api/v1/me', `el.session=${cookie?.value ?? ''}`)).statusCode).toBe(200);
    expect(await auditActions()).toContain('auth.sign_up.completed');
  });

  it('emails an existing account holder instead of a code and answers the same', async () => {
    const learner = await createUser('LEARNER');
    expect(
      (await post('/api/v1/auth/sign-up/code', { email: learner.email.toUpperCase() })).statusCode,
    ).toBe(202);
    const [message] = await deliverCodes();
    expect(message?.subject).toMatch(/already have/);
    expect(codeIn(message)).toBe('');
    expect(message?.text).toContain(`${ORIGIN}/forgot-password`);
  });

  it('checks the password policy without using up the code', async () => {
    const email = `new-${randomUUID()}@example.test`;
    await post('/api/v1/auth/sign-up/code', { email });
    const code = codeIn((await deliverCodes())[0]);
    const weak = await post('/api/v1/auth/sign-up', {
      name: 'Sam',
      email,
      code,
      password: 'password1234',
    });
    expect(weak.statusCode).toBe(400);
    expect(weak.json<ProblemDetails>().errors?.[0]?.path).toBe('/password');
    expect(
      (await post('/api/v1/auth/sign-up', { name: 'Sam', email, code, password: PASSWORD }))
        .statusCode,
    ).toBe(201);
  });

  it('limits sign-up codes per address without changing the answer', async () => {
    const email = `new-${randomUUID()}@example.test`;
    for (let i = 0; i < RATE_LIMITS.signUpPerEmail.limit + 2; i += 1) {
      expect((await post('/api/v1/auth/sign-up/code', { email })).statusCode).toBe(202);
    }
    expect(sentJobs).toHaveLength(RATE_LIMITS.signUpPerEmail.limit);
  });
});

describe('account (S1.7)', () => {
  it('changes the password and signs out other sessions only', async () => {
    const learner = await createUser('LEARNER');
    const current = await signIn(learner.email);
    const other = await signIn(learner.email);
    const wrong = await post(
      '/api/v1/me/password',
      { currentPassword: 'Not-The-Password-1', newPassword: NEW_PASSWORD },
      current,
    );
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json<ProblemDetails>().errors?.[0]?.path).toBe('/currentPassword');

    const res = await post(
      '/api/v1/me/password',
      { currentPassword: PASSWORD, newPassword: NEW_PASSWORD },
      current,
    );
    expect(res.statusCode).toBe(204);
    expect((await get('/api/v1/me', current)).statusCode).toBe(200);
    expect((await get('/api/v1/me', other)).statusCode).toBe(401);
    expect(await auditActions()).toContain('auth.password.changed');
  });
});

describe('server-side authorisation (S1.5)', () => {
  type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';
  async function adminRoutes(): Promise<{ method: Method; url: string }[]> {
    const doc = (await get('/api/docs/openapi.json')).json<{
      paths: Record<string, Record<string, unknown>>;
    }>();
    return Object.entries(doc.paths)
      .filter(([path]) => path.startsWith('/api/v1/admin/'))
      .flatMap(([path, methods]) =>
        Object.keys(methods).map((method) => ({
          method: method.toUpperCase() as Method,
          url: path.replace('{id}', randomUUID()),
        })),
      );
  }

  it('refuses every Admin route to anonymous callers (401) and Learners (403)', async () => {
    const learner = await createUser('LEARNER');
    const cookie = await signIn(learner.email);
    const routes = await adminRoutes();
    expect(routes.length).toBeGreaterThanOrEqual(25);
    for (const route of routes) {
      const label = `${route.method} ${route.url}`;
      const call = (sessionCookie?: string) =>
        app.inject({
          method: route.method,
          url: route.url,
          ...(route.method === 'GET' ? {} : { payload: {} }),
          headers: {
            origin: ORIGIN,
            ...(sessionCookie === undefined ? {} : { cookie: sessionCookie }),
          },
        });
      expect((await call()).statusCode, label).toBe(401);
      expect((await call(cookie)).statusCode, label).toBe(403);
    }
    const denials = await database.db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.action, 'authz.denied'));
    expect(denials).toHaveLength(routes.length);
  });

  it('rejects state-changing requests from another origin', async () => {
    const learner = await createUser('LEARNER');
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/sign-in',
      headers: { origin: 'https://evil.example' },
      payload: { email: learner.email, password: PASSWORD },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json<ProblemDetails>().type).toBe('urn:elearning:problem:cross-site-request');
  });
});

describe('user administration (S1.6)', () => {
  it('invites an Admin, queues the email and rejects a duplicate email in any case', async () => {
    const admin = await createUser('ADMIN');
    const cookie = await signIn(admin.email);
    // D-16 revised: learners sign up themselves; only Admins are invited.
    const learnerInvite = await post(
      '/api/v1/admin/users',
      { name: 'Lee Learner', email: 'Lee@Example.test', role: 'LEARNER' },
      cookie,
    );
    expect(learnerInvite.statusCode).toBe(400);

    const res = await post(
      '/api/v1/admin/users',
      { name: 'Lee Admin', email: 'Lee@Example.test' },
      cookie,
    );
    expect(res.statusCode).toBe(201);
    const invited = res.json<UserSummary>();
    expect(invited).toMatchObject({ status: 'INVITED', role: 'ADMIN', lastSignInAt: null });
    expect(sentJobs).toEqual([
      { name: QUEUES.sendPasswordLink, data: { userId: invited.id, purpose: 'INVITATION' } },
    ]);

    const duplicate = await post(
      '/api/v1/admin/users',
      { name: 'Lee', email: 'lee@EXAMPLE.test', role: 'ADMIN' },
      cookie,
    );
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json<ProblemDetails>().errors?.[0]?.path).toBe('/email');
    expect(await auditActions()).toEqual(['auth.sign_in.succeeded', 'user.invited']);
  });

  it('lists users with search, filters and pagination', async () => {
    const admin = await createUser('ADMIN');
    const cookie = await signIn(admin.email);
    for (const name of ['Ana Ortiz', 'Ben Okafor', 'Chloe 100%']) {
      await database.db.insert(users).values({
        name,
        email: `${randomUUID()}@example.test`,
        role: 'LEARNER',
        status: 'INVITED',
      });
    }
    const list = async (query: string) =>
      (await get(`/api/v1/admin/users?${query}`, cookie)).json<UserListResponse>();

    expect((await list('role=LEARNER')).total).toBe(3);
    expect((await list('search=okafor')).items.map((u) => u.name)).toEqual(['Ben Okafor']);
    // LIKE wildcards in the search text are matched literally.
    expect((await list('search=%25')).items.map((u) => u.name)).toEqual(['Chloe 100%']);
    expect((await list('status=ACTIVE')).items.map((u) => u.id)).toEqual([admin.id]);
    const page = await list('sort=name&direction=asc&pageSize=2&page=2');
    expect(page).toMatchObject({ total: 4, page: 2, pageSize: 2 });
    expect(page.items.map((u) => u.name)).toEqual(['Chloe 100%', 'Test ADMIN']);
    expect((await get('/api/v1/admin/users?pageSize=101', cookie)).statusCode).toBe(400);
  });

  it('never lets an Admin deactivate themselves', async () => {
    const admin = await createUser('ADMIN');
    const cookie = await signIn(admin.email);
    const res = await post(`/api/v1/admin/users/${admin.id}/deactivate`, {}, cookie);
    expect(res.statusCode).toBe(409);
  });

  it('cannot lose the last active Admin when two Admins deactivate each other at once', async () => {
    const a = await createUser('ADMIN');
    const b = await createUser('ADMIN');
    const [cookieA, cookieB] = [await signIn(a.email), await signIn(b.email)];
    const results = await Promise.all([
      post(`/api/v1/admin/users/${b.id}/deactivate`, {}, cookieA),
      post(`/api/v1/admin/users/${a.id}/deactivate`, {}, cookieB),
    ]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 403]);
    const active = await database.db
      .select()
      .from(users)
      .where(and(eq(users.role, 'ADMIN'), eq(users.status, 'ACTIVE')));
    expect(active).toHaveLength(1);
  });

  it('reactivates to ACTIVE with a password, or INVITED without one', async () => {
    const admin = await createUser('ADMIN');
    const cookie = await signIn(admin.email);
    const withPassword = await createUser('LEARNER', { status: 'DEACTIVATED' });
    const withoutPassword = await createUser('LEARNER', { status: 'DEACTIVATED', password: null });
    const first = await post(`/api/v1/admin/users/${withPassword.id}/reactivate`, {}, cookie);
    const second = await post(`/api/v1/admin/users/${withoutPassword.id}/reactivate`, {}, cookie);
    expect(first.json<UserSummary>().status).toBe('ACTIVE');
    expect(second.json<UserSummary>().status).toBe('INVITED');
    await signIn(withPassword.email);
  });

  it('resends an invitation only to invited users', async () => {
    const admin = await createUser('ADMIN');
    const cookie = await signIn(admin.email);
    const invited = await createUser('LEARNER', { status: 'INVITED', password: null });
    const active = await createUser('LEARNER');
    expect(
      (await post(`/api/v1/admin/users/${invited.id}/resend-invitation`, {}, cookie)).statusCode,
    ).toBe(200);
    expect(
      (await post(`/api/v1/admin/users/${active.id}/resend-invitation`, {}, cookie)).statusCode,
    ).toBe(409);
    expect(
      (await post(`/api/v1/admin/users/${randomUUID()}/resend-invitation`, {}, cookie)).statusCode,
    ).toBe(404);
    expect(sentJobs).toHaveLength(1);
  });
});

describe('audit trail', () => {
  it('cannot be changed or deleted by the runtime role', async () => {
    const admin = await createUser('ADMIN');
    await signIn(admin.email);
    await expect(runtime.query("update audit_events set action = 'tampered'")).rejects.toThrow(
      /permission denied/,
    );
    await expect(runtime.query('delete from audit_events')).rejects.toThrow(/permission denied/);
    await expect(runtime.query('truncate audit_events')).rejects.toThrow(/permission denied/);
  });
});

describe('Admin two-step sign-in (S9.1, D-35)', () => {
  type Reply = Awaited<ReturnType<typeof mfaApp.inject>>;

  /** A minimal cookie jar: applies the reply's Set-Cookie headers to the previous ones. */
  function jar(res: Reply, previous = ''): string {
    const cookies = new Map(
      previous
        .split('; ')
        .filter(Boolean)
        .map((pair) => pair.split('=') as [string, string]),
    );
    for (const c of res.cookies) {
      if (c.value === '' || c.maxAge === 0) cookies.delete(c.name);
      else cookies.set(c.name, c.value);
    }
    return [...cookies].map(([name, value]) => `${name}=${value}`).join('; ');
  }
  const send = (url: string, payload: object, cookie = '') =>
    mfaApp.inject({ method: 'POST', url, payload, headers: { origin: ORIGIN, cookie } });
  const fetch = (url: string, cookie = '') =>
    mfaApp.inject({ method: 'GET', url, headers: { cookie } });
  const problem = (res: Reply) => res.json<ProblemDetails>().type.split(':').at(-1);

  /** A 6-digit code that the authenticator does not show now (or 30 s either side). */
  function wrongCode(uri: string): string {
    const valid = new Set([-30_000, 0, 30_000].map((d) => totp(uri, Date.now() + d)));
    let code = Number(totp(uri));
    while (valid.has(String(code).padStart(6, '0'))) code = (code + 1) % 1_000_000;
    return String(code).padStart(6, '0');
  }

  async function enrol(email: string) {
    const signIn = await send('/api/v1/auth/sign-in', { email, password: PASSWORD });
    let cookie = jar(signIn);
    const setup = await send('/api/v1/me/two-factor/setup', { password: PASSWORD }, cookie);
    expect(setup.statusCode).toBe(200);
    const { totpUri, recoveryCodes } = setup.json<TwoFactorSetupResponse>();
    const confirm = await send('/api/v1/me/two-factor/confirm', { code: totp(totpUri) }, cookie);
    expect(confirm.statusCode).toBe(200);
    cookie = jar(confirm, cookie);
    return { cookie, uri: totpUri, codes: recoveryCodes };
  }

  it('keeps an Admin out of Admin routes until an authenticator app is set up', async () => {
    const admin = await createUser('ADMIN');
    const signIn = await send('/api/v1/auth/sign-in', { email: admin.email, password: PASSWORD });
    expect(signIn.json<SessionResponse>().user.mfaSetupRequired).toBe(true);
    let cookie = jar(signIn);

    const blocked = await fetch('/api/v1/admin/users', cookie);
    expect(blocked.statusCode).toBe(403);
    expect(problem(blocked)).toBe('mfa-setup-required');
    expect((await fetch('/api/v1/me', cookie)).json<SessionResponse>().user.mfaSetupRequired).toBe(
      true,
    );

    const wrongPassword = await send('/api/v1/me/two-factor/setup', { password: 'nope' }, cookie);
    expect(wrongPassword.statusCode).toBe(400);
    expect(problem(wrongPassword)).toBe('invalid-password');

    const setup = await send('/api/v1/me/two-factor/setup', { password: PASSWORD }, cookie);
    const { totpUri, recoveryCodes } = setup.json<TwoFactorSetupResponse>();
    expect(totpUri).toMatch(/^otpauth:\/\/totp\/E-Learning:/);
    expect(recoveryCodes).toHaveLength(10);
    for (const code of recoveryCodes) expect(code).toMatch(/^[A-Za-z0-9]{5}-[A-Za-z0-9]{5}$/);

    const wrong = await send('/api/v1/me/two-factor/confirm', { code: wrongCode(totpUri) }, cookie);
    expect(wrong.statusCode).toBe(400);
    expect(problem(wrong)).toBe('invalid-code');
    expect((await fetch('/api/v1/admin/users', cookie)).statusCode).toBe(403);

    const confirm = await send('/api/v1/me/two-factor/confirm', { code: totp(totpUri) }, cookie);
    expect(confirm.statusCode).toBe(200);
    expect(confirm.json<SessionResponse>().user.mfaSetupRequired).toBe(false);
    cookie = jar(confirm, cookie);
    expect((await fetch('/api/v1/admin/users', cookie)).statusCode).toBe(200);

    const again = await send('/api/v1/me/two-factor/setup', { password: PASSWORD }, cookie);
    expect(again.statusCode).toBe(409);
    const actions = await auditActions();
    expect(actions).toContain('auth.two_factor.setup_started');
    expect(actions).toContain('auth.two_factor.enabled');
  });

  it('leaves Learners on password-only sign-in', async () => {
    const learner = await createUser('LEARNER');
    const signIn = await send('/api/v1/auth/sign-in', { email: learner.email, password: PASSWORD });
    expect(signIn.json<SessionResponse>().user.mfaSetupRequired).toBe(false);
    const setup = await send('/api/v1/me/two-factor/setup', { password: PASSWORD }, jar(signIn));
    expect(setup.statusCode).toBe(403);
  });

  it('asks for a code after the password, and takes each recovery code once', async () => {
    const admin = await createUser('ADMIN');
    const { uri, codes } = await enrol(admin.email);
    const credentials = { email: admin.email, password: PASSWORD };

    const step = await send('/api/v1/auth/sign-in', credentials);
    expect(step.statusCode).toBe(200);
    expect(step.json<SignInResponse>()).toEqual({ twoFactorRequired: true });
    expect(step.cookies.find((c) => c.name === 'el.session' && c.value !== '')).toBeUndefined();
    let cookie = jar(step);
    expect((await fetch('/api/v1/me', cookie)).statusCode).toBe(401);

    const wrong = await send('/api/v1/auth/two-factor', { code: wrongCode(uri) }, cookie);
    expect(wrong.statusCode).toBe(401);
    expect(problem(wrong)).toBe('invalid-code');
    const right = await send('/api/v1/auth/two-factor', { code: totp(uri) }, cookie);
    expect(right.statusCode).toBe(200);
    expect(right.json<SessionResponse>().user).toMatchObject({ id: admin.id, role: 'ADMIN' });
    cookie = jar(right, cookie);
    expect((await fetch('/api/v1/admin/users', cookie)).statusCode).toBe(200);

    const recovery = (codes[0] ?? '').replace('-', ' ');
    const first = jar(await send('/api/v1/auth/sign-in', credentials));
    expect((await send('/api/v1/auth/two-factor', { code: recovery }, first)).statusCode).toBe(200);
    const second = jar(await send('/api/v1/auth/sign-in', credentials));
    const reused = await send('/api/v1/auth/two-factor', { code: recovery }, second);
    expect(reused.statusCode).toBe(401);

    const noPassword = await send('/api/v1/auth/two-factor', { code: totp(uri) });
    expect(noPassword.statusCode).toBe(401);
    expect(problem(noPassword)).toBe('sign-in-expired');

    const actions = await auditActions();
    expect(actions).toContain('auth.sign_in.code_requested');
    expect(actions).toContain('auth.sign_in.code_failed');
    const [success] = await database.db
      .select({ metadata: auditEvents.metadata })
      .from(auditEvents)
      .where(
        and(
          eq(auditEvents.action, 'auth.sign_in.succeeded'),
          sql`${auditEvents.metadata}->>'secondFactor' = 'recovery-code'`,
        ),
      );
    expect(success).toBeDefined();
  });

  it('allows 5 codes per password step and locks the account after 10 wrong codes', async () => {
    const admin = await createUser('ADMIN');
    const { uri } = await enrol(admin.email);
    const credentials = { email: admin.email, password: PASSWORD };
    for (let round = 0; round < 2; round += 1) {
      const cookie = jar(await send('/api/v1/auth/sign-in', credentials));
      for (let i = 0; i < 5; i += 1) {
        const res = await send('/api/v1/auth/two-factor', { code: wrongCode(uri) }, cookie);
        expect(problem(res)).toBe('invalid-code');
      }
      if (round === 0) {
        const sixth = await send('/api/v1/auth/two-factor', { code: totp(uri) }, cookie);
        expect(problem(sixth)).toBe('sign-in-expired');
      }
    }
    const cookie = jar(await send('/api/v1/auth/sign-in', credentials));
    const locked = await send('/api/v1/auth/two-factor', { code: totp(uri) }, cookie);
    expect(locked.statusCode).toBe(429);
    expect(problem(locked)).toBe('account-locked');
  });

  it('explains when the stored key cannot be read under another AUTH_SECRET', async () => {
    const admin = await createUser('ADMIN');
    const { uri } = await enrol(admin.email);
    const rotated = await makeApp(ORIGIN, true); // new random AUTH_SECRET
    try {
      const credentials = { email: admin.email, password: PASSWORD };
      const step = await rotated.inject({
        method: 'POST',
        url: '/api/v1/auth/sign-in',
        payload: credentials,
        headers: { origin: ORIGIN },
      });
      const res = await rotated.inject({
        method: 'POST',
        url: '/api/v1/auth/two-factor',
        payload: { code: totp(uri) },
        headers: { origin: ORIGIN, cookie: jar(step) },
      });
      expect(res.statusCode).toBe(500);
      expect(problem(res)).toBe('two-factor-unavailable');
      expect(res.json<ProblemDetails>().detail).toMatch(/reset your two-step sign-in/);
    } finally {
      await rotated.close();
    }
  });

  it('lets an operator reset the factor, signing the Admin out everywhere', async () => {
    const admin = await createUser('ADMIN');
    const { cookie } = await enrol(admin.email);
    expect(await resetSecondFactor(database, admin.email.toUpperCase())).toBe('reset');
    expect((await fetch('/api/v1/me', cookie)).statusCode).toBe(401);
    const signIn = await send('/api/v1/auth/sign-in', { email: admin.email, password: PASSWORD });
    expect(signIn.json<SessionResponse>().user.mfaSetupRequired).toBe(true);
    expect(await auditActions()).toContain('auth.two_factor.reset');
    expect(await resetSecondFactor(database, 'nobody@example.test')).toBe('not-found');
  });

  it('purges what abandoned two-step sign-ins leave behind once expired', async () => {
    const admin = await createUser('ADMIN');
    await enrol(admin.email);
    await send('/api/v1/auth/sign-in', { email: admin.email, password: PASSWORD });
    const pending = sql`select count(*)::int as n from verifications`;
    const count = async () => (await database.db.execute<{ n: number }>(pending)).rows[0]?.n;
    expect(await count()).toBeGreaterThan(0);
    await owner.query(`update verifications set expires_at = now() - interval '1 minute'`);
    await purgeExpired({ database });
    expect(await count()).toBe(0);
  });
});
