import { randomBytes, randomUUID } from 'node:crypto';
import type {
  AdminCourse,
  LearnerCourse,
  LearnerCourseListResponse,
  ProblemDetails,
  UploadStartResponse,
} from '@elearning/contracts';
import { eq } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { loadConfig } from '../src/config/env.ts';
import { createDatabase } from '../src/db/client.ts';
import { accounts, auditEvents, enrolments, fileObjects, users } from '../src/db/schema/index.ts';
import type { JobQueue } from '../src/jobs/queue.ts';
import { QUEUES, type VerifyUploadJob } from '../src/jobs/queues.ts';
import { type Scanner, skipScan } from '../src/lib/malware-scan.ts';
import { createStorage } from '../src/lib/storage.ts';
import {
  MALWARE_MESSAGE,
  purgeAbandonedUploads,
  verifyUpload,
} from '../src/modules/courses/uploads.ts';
import { hashPassword } from '../src/modules/identity/password-hashing.ts';
import { testEnv, testStorageEnv } from './env.ts';
import { docm, docx, exe, pdf } from './files.ts';

const ORIGIN = 'http://localhost:3100';
const PASSWORD = `Test-${randomBytes(12).toString('base64url')}`;
const silent = { error: () => undefined, info: () => undefined, warn: () => undefined };

const database = createDatabase({
  url: testEnv.TEST_DATABASE_URL,
  poolMax: 4,
  applicationName: 'courses-test',
  logger: silent,
});
const owner = new pg.Pool({ connectionString: testEnv.TEST_DATABASE_MIGRATOR_URL, max: 1 });
const storage = createStorage({ ...testStorageEnv, STORAGE_REGION: 'us-east-1' });

const queued: VerifyUploadJob[] = [];
const jobs: JobQueue = {
  send: (name, data) => {
    if (name === QUEUES.verifyUpload) queued.push(data as VerifyUploadJob);
    return Promise.resolve();
  },
  stop: () => Promise.resolve(),
};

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
  jobs,
});
await app.ready();

afterAll(async () => {
  await app.close();
  await database.close();
  await owner.end();
});

beforeEach(async () => {
  queued.length = 0;
  await owner.query('truncate users, sessions, accounts, rate_limits, audit_events cascade');
});

// --- helpers -------------------------------------------------------------------

async function signedInUser(role: 'ADMIN' | 'LEARNER') {
  const email = `${role.toLowerCase()}-${randomUUID()}@example.test`;
  const [user] = await database.db
    .insert(users)
    .values({ name: `Test ${role}`, email, role, status: 'ACTIVE', emailVerified: true })
    .returning();
  if (user === undefined) throw new Error('insert failed');
  await database.db.insert(accounts).values({
    userId: user.id,
    accountId: user.id,
    providerId: 'credential',
    password: await hashPassword(PASSWORD),
  });
  const res = await call('POST', '/api/v1/auth/sign-in', { email, password: PASSWORD });
  const cookie = res.cookies.find((c) => c.name === 'el.session');
  if (cookie === undefined) throw new Error('no session cookie');
  return { user, cookie: `${cookie.name}=${cookie.value}` };
}

function call(
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  payload?: object,
  cookie?: string,
) {
  return app.inject({
    method,
    url,
    ...(payload === undefined ? {} : { payload }),
    headers: { origin: ORIGIN, ...(cookie === undefined ? {} : { cookie }) },
  });
}

let adminCookie = '';
let adminId = '';
const asAdmin = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) =>
  call(method, url, payload, adminCookie);

async function newAdmin() {
  const admin = await signedInUser('ADMIN');
  adminCookie = admin.cookie;
  adminId = admin.user.id;
}

async function newCourse(code = `C-${randomUUID().slice(0, 8)}`) {
  const res = await asAdmin('POST', '/api/v1/admin/courses', { code, title: `Course ${code}` });
  expect(res.statusCode).toBe(201);
  return res.json<AdminCourse>();
}

async function addModuleWithTopic(courseId: string, title = 'Module') {
  let course = (
    await asAdmin('POST', `/api/v1/admin/courses/${courseId}/modules`, { title })
  ).json<AdminCourse>();
  const module = course.modules.at(-1);
  if (module === undefined) throw new Error('no module');
  course = (
    await asAdmin('POST', `/api/v1/admin/modules/${module.id}/topics`, { title: `${title} topic` })
  ).json<AdminCourse>();
  const topic = course.modules.at(-1)?.topics.at(-1);
  if (topic === undefined) throw new Error('no topic');
  return { module, topic };
}

/** Uploads through the real presigned flow, then runs the worker's verification. */
const verify = (job: VerifyUploadJob, scan: Scanner = skipScan) =>
  verifyUpload({ database, storage, logger: silent, scan }, job);

async function upload(
  topicId: string,
  filename: string,
  body: Buffer,
  opts: { declaredSize?: number; verify?: boolean } = {},
) {
  const start = await asAdmin('POST', `/api/v1/admin/topics/${topicId}/uploads`, {
    filename,
    sizeBytes: opts.declaredSize ?? body.length,
  });
  expect(start.statusCode, start.body).toBe(201);
  const { fileId } = start.json<UploadStartResponse>();
  const links = await asAdmin('POST', `/api/v1/admin/uploads/${fileId}/parts`, {
    partNumbers: [1],
  });
  const url = links.json<{ parts: { url: string }[] }>().parts[0]?.url ?? '';
  const put = await fetch(url, { method: 'PUT', body });
  expect(put.status).toBe(200);
  const etag = put.headers.get('etag') ?? '';
  const done = await asAdmin('POST', `/api/v1/admin/uploads/${fileId}/complete`, {
    topicId,
    title: filename,
    isRequired: true,
    parts: [{ partNumber: 1, etag }],
  });
  expect(done.statusCode, done.body).toBe(200);
  const own = queued.filter((job) => job.fileId === fileId);
  queued.splice(0, queued.length, ...queued.filter((job) => job.fileId !== fileId));
  if (opts.verify !== false) {
    for (const job of own) await verify(job);
  }
  const course = done.json<AdminCourse>();
  const resource = course.modules
    .flatMap((m) => m.topics)
    .find((t) => t.id === topicId)
    ?.resources.at(-1);
  if (resource === undefined) throw new Error('no resource');
  return { fileId, resourceId: resource.id };
}

async function fileRow(fileId: string) {
  const [row] = await database.db.select().from(fileObjects).where(eq(fileObjects.id, fileId));
  return row;
}

async function enrol(
  courseId: string,
  learnerId: string,
  status: 'ACTIVE' | 'WITHDRAWN' = 'ACTIVE',
) {
  await database.db.insert(enrolments).values({ courseId, learnerId, status, enrolledBy: adminId });
}

/** A published course with one verified PDF. */
async function publishedCourse() {
  const course = await newCourse();
  const { topic } = await addModuleWithTopic(course.id);
  const { resourceId } = await upload(topic.id, 'Week 1.pdf', pdf);
  const res = await asAdmin('POST', `/api/v1/admin/courses/${course.id}/publish`);
  expect(res.statusCode, res.body).toBe(200);
  return { course: res.json<AdminCourse>(), topic, resourceId };
}

const auditActions = async () =>
  (await database.db.select({ action: auditEvents.action }).from(auditEvents)).map((r) => r.action);

// --- tests ---------------------------------------------------------------------

describe('courses and lifecycle (S2.1)', () => {
  beforeEach(newAdmin);

  it('creates a draft course and refuses a duplicate code regardless of case', async () => {
    const course = await newCourse('SAFE-101');
    expect(course).toMatchObject({
      code: 'SAFE-101',
      status: 'DRAFT',
      publishedAt: null,
      modules: [],
    });
    const dup = await asAdmin('POST', '/api/v1/admin/courses', {
      code: 'safe-101',
      title: 'Other',
    });
    expect(dup.statusCode).toBe(409);
    expect(dup.json<ProblemDetails>().errors).toEqual([
      { path: '/code', message: 'A course with this code already exists.' },
    ]);
    const other = await newCourse('OTHER-1');
    const rename = await asAdmin('PUT', `/api/v1/admin/courses/${other.id}`, {
      code: 'Safe-101',
      title: 'x',
    });
    expect(rename.statusCode).toBe(409);
  });

  it('lists courses with search, status filter and module counts', async () => {
    const a = await newCourse('ALPHA-1');
    await newCourse('BETA-1');
    await addModuleWithTopic(a.id);
    const res = await asAdmin('GET', '/api/v1/admin/courses?search=alpha&status=DRAFT');
    expect(res.json()).toMatchObject({ total: 1, items: [{ code: 'ALPHA-1', moduleCount: 1 }] });
    const wildcard = await asAdmin('GET', '/api/v1/admin/courses?search=%25');
    expect(wildcard.json()).toMatchObject({ total: 0 });
  });

  it('blocks publishing an incomplete course and lists every problem', async () => {
    const course = await newCourse();
    let res = await asAdmin('POST', `/api/v1/admin/courses/${course.id}/publish`);
    expect(res.statusCode).toBe(422);
    expect(res.json<ProblemDetails>().errors).toEqual([
      { path: '/modules', message: 'Add at least one module.' },
    ]);

    const { topic } = await addModuleWithTopic(course.id, 'Basics');
    await asAdmin('POST', `/api/v1/admin/courses/${course.id}/modules`, { title: 'Empty' });
    const pending = await upload(topic.id, 'notes.pdf', pdf, { verify: false });
    res = await asAdmin('POST', `/api/v1/admin/courses/${course.id}/publish`);
    expect(res.statusCode).toBe(422);
    const messages = res.json<ProblemDetails>().errors?.map((e) => e.message);
    expect(messages).toEqual([
      '“notes.pdf” is still being checked. Try again in a moment.',
      'Module “Empty” has no topics.',
    ]);
    expect((await fileRow(pending.fileId))?.status).toBe('QUARANTINED');
  });

  it('publishes, deactivates and reactivates, refusing invalid transitions', async () => {
    const { course } = await publishedCourse();
    expect(course.status).toBe('PUBLISHED');
    expect(course.publishedAt).not.toBeNull();
    const draft = await newCourse();
    for (const action of ['deactivate', 'reactivate']) {
      const res = await asAdmin('POST', `/api/v1/admin/courses/${draft.id}/${action}`);
      expect(res.statusCode, action).toBe(409);
    }
    const off = await asAdmin('POST', `/api/v1/admin/courses/${course.id}/deactivate`);
    expect(off.json<AdminCourse>().status).toBe('DEACTIVATED');
    expect((await asAdmin('POST', `/api/v1/admin/courses/${course.id}/publish`)).statusCode).toBe(
      409,
    );
    const on = await asAdmin('POST', `/api/v1/admin/courses/${course.id}/reactivate`);
    expect(on.json<AdminCourse>()).toMatchObject({
      status: 'PUBLISHED',
      publishedAt: course.publishedAt,
    });
    expect(await auditActions()).toEqual(
      expect.arrayContaining([
        'course.created',
        'course.published',
        'course.deactivated',
        'course.reactivated',
      ]),
    );
  });

  it('keeps a published course editable (D-26)', async () => {
    const { course, topic } = await publishedCourse();
    const res = await asAdmin('PUT', `/api/v1/admin/topics/${topic.id}`, { title: 'Renamed' });
    expect(res.statusCode).toBe(200);
    expect(res.json<AdminCourse>().modules[0]?.topics[0]?.title).toBe('Renamed');
    expect(course.status).toBe('PUBLISHED');
  });
});

describe('curriculum ordering and removal (S2.2)', () => {
  beforeEach(newAdmin);

  it('moves items within their parent and keeps positions gap-free after removal', async () => {
    const course = await newCourse();
    for (const title of ['One', 'Two', 'Three']) {
      await asAdmin('POST', `/api/v1/admin/courses/${course.id}/modules`, { title });
    }
    const titles = (c: AdminCourse) => c.modules.map((m) => m.title);
    let current = (await asAdmin('GET', `/api/v1/admin/courses/${course.id}`)).json<AdminCourse>();
    const [one, two, three] = current.modules;
    if (!one || !two || !three) throw new Error('modules missing');

    current = (
      await asAdmin('POST', `/api/v1/admin/modules/${three.id}/move`, { direction: 'up' })
    ).json<AdminCourse>();
    expect(titles(current)).toEqual(['One', 'Three', 'Two']);
    current = (
      await asAdmin('POST', `/api/v1/admin/modules/${one.id}/move`, { direction: 'up' })
    ).json<AdminCourse>();
    expect(titles(current)).toEqual(['One', 'Three', 'Two']);

    current = (
      await asAdmin('POST', `/api/v1/admin/modules/${three.id}/archive`)
    ).json<AdminCourse>();
    expect(titles(current)).toEqual(['One', 'Two']);
    const positions = await owner.query<{ title: string; position: number | null }>(
      'select title, position from modules where course_id = $1 order by title',
      [course.id],
    );
    expect(positions.rows).toEqual([
      { title: 'One', position: 1 },
      { title: 'Three', position: null },
      { title: 'Two', position: 2 },
    ]);
    expect(
      (await asAdmin('POST', `/api/v1/admin/modules/${three.id}/move`, { direction: 'up' }))
        .statusCode,
    ).toBe(404);
    expect(
      (await asAdmin('POST', `/api/v1/admin/modules/${three.id}/topics`, { title: 'x' }))
        .statusCode,
    ).toBe(404);
    expect(await auditActions()).toEqual(
      expect.arrayContaining(['module.moved', 'module.archived']),
    );
  });

  it('serialises concurrent moves so positions stay unique', async () => {
    const course = await newCourse();
    for (const title of ['A', 'B', 'C', 'D']) {
      await asAdmin('POST', `/api/v1/admin/courses/${course.id}/modules`, { title });
    }
    const ids = (await asAdmin('GET', `/api/v1/admin/courses/${course.id}`))
      .json<AdminCourse>()
      .modules.map((m) => m.id);
    const results = await Promise.all(
      ids.map((id, i) =>
        asAdmin('POST', `/api/v1/admin/modules/${id}/move`, { direction: i % 2 ? 'up' : 'down' }),
      ),
    );
    expect(results.map((r) => r.statusCode)).toEqual([200, 200, 200, 200]);
    const { rows } = await owner.query<{ position: number }>(
      'select position from modules where course_id = $1 order by position',
      [course.id],
    );
    expect(rows.map((r) => r.position)).toEqual([1, 2, 3, 4]);
  });
});

describe('uploads (S2.3)', () => {
  beforeEach(newAdmin);

  it('refuses disallowed types and oversized files before any upload starts', async () => {
    const course = await newCourse();
    const { topic } = await addModuleWithTopic(course.id);
    const exeRes = await asAdmin('POST', `/api/v1/admin/topics/${topic.id}/uploads`, {
      filename: 'setup.exe',
      sizeBytes: 10,
    });
    expect(exeRes.statusCode).toBe(422);
    expect(exeRes.json<ProblemDetails>().errors?.[0]?.path).toBe('/file');
    const big = await asAdmin('POST', `/api/v1/admin/topics/${topic.id}/uploads`, {
      filename: 'big.pdf',
      sizeBytes: 100 * 1_048_576 + 1,
    });
    expect(big.statusCode).toBe(422);
    expect(big.json<ProblemDetails>().detail).toBe(
      'This file is larger than the 100 MB limit for .pdf files.',
    );
    const video = await asAdmin('POST', `/api/v1/admin/topics/${topic.id}/uploads`, {
      filename: 'lecture.MP4',
      sizeBytes: 2048 * 1_048_576,
    });
    expect(video.statusCode).toBe(201);
    expect(video.json<UploadStartResponse>()).toMatchObject({
      partSize: 16 * 1_048_576,
      partCount: 128,
    });
    expect(await database.db.select().from(fileObjects)).toHaveLength(1);
  });

  it('verifies a valid file and moves it out of quarantine', async () => {
    const course = await newCourse();
    const { topic } = await addModuleWithTopic(course.id);
    const { fileId } = await upload(topic.id, 'Handbook.docx', docx);
    const row = await fileRow(fileId);
    expect(row).toMatchObject({ status: 'AVAILABLE', rejectionReason: null, uploadId: null });
    expect(await storage.size('quarantine', row?.storageKey ?? '')).toBeNull();
    expect(await storage.size('content', row?.storageKey ?? '')).toBe(docx.length);
    expect(row?.storageKey).not.toContain('Handbook');
  });

  it.each([
    [
      'an executable renamed .pdf',
      'report.pdf',
      exe,
      undefined,
      'The file content is not a valid .pdf file.',
    ],
    [
      'a macro-enabled document renamed .docx',
      'notes.docx',
      docm,
      undefined,
      'Files containing macros are not allowed.',
    ],
    [
      'a file smaller than declared',
      'short.pdf',
      pdf,
      pdf.length + 10,
      'The uploaded file is not the size that was declared. Upload it again.',
    ],
  ])('rejects %s and deletes it', async (_label, filename, body, declaredSize, reason) => {
    const course = await newCourse();
    const { topic } = await addModuleWithTopic(course.id);
    const { fileId, resourceId } = await upload(
      topic.id,
      filename,
      body,
      declaredSize === undefined ? {} : { declaredSize },
    );
    const row = await fileRow(fileId);
    expect(row).toMatchObject({ status: 'REJECTED', rejectionReason: reason });
    expect(await storage.size('quarantine', row?.storageKey ?? '')).toBeNull();
    expect(await storage.size('content', row?.storageKey ?? '')).toBeNull();
    expect((await asAdmin('GET', `/api/v1/admin/resources/${resourceId}/file`)).statusCode).toBe(
      404,
    );
  });

  it('scans the stored file and rejects it when malware is found (D-37)', async () => {
    const course = await newCourse();
    const { topic } = await addModuleWithTopic(course.id);
    const { fileId } = await upload(topic.id, 'invoice.pdf', pdf, { verify: false });
    let scanned: Buffer = Buffer.alloc(0);
    const infected: Scanner = async (read, size) => {
      scanned = await read(0, size - 1);
      return { clean: false, signature: 'Eicar-Test-Signature' };
    };
    await verify({ fileId }, infected);
    expect(scanned.equals(pdf)).toBe(true);
    const row = await fileRow(fileId);
    expect(row).toMatchObject({ status: 'REJECTED', rejectionReason: MALWARE_MESSAGE });
    expect(await storage.size('quarantine', row?.storageKey ?? '')).toBeNull();
    expect(await storage.size('content', row?.storageKey ?? '')).toBeNull();
  });

  it('keeps a file quarantined while the scanner is unreachable, then retries', async () => {
    const course = await newCourse();
    const { topic } = await addModuleWithTopic(course.id);
    const { fileId } = await upload(topic.id, 'notes.pdf', pdf, { verify: false });
    const down: Scanner = () => Promise.reject(new Error('malware scanner unavailable'));
    await expect(verify({ fileId }, down)).rejects.toThrow(/unavailable/);
    const row = await fileRow(fileId);
    expect(row?.status).toBe('QUARANTINED');
    expect(await storage.size('quarantine', row?.storageKey ?? '')).toBe(pdf.length);
    await verify({ fileId });
    expect((await fileRow(fileId))?.status).toBe('AVAILABLE');
  });

  it('cancels an unfinished upload and purges abandoned ones', async () => {
    const course = await newCourse();
    const { topic } = await addModuleWithTopic(course.id);
    const start = async () =>
      (
        await asAdmin('POST', `/api/v1/admin/topics/${topic.id}/uploads`, {
          filename: 'a.pdf',
          sizeBytes: 10,
        })
      ).json<UploadStartResponse>().fileId;
    const cancelled = await start();
    expect((await asAdmin('DELETE', `/api/v1/admin/uploads/${cancelled}`)).statusCode).toBe(204);
    expect(await fileRow(cancelled)).toBeUndefined();

    const fresh = await start();
    const stale = await start();
    await owner.query(
      `update file_objects set created_at = now() - interval '25 hours' where id = $1`,
      [stale],
    );
    await purgeAbandonedUploads({ database, storage, logger: silent });
    expect(await fileRow(stale)).toBeUndefined();
    expect(await fileRow(fresh)).toBeDefined();
  });
});

describe('learner access and delivery (S2.4, S2.5)', () => {
  beforeEach(newAdmin);

  it('shows an assigned published course and serves its file through a short-lived link', async () => {
    const { course, resourceId } = await publishedCourse();
    const learner = await signedInUser('LEARNER');
    await enrol(course.id, learner.user.id);

    const list = await call('GET', '/api/v1/learner/courses', undefined, learner.cookie);
    expect(list.json<LearnerCourseListResponse>().items.map((c) => c.id)).toEqual([course.id]);
    const detail = (
      await call('GET', `/api/v1/learner/courses/${course.id}`, undefined, learner.cookie)
    ).json<LearnerCourse>();
    expect(detail.modules[0]?.topics[0]?.resources).toEqual([
      expect.objectContaining({
        id: resourceId,
        kind: 'PDF',
        fileName: 'Week 1.pdf',
        sizeBytes: pdf.length,
      }),
    ]);

    const res = await call(
      'GET',
      `/api/v1/learner/resources/${resourceId}/file`,
      undefined,
      learner.cookie,
    );
    expect(res.statusCode).toBe(302);
    expect(res.headers['cache-control']).toBe('no-store');
    const link = new URL(String(res.headers.location));
    expect(link.origin).toBe(new URL(testStorageEnv.STORAGE_ENDPOINT).origin);
    expect(Number(link.searchParams.get('X-Amz-Expires'))).toBeLessThanOrEqual(300);
    expect(link.searchParams.get('response-content-disposition')).toMatch(
      /^inline; filename="Week 1.pdf"/,
    );
    const file = await fetch(link);
    expect(file.status).toBe(200);
    expect(Buffer.from(await file.arrayBuffer())).toEqual(pdf);

    // The bucket is private: the same object without a signature is refused.
    expect((await fetch(`${link.origin}${link.pathname}`)).status).toBe(403);
  });

  it('downloads Office files as attachments', async () => {
    const { course, topic } = await publishedCourse();
    const { resourceId } = await upload(topic.id, 'Sheet.docx', docx);
    const learner = await signedInUser('LEARNER');
    await enrol(course.id, learner.user.id);
    const res = await call(
      'GET',
      `/api/v1/learner/resources/${resourceId}/file`,
      undefined,
      learner.cookie,
    );
    const link = new URL(String(res.headers.location));
    expect(link.searchParams.get('response-content-disposition')).toMatch(/^attachment; /);
  });

  it('answers 404 for anything the learner may not see', async () => {
    const { course, topic, resourceId } = await publishedCourse();
    const learner = await signedInUser('LEARNER');
    const get = (url: string) => call('GET', url, undefined, learner.cookie);

    // Not assigned.
    expect((await get(`/api/v1/learner/courses/${course.id}`)).statusCode).toBe(404);
    expect((await get(`/api/v1/learner/resources/${resourceId}/file`)).statusCode).toBe(404);
    expect((await get('/api/v1/learner/courses')).json<LearnerCourseListResponse>().items).toEqual(
      [],
    );

    // Withdrawn enrolment.
    await enrol(course.id, learner.user.id, 'WITHDRAWN');
    expect((await get(`/api/v1/learner/courses/${course.id}`)).statusCode).toBe(404);
    await database.db
      .update(enrolments)
      .set({ status: 'ACTIVE' })
      .where(eq(enrolments.learnerId, learner.user.id));

    // Unverified and rejected files are neither listed nor served.
    const pending = await upload(topic.id, 'later.pdf', pdf, { verify: false });
    const rejected = await upload(topic.id, 'bad.pdf', exe);
    const visible = (await get(`/api/v1/learner/courses/${course.id}`)).json<LearnerCourse>();
    expect(visible.modules[0]?.topics[0]?.resources.map((r) => r.id)).toEqual([resourceId]);
    expect((await get(`/api/v1/learner/resources/${pending.resourceId}/file`)).statusCode).toBe(
      404,
    );
    expect((await get(`/api/v1/learner/resources/${rejected.resourceId}/file`)).statusCode).toBe(
      404,
    );

    // Removed resources disappear.
    await asAdmin('POST', `/api/v1/admin/resources/${resourceId}/archive`);
    expect((await get(`/api/v1/learner/resources/${resourceId}/file`)).statusCode).toBe(404);

    // Draft courses are never visible, even when assigned.
    const draft = await newCourse();
    await enrol(draft.id, learner.user.id);
    expect((await get(`/api/v1/learner/courses/${draft.id}`)).statusCode).toBe(404);
  });

  it('keeps a deactivated course readable for learners already assigned (D-26)', async () => {
    const { course, resourceId } = await publishedCourse();
    const learner = await signedInUser('LEARNER');
    await enrol(course.id, learner.user.id);
    await asAdmin('POST', `/api/v1/admin/courses/${course.id}/deactivate`);
    const list = await call('GET', '/api/v1/learner/courses', undefined, learner.cookie);
    expect(list.json<LearnerCourseListResponse>().items).toEqual([
      expect.objectContaining({ status: 'DEACTIVATED' }),
    ]);
    expect(
      (await call('GET', `/api/v1/learner/resources/${resourceId}/file`, undefined, learner.cookie))
        .statusCode,
    ).toBe(302);
  });

  it('refuses learner routes to anonymous callers and Admins', async () => {
    const { course, resourceId } = await publishedCourse();
    for (const url of [
      '/api/v1/learner/courses',
      `/api/v1/learner/courses/${course.id}`,
      `/api/v1/learner/resources/${resourceId}/file`,
    ]) {
      expect((await call('GET', url)).statusCode, url).toBe(401);
      expect((await asAdmin('GET', url)).statusCode, url).toBe(403);
    }
  });

  it('rejects cross-site upload requests', async () => {
    const course = await newCourse();
    const { topic } = await addModuleWithTopic(course.id);
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/topics/${topic.id}/uploads`,
      headers: { origin: 'https://evil.example', cookie: adminCookie },
      payload: { filename: 'a.pdf', sizeBytes: 10 },
    });
    expect(res.statusCode).toBe(403);
    expect(await database.db.select().from(fileObjects)).toHaveLength(0);
  });
});
