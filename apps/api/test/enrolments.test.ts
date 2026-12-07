import { randomBytes, randomUUID } from 'node:crypto';
import type {
  Batch,
  BatchListResponse,
  CatalogueResponse,
  EnrolResponse,
  Enrolment,
  EnrolmentListResponse,
  LearnerCourseListResponse,
  NotificationListResponse,
  ProblemDetails,
  UserSummary,
} from '@elearning/contracts';
import { and, eq } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { loadConfig } from '../src/config/env.ts';
import { createDatabase } from '../src/db/client.ts';
import {
  accounts,
  auditEvents,
  courses,
  enrolments,
  modules,
  topics,
  users,
} from '../src/db/schema/index.ts';
import { QUEUES } from '../src/jobs/queues.ts';
import type { EmailMessage } from '../src/lib/mailer.ts';
import { sendBatchAddedEmail } from '../src/modules/notifications/service.ts';
import { hashPassword } from '../src/modules/identity/password-hashing.ts';
import { testEnv, testStorageEnv } from './env.ts';

const ORIGIN = 'http://localhost:3100';
const PASSWORD = `Test-${randomBytes(12).toString('base64url')}`;
const silent = { error: () => undefined, info: () => undefined, warn: () => undefined };

const database = createDatabase({
  url: testEnv.TEST_DATABASE_URL,
  poolMax: 6,
  applicationName: 'enrolments-test',
  logger: silent,
});
const owner = new pg.Pool({ connectionString: testEnv.TEST_DATABASE_MIGRATOR_URL, max: 1 });

const sentJobs: { name: string; data: unknown }[] = [];
const app = await buildApp({
  config: loadConfig({
    DATABASE_URL: testEnv.TEST_DATABASE_URL,
    LOG_LEVEL: 'silent',
    NODE_ENV: 'test',
    PUBLIC_ORIGIN: ORIGIN,
    AUTH_SECRET: randomBytes(32).toString('base64url'),
    ADMIN_MFA_REQUIRED: 'false',
    ...testStorageEnv,
  }),
  database: { ...database, close: () => Promise.resolve() },
  jobs: {
    send: (name, data) => Promise.resolve(void sentJobs.push({ name, data })),
    stop: () => Promise.resolve(),
  },
});
await app.ready();

afterAll(async () => {
  await app.close();
  await database.close();
  await owner.end();
});

type Method = 'GET' | 'POST' | 'PUT';

function call(method: Method, url: string, payload?: object, cookie?: string) {
  return app.inject({
    method,
    url,
    ...(payload === undefined ? {} : { payload }),
    headers: { origin: ORIGIN, ...(cookie === undefined ? {} : { cookie }) },
  });
}

async function newUser(
  role: 'ADMIN' | 'LEARNER',
  status: 'INVITED' | 'ACTIVE' | 'DEACTIVATED' = 'ACTIVE',
  name = `Test ${role}`,
) {
  const [user] = await database.db
    .insert(users)
    .values({ name, email: `${randomUUID()}@example.test`, role, status, emailVerified: true })
    .returning();
  if (user === undefined) throw new Error('insert failed');
  return user;
}

async function signIn(user: { id: string; email: string }) {
  await database.db.insert(accounts).values({
    userId: user.id,
    accountId: user.id,
    providerId: 'credential',
    password: await hashPassword(PASSWORD),
  });
  const res = await call('POST', '/api/v1/auth/sign-in', { email: user.email, password: PASSWORD });
  const cookie = res.cookies.find((c) => c.name === 'el.session');
  if (cookie === undefined) throw new Error('no session cookie');
  return `${cookie.name}=${cookie.value}`;
}

let adminId = '';
let adminCookie = '';
const asAdmin = (method: Method, url: string, payload?: object) =>
  call(method, url, payload, adminCookie);

/** Course rows are inserted directly: the publish checks are covered by courses.test.ts. */
async function newCourse(status: 'DRAFT' | 'PUBLISHED' | 'DEACTIVATED' = 'PUBLISHED') {
  const code = `C-${randomUUID().slice(0, 8)}`;
  const [course] = await database.db
    .insert(courses)
    .values({ code, title: `Course ${code}`, status, createdBy: adminId })
    .returning();
  if (course === undefined) throw new Error('insert failed');
  return course;
}

const enrol = (courseId: string, learnerIds: string[], batchId?: string) =>
  asAdmin('POST', `/api/v1/admin/courses/${courseId}/enrolments`, {
    learnerIds,
    ...(batchId === undefined ? {} : { batchId }),
  });

async function newBatch(name = `Batch ${randomUUID().slice(0, 6)}`) {
  const res = await asAdmin('POST', '/api/v1/admin/batches', { name });
  expect(res.statusCode, res.body).toBe(201);
  return res.json<Batch>();
}

async function enrolmentOf(courseId: string, learnerId: string) {
  const res = await asAdmin(
    'GET',
    `/api/v1/admin/enrolments?courseId=${courseId}&learnerId=${learnerId}`,
  );
  const item = res.json<EnrolmentListResponse>().items[0];
  if (item === undefined) throw new Error('no enrolment');
  return item;
}

const auditActions = async () =>
  (await database.db.select({ action: auditEvents.action }).from(auditEvents)).map((r) => r.action);

beforeEach(async () => {
  sentJobs.length = 0;
  await owner.query(
    'truncate users, sessions, accounts, rate_limits, audit_events, batches cascade',
  );
  const admin = await newUser('ADMIN');
  adminId = admin.id;
  adminCookie = await signIn(admin);
});

describe('learner details (S3.1)', () => {
  it('shows a user and changes only their name (D-39)', async () => {
    const learner = await newUser('LEARNER', 'ACTIVE', 'Sam Lee');
    const shown = await asAdmin('GET', `/api/v1/admin/users/${learner.id}`);
    expect(shown.json<UserSummary>()).toMatchObject({ name: 'Sam Lee', email: learner.email });

    const renamed = await asAdmin('PUT', `/api/v1/admin/users/${learner.id}`, {
      name: '  Samira Lee ',
      email: 'ignored@example.test',
    });
    expect(renamed.statusCode, renamed.body).toBe(200);
    expect(renamed.json<UserSummary>()).toMatchObject({
      name: 'Samira Lee',
      email: learner.email,
    });
    expect(await auditActions()).toContain('user.renamed');

    const blank = await asAdmin('PUT', `/api/v1/admin/users/${learner.id}`, { name: ' ' });
    expect(blank.statusCode).toBe(400);
    const missing = await asAdmin('GET', `/api/v1/admin/users/${randomUUID()}`);
    expect(missing.statusCode).toBe(404);
  });
});

describe('batches (S3.2)', () => {
  it('creates, renames, archives and reactivates a batch with a case-insensitive unique name', async () => {
    const batch = await newBatch('March 2027 intake');
    expect(batch).toMatchObject({ status: 'ACTIVE', enrolmentCount: 0 });
    const duplicate = await asAdmin('POST', '/api/v1/admin/batches', {
      name: 'MARCH 2027 INTAKE',
    });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json<ProblemDetails>().errors?.[0]?.path).toBe('/name');

    const other = await newBatch('April 2027 intake');
    const clash = await asAdmin('PUT', `/api/v1/admin/batches/${other.id}`, {
      name: 'march 2027 intake',
    });
    expect(clash.statusCode).toBe(409);
    const renamed = await asAdmin('PUT', `/api/v1/admin/batches/${other.id}`, {
      name: 'April intake',
      description: 'Site B',
    });
    expect(renamed.json<Batch>()).toMatchObject({ name: 'April intake', description: 'Site B' });

    const archived = await asAdmin('POST', `/api/v1/admin/batches/${batch.id}/archive`);
    expect(archived.json<Batch>().status).toBe('ARCHIVED');
    const active = await asAdmin('GET', '/api/v1/admin/batches?status=ACTIVE');
    expect(active.json<BatchListResponse>().items.map((b) => b.name)).toEqual(['April intake']);
    const all = await asAdmin('GET', '/api/v1/admin/batches');
    expect(all.json<BatchListResponse>().items.map((b) => b.status)).toEqual([
      'ACTIVE',
      'ARCHIVED',
    ]);

    const back = await asAdmin('POST', `/api/v1/admin/batches/${batch.id}/reactivate`);
    expect(back.json<Batch>().status).toBe('ACTIVE');
    expect(await auditActions()).toEqual(
      expect.arrayContaining([
        'batch.created',
        'batch.updated',
        'batch.archived',
        'batch.reactivated',
      ]),
    );
  });
});

describe('assigning courses (S3.3)', () => {
  it('enrols learners, reports duplicates and restores withdrawn enrolments (D-38)', async () => {
    const course = await newCourse();
    const batch = await newBatch();
    const [a, b, invited] = await Promise.all([
      newUser('LEARNER'),
      newUser('LEARNER'),
      newUser('LEARNER', 'INVITED'),
    ]);

    const first = await enrol(course.id, [a.id, b.id, invited.id], batch.id);
    expect(first.statusCode, first.body).toBe(200);
    expect(first.json<EnrolResponse>()).toEqual({ enrolled: 3, restored: 0, alreadyEnrolled: 0 });

    const again = await enrol(course.id, [a.id]);
    expect(again.json<EnrolResponse>()).toEqual({ enrolled: 0, restored: 0, alreadyEnrolled: 1 });

    const enrolment = await enrolmentOf(course.id, a.id);
    expect(enrolment).toMatchObject({ status: 'ACTIVE', batch: { id: batch.id } });
    const withdrawn = await asAdmin('POST', `/api/v1/admin/enrolments/${enrolment.id}/withdraw`);
    expect(withdrawn.json<Enrolment>().status).toBe('WITHDRAWN');

    const restored = await enrol(course.id, [a.id, b.id]);
    expect(restored.json<EnrolResponse>()).toEqual({
      enrolled: 0,
      restored: 1,
      alreadyEnrolled: 1,
    });
    const back = await enrolmentOf(course.id, a.id);
    expect(back).toMatchObject({ id: enrolment.id, status: 'ACTIVE', batch: { id: batch.id } });

    const rows = await database.db
      .select()
      .from(enrolments)
      .where(eq(enrolments.courseId, course.id));
    expect(rows).toHaveLength(3);
    const counted = await asAdmin('GET', '/api/v1/admin/batches');
    expect(counted.json<BatchListResponse>().items[0]?.enrolmentCount).toBe(3);
    expect(await auditActions()).toEqual(
      expect.arrayContaining(['enrolment.created', 'enrolment.withdrawn', 'enrolment.restored']),
    );
  });

  it('refuses the whole request when any learner cannot be enrolled', async () => {
    const course = await newCourse();
    const ok = await newUser('LEARNER');
    const gone = await newUser('LEARNER', 'DEACTIVATED', 'Dana Gone');
    const admin = await newUser('ADMIN', 'ACTIVE', 'Ada Admin');
    const res = await enrol(course.id, [ok.id, gone.id, admin.id, randomUUID()]);
    expect(res.statusCode).toBe(422);
    expect(res.json<ProblemDetails>().errors).toEqual([
      { path: '/learnerIds/1', message: 'Dana Gone is deactivated.' },
      { path: '/learnerIds/2', message: 'Ada Admin is an Admin, not a learner.' },
      { path: '/learnerIds/3', message: 'This learner does not exist.' },
    ]);
    const rows = await database.db.select().from(enrolments);
    expect(rows).toHaveLength(0);

    const twice = await enrol(course.id, [ok.id, ok.id]);
    expect(twice.statusCode).toBe(400);
    const none = await enrol(course.id, []);
    expect(none.statusCode).toBe(400);
  });

  it('enrols only into published courses and active batches (D-26)', async () => {
    const learner = await newUser('LEARNER');
    for (const status of ['DRAFT', 'DEACTIVATED'] as const) {
      const res = await enrol((await newCourse(status)).id, [learner.id]);
      expect(res.statusCode).toBe(409);
      expect(res.json<ProblemDetails>().type).toBe('urn:elearning:problem:course-not-open');
    }
    expect((await enrol(randomUUID(), [learner.id])).statusCode).toBe(404);

    const course = await newCourse();
    const batch = await newBatch();
    await asAdmin('POST', `/api/v1/admin/batches/${batch.id}/archive`);
    const archived = await enrol(course.id, [learner.id], batch.id);
    expect(archived.statusCode).toBe(422);
    expect(archived.json<ProblemDetails>().errors?.[0]?.path).toBe('/batchId');
    expect((await enrol(course.id, [learner.id], randomUUID())).statusCode).toBe(422);
  });

  it('never creates duplicates when two Admins enrol the same learners at once', async () => {
    const course = await newCourse();
    const learners = await Promise.all([newUser('LEARNER'), newUser('LEARNER')]);
    const ids = learners.map((l) => l.id);
    const results = await Promise.all([
      enrol(course.id, ids),
      enrol(course.id, [...ids].reverse()),
    ]);
    for (const res of results) expect(res.statusCode, res.body).toBe(200);
    const counts = results.map((r) => r.json<EnrolResponse>());
    expect(counts.reduce((sum, c) => sum + c.enrolled, 0)).toBe(2);
    expect(counts.reduce((sum, c) => sum + c.alreadyEnrolled, 0)).toBe(2);
    const rows = await database.db
      .select()
      .from(enrolments)
      .where(eq(enrolments.courseId, course.id));
    expect(rows).toHaveLength(2);
  });
});

describe('enrolment overview and withdrawal (S3.4)', () => {
  it('lists, filters, searches, sorts and pages enrolments', async () => {
    const [c1, c2] = [await newCourse(), await newCourse()];
    const batch = await newBatch();
    const zoe = await newUser('LEARNER', 'ACTIVE', 'Zoe 100%');
    const amir = await newUser('LEARNER', 'ACTIVE', 'Amir Khan');
    await enrol(c1.id, [zoe.id, amir.id], batch.id);
    await enrol(c2.id, [amir.id]);

    const list = async (query: string) =>
      (await asAdmin('GET', `/api/v1/admin/enrolments?${query}`)).json<EnrolmentListResponse>();
    expect((await list('')).total).toBe(3);
    expect((await list(`courseId=${c2.id}`)).items.map((e) => e.learner.name)).toEqual([
      'Amir Khan',
    ]);
    expect((await list(`batchId=${batch.id}`)).total).toBe(2);
    expect((await list(`learnerId=${amir.id}`)).total).toBe(2);
    // LIKE wildcards are matched literally.
    expect((await list('search=100%25')).items.map((e) => e.learner.name)).toEqual(['Zoe 100%']);
    expect((await list('search=%25')).total).toBe(1);
    const sorted = await list('sort=learner&direction=asc');
    expect(sorted.items.map((e) => e.learner.name)).toEqual(['Amir Khan', 'Amir Khan', 'Zoe 100%']);
    const paged = await list('sort=learner&direction=asc&pageSize=2&page=2');
    expect(paged).toMatchObject({ total: 3, page: 2 });
    expect(paged.items).toHaveLength(1);

    const zoeEnrolment = await enrolmentOf(c1.id, zoe.id);
    await asAdmin('POST', `/api/v1/admin/enrolments/${zoeEnrolment.id}/withdraw`);
    expect((await list('status=WITHDRAWN')).items.map((e) => e.id)).toEqual([zoeEnrolment.id]);
  });

  it('changes an enrolment batch and refuses archived batches', async () => {
    const course = await newCourse();
    const learner = await newUser('LEARNER');
    await enrol(course.id, [learner.id]);
    const enrolment = await enrolmentOf(course.id, learner.id);
    expect(enrolment.batch).toBeNull();

    const batch = await newBatch();
    const moved = await asAdmin('PUT', `/api/v1/admin/enrolments/${enrolment.id}`, {
      batchId: batch.id,
    });
    expect(moved.json<Enrolment>().batch?.id).toBe(batch.id);

    const old = await newBatch();
    await asAdmin('POST', `/api/v1/admin/batches/${old.id}/archive`);
    const refused = await asAdmin('PUT', `/api/v1/admin/enrolments/${enrolment.id}`, {
      batchId: old.id,
    });
    expect(refused.statusCode).toBe(422);
    const cleared = await asAdmin('PUT', `/api/v1/admin/enrolments/${enrolment.id}`, {
      batchId: null,
    });
    expect(cleared.json<Enrolment>().batch).toBeNull();
    expect(await auditActions()).toContain('enrolment.batch_changed');
  });

  it('keeps completed enrolments and treats a repeated withdrawal as done', async () => {
    const course = await newCourse();
    const learner = await newUser('LEARNER');
    await enrol(course.id, [learner.id]);
    const enrolment = await enrolmentOf(course.id, learner.id);
    const url = `/api/v1/admin/enrolments/${enrolment.id}/withdraw`;
    expect((await asAdmin('POST', url)).statusCode).toBe(200);
    expect((await asAdmin('POST', url)).json<Enrolment>().status).toBe('WITHDRAWN');

    await database.db
      .update(enrolments)
      .set({ status: 'COMPLETED', completedAt: new Date() })
      .where(eq(enrolments.id, enrolment.id));
    const completed = await asAdmin('POST', url);
    expect(completed.statusCode).toBe(409);
    expect(completed.json<ProblemDetails>().type).toBe('urn:elearning:problem:enrolment-completed');
    expect(
      (await asAdmin('POST', `/api/v1/admin/enrolments/${randomUUID()}/withdraw`)).statusCode,
    ).toBe(404);
  });
});

describe('learner data isolation (S3.5)', () => {
  it('shows each learner only their own current enrolments', async () => {
    const [mine, theirs] = [await newCourse(), await newCourse()];
    const me = await newUser('LEARNER');
    const other = await newUser('LEARNER');
    await enrol(mine.id, [me.id]);
    await enrol(theirs.id, [other.id]);
    const cookie = await signIn(me);

    const listed = await call('GET', '/api/v1/learner/courses', undefined, cookie);
    const items = listed.json<LearnerCourseListResponse>().items;
    expect(items.map((c) => c.id)).toEqual([mine.id]);
    expect(Date.parse(items[0]?.enrolledAt ?? '')).not.toBeNaN();
    expect(
      (await call('GET', `/api/v1/learner/courses/${theirs.id}`, undefined, cookie)).statusCode,
    ).toBe(404);

    // Withdrawal removes the course from the learner's pages at once.
    const enrolment = await enrolmentOf(mine.id, me.id);
    await asAdmin('POST', `/api/v1/admin/enrolments/${enrolment.id}/withdraw`);
    const after = await call('GET', '/api/v1/learner/courses', undefined, cookie);
    expect(after.json<LearnerCourseListResponse>().items).toEqual([]);
    expect(
      (await call('GET', `/api/v1/learner/courses/${mine.id}`, undefined, cookie)).statusCode,
    ).toBe(404);

    // Learners cannot reach any enrolment or batch administration.
    for (const [method, url] of [
      ['GET', '/api/v1/admin/enrolments'],
      ['GET', '/api/v1/admin/batches'],
      ['POST', `/api/v1/admin/courses/${mine.id}/enrolments`],
      ['GET', `/api/v1/admin/users/${other.id}`],
    ] as const) {
      const res = await call(
        method,
        url,
        method === 'POST' ? { learnerIds: [me.id] } : undefined,
        cookie,
      );
      expect(res.statusCode, url).toBe(403);
    }
    const stillOne = await database.db
      .select()
      .from(enrolments)
      .where(and(eq(enrolments.learnerId, me.id), eq(enrolments.status, 'ACTIVE')));
    expect(stillOne).toHaveLength(0);
  });
});

describe('course catalogue and self-enrolment (S11.4)', () => {
  it("lists every published course with its live outline and the learner's own state", async () => {
    const open = await newCourse();
    await newCourse('DRAFT');
    await newCourse('DEACTIVATED');
    const [module] = await database.db
      .insert(modules)
      .values({ courseId: open.id, title: 'Basics', position: 1 })
      .returning();
    await database.db
      .insert(modules)
      .values({ courseId: open.id, title: 'Old', archivedAt: new Date() });
    await database.db.insert(topics).values([
      { moduleId: module?.id ?? '', title: 'First steps', position: 1 },
      { moduleId: module?.id ?? '', title: 'Gone', archivedAt: new Date() },
    ]);
    const learner = await newUser('LEARNER');
    const cookie = await signIn(learner);
    const catalogue = async () =>
      (await call('GET', '/api/v1/learner/catalogue', undefined, cookie)).json<CatalogueResponse>()
        .items;

    expect(await catalogue()).toEqual([
      expect.objectContaining({
        id: open.id,
        modules: [{ title: 'Basics', topics: ['First steps'] }],
        enrolment: 'NONE',
      }),
    ]);
    expect(
      (await call('GET', '/api/v1/learner/catalogue', undefined, adminCookie)).statusCode,
    ).toBe(403);

    const enrolUrl = `/api/v1/learner/catalogue/${open.id}/enrol`;
    expect((await call('POST', enrolUrl, {}, cookie)).statusCode).toBe(204);
    // Enrolling again changes nothing.
    expect((await call('POST', enrolUrl, {}, cookie)).statusCode).toBe(204);
    expect((await catalogue())[0]?.enrolment).toBe('ACTIVE');
    const mine = await enrolmentOf(open.id, learner.id);
    expect(mine.batch).toBeNull();
    const courses = await call('GET', '/api/v1/learner/courses', undefined, cookie);
    expect(courses.json<LearnerCourseListResponse>().items.map((c) => c.id)).toEqual([open.id]);
    expect((await auditActions()).filter((a) => a === 'enrolment.self_enrolled')).toHaveLength(1);
    // Self-enrolment sends no batch notice.
    expect(sentJobs.filter((j) => j.name === QUEUES.notifyBatchAdded)).toEqual([]);
  });

  it('refuses drafts and closed courses, and restores a withdrawn enrolment (D-26)', async () => {
    const [draft, closed, open] = [
      await newCourse('DRAFT'),
      await newCourse('DEACTIVATED'),
      await newCourse(),
    ];
    const learner = await newUser('LEARNER');
    const cookie = await signIn(learner);
    const selfEnrol = (id: string) =>
      call('POST', `/api/v1/learner/catalogue/${id}/enrol`, {}, cookie);
    expect((await selfEnrol(draft.id)).statusCode).toBe(404);
    expect((await selfEnrol(randomUUID())).statusCode).toBe(404);
    expect((await selfEnrol(closed.id)).json<ProblemDetails>().type).toBe(
      'urn:elearning:problem:course-not-open',
    );

    const batch = await newBatch();
    await enrol(open.id, [learner.id], batch.id);
    const enrolment = await enrolmentOf(open.id, learner.id);
    await asAdmin('POST', `/api/v1/admin/enrolments/${enrolment.id}/withdraw`);
    const catalogue = async () =>
      (await call('GET', '/api/v1/learner/catalogue', undefined, cookie)).json<CatalogueResponse>()
        .items;
    expect((await catalogue()).find((c) => c.id === open.id)?.enrolment).toBe('WITHDRAWN');

    // The same enrolment comes back, with its batch and history; no new row, no batch notice.
    sentJobs.length = 0;
    expect((await selfEnrol(open.id)).statusCode).toBe(204);
    const restored = await enrolmentOf(open.id, learner.id);
    expect(restored).toMatchObject({ id: enrolment.id, status: 'ACTIVE' });
    expect(restored.batch?.id).toBe(batch.id);
    expect((await catalogue()).find((c) => c.id === open.id)?.enrolment).toBe('ACTIVE');
    expect(await auditActions()).toContain('enrolment.self_restored');
    expect(sentJobs).toEqual([]);

    // A completed enrolment is never reopened.
    await database.db
      .update(enrolments)
      .set({ status: 'COMPLETED', completedAt: new Date() })
      .where(eq(enrolments.id, enrolment.id));
    expect((await selfEnrol(open.id)).statusCode).toBe(204);
    expect((await enrolmentOf(open.id, learner.id)).status).toBe('COMPLETED');
  });
});

describe('batch notifications (S11.5)', () => {
  it('notifies a learner in the app and by email when an Admin puts them in a batch', async () => {
    const [first, second] = [await newCourse(), await newCourse()];
    const learner = await newUser('LEARNER', 'ACTIVE', 'Ada Batch');
    const cookie = await signIn(learner);
    const batch = await newBatch('Spring intake');

    await enrol(first.id, [learner.id], batch.id);
    await enrol(second.id, [learner.id]);
    const unbatched = await enrolmentOf(second.id, learner.id);
    await asAdmin('PUT', `/api/v1/admin/enrolments/${unbatched.id}`, { batchId: batch.id });
    // Clearing a batch, or setting the same one again, is not news.
    await asAdmin('PUT', `/api/v1/admin/enrolments/${unbatched.id}`, { batchId: null });

    const list = async () =>
      (
        await call('GET', '/api/v1/learner/notifications', undefined, cookie)
      ).json<NotificationListResponse>();
    const before = await list();
    expect(before.unread).toBe(2);
    expect(before.items.map((n) => [n.batchName, n.courseId, n.read])).toEqual(
      expect.arrayContaining([
        ['Spring intake', first.id, false],
        ['Spring intake', second.id, false],
      ]),
    );

    const queued = sentJobs.filter((j) => j.name === QUEUES.notifyBatchAdded);
    expect(queued).toHaveLength(2);
    const outbox: EmailMessage[] = [];
    const deps = {
      database,
      mailer: {
        send: (m: EmailMessage) => Promise.resolve(void outbox.push(m)),
        close: () => undefined,
      },
      publicOrigin: ORIGIN,
      logger: silent,
    };
    await sendBatchAddedEmail(deps, queued[0]?.data as { notificationId: string });
    expect(outbox[0]?.to).toBe(learner.email);
    expect(outbox[0]?.text).toContain('Spring intake');
    expect(outbox[0]?.text).toContain(`${ORIGIN}/learner/courses/`);

    expect((await call('POST', '/api/v1/learner/notifications/read', {}, cookie)).statusCode).toBe(
      204,
    );
    const after = await list();
    expect(after.unread).toBe(0);
    expect(after.items.every((n) => n.read)).toBe(true);

    // A learner deactivated before the email goes out gets no email.
    await database.db.update(users).set({ status: 'DEACTIVATED' }).where(eq(users.id, learner.id));
    await sendBatchAddedEmail(deps, queued[1]?.data as { notificationId: string });
    expect(outbox).toHaveLength(1);
  });

  it('shows each learner only their own notices', async () => {
    const course = await newCourse();
    const [ana, ben] = [await newUser('LEARNER'), await newUser('LEARNER')];
    await enrol(course.id, [ana.id], (await newBatch()).id);
    const benCookie = await signIn(ben);
    const res = await call('GET', '/api/v1/learner/notifications', undefined, benCookie);
    expect(res.json<NotificationListResponse>()).toEqual({ items: [], unread: 0 });
  });
});
