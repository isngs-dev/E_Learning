import { randomBytes, randomUUID } from 'node:crypto';
import type {
  AdminAssessment,
  AssessmentItemInput,
  Benchmark,
  BenchmarkListResponse,
  CourseAssessments,
  Objective,
  ObjectiveListResponse,
  ProblemDetails,
} from '@elearning/contracts';
import { eq } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { loadConfig } from '../src/config/env.ts';
import { createDatabase } from '../src/db/client.ts';
import { accounts, auditEvents, courses, modules, users } from '../src/db/schema/index.ts';
import { hashPassword } from '../src/modules/identity/password-hashing.ts';
import { testEnv, testStorageEnv } from './env.ts';

const ORIGIN = 'http://localhost:3100';
const PASSWORD = `Test-${randomBytes(12).toString('base64url')}`;
const silent = { error: () => undefined, info: () => undefined, warn: () => undefined };

const database = createDatabase({
  url: testEnv.TEST_DATABASE_URL,
  poolMax: 6,
  applicationName: 'assessments-test',
  logger: silent,
});
const owner = new pg.Pool({ connectionString: testEnv.TEST_DATABASE_MIGRATOR_URL, max: 1 });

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
  jobs: { send: () => Promise.resolve(), stop: () => Promise.resolve() },
});
await app.ready();

afterAll(async () => {
  await app.close();
  await database.close();
  await owner.end();
});

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';

function call(method: Method, url: string, payload?: object, cookie?: string) {
  return app.inject({
    method,
    url,
    ...(payload === undefined ? {} : { payload }),
    headers: { origin: ORIGIN, ...(cookie === undefined ? {} : { cookie }) },
  });
}

async function newUser(role: 'ADMIN' | 'LEARNER') {
  const [user] = await database.db
    .insert(users)
    .values({
      name: `Test ${role}`,
      email: `${randomUUID()}@example.test`,
      role,
      status: 'ACTIVE',
      emailVerified: true,
    })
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

async function newCourse() {
  const code = `C-${randomUUID().slice(0, 8)}`;
  const [course] = await database.db
    .insert(courses)
    .values({ code, title: `Course ${code}`, createdBy: adminId })
    .returning();
  if (course === undefined) throw new Error('insert failed');
  const [mod] = await database.db
    .insert(modules)
    .values({ courseId: course.id, title: 'Module one', position: 1 })
    .returning();
  if (mod === undefined) throw new Error('insert failed');
  return { course, module: mod };
}

async function newObjective(courseId: string, statement = `Objective ${randomUUID().slice(0, 4)}`) {
  const res = await asAdmin('POST', `/api/v1/admin/courses/${courseId}/objectives`, { statement });
  expect(res.statusCode, res.body).toBe(201);
  return res.json<Objective>();
}

async function newAssessment(
  courseId: string,
  stage: 'COURSE_PRE' | 'COURSE_POST' | 'MODULE_PRE' | 'MODULE_POST',
  moduleId: string | null = null,
) {
  const res = await asAdmin('POST', `/api/v1/admin/courses/${courseId}/assessments`, {
    stage,
    moduleId,
    title: `${stage} assessment`,
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json<AdminAssessment>();
}

const option = (text: string, isCorrect = false) => ({ id: randomUUID(), text, isCorrect });

const singleChoice = (objectiveIds: string[], marks = 2): AssessmentItemInput => ({
  question: {
    type: 'SINGLE_CHOICE',
    stem: 'Which extinguisher is used on electrical fires?',
    options: [option('CO2', true), option('Water'), option('Foam')],
  },
  marks,
  objectiveIds,
});

const ALL_FORMATS = (objectiveIds: string[]): AssessmentItemInput[] => [
  singleChoice(objectiveIds),
  {
    question: {
      type: 'MULTIPLE_SELECT',
      stem: 'Which items belong in a first-aid kit?',
      options: [option('Bandages', true), option('Gloves', true), option('Matches')],
    },
    marks: 3,
    objectiveIds,
  },
  {
    question: { type: 'TRUE_FALSE', stem: 'Fire doors may be wedged open.', answer: false },
    marks: 1,
    objectiveIds,
  },
  {
    question: {
      type: 'DESCRIPTIVE',
      stem: 'Describe the evacuation route.',
      rubric: 'Names both exits.',
    },
    marks: 4,
    objectiveIds,
  },
];

const addItem = (assessmentId: string, item: AssessmentItemInput) =>
  asAdmin('POST', `/api/v1/admin/assessments/${assessmentId}/items`, item);

async function addOk(assessmentId: string, item: AssessmentItemInput) {
  const res = await addItem(assessmentId, item);
  expect(res.statusCode, res.body).toBe(200);
  return res.json<AdminAssessment>();
}

const setPassMark = (
  id: string,
  passMarkPercent: number | null,
  pairingMode = null as string | null,
  timeLimitMinutes = 30 as number | null,
) =>
  asAdmin('PUT', `/api/v1/admin/assessments/${id}/draft`, {
    passMarkPercent,
    pairingMode,
    timeLimitMinutes,
  });

const publish = (id: string) => asAdmin('POST', `/api/v1/admin/assessments/${id}/publish`);

async function publishedWith(courseId: string, stage: 'COURSE_PRE', items: AssessmentItemInput[]) {
  const a = await newAssessment(courseId, stage);
  for (const item of items) await addOk(a.id, item);
  await setPassMark(a.id, 70);
  const res = await publish(a.id);
  expect(res.statusCode, res.body).toBe(200);
  return res.json<AdminAssessment>();
}

const auditActions = async () =>
  (await database.db.select({ action: auditEvents.action }).from(auditEvents)).map((r) => r.action);

const problemPaths = (body: string) =>
  (JSON.parse(body) as ProblemDetails).errors?.map((e) => e.path) ?? [];

beforeEach(async () => {
  await owner.query('truncate users, sessions, accounts, rate_limits, audit_events cascade');
  const admin = await newUser('ADMIN');
  adminId = admin.id;
  adminCookie = await signIn(admin);
});

describe('learning objectives (S4.1)', () => {
  it('adds, rewords, archives and reactivates objectives with audit', async () => {
    const { course } = await newCourse();
    const first = await newObjective(course.id, 'Use an extinguisher');
    await newObjective(course.id, 'Plan an evacuation');

    const reworded = await asAdmin('PUT', `/api/v1/admin/objectives/${first.id}`, {
      statement: '  Choose the right extinguisher ',
    });
    expect(reworded.json<Objective>()).toMatchObject({
      statement: 'Choose the right extinguisher',
    });
    const archived = await asAdmin('POST', `/api/v1/admin/objectives/${first.id}/archive`);
    expect(archived.json<Objective>().status).toBe('ARCHIVED');
    const list = await asAdmin('GET', `/api/v1/admin/courses/${course.id}/objectives`);
    expect(list.json<ObjectiveListResponse>().items.map((o) => o.status)).toEqual([
      'ARCHIVED',
      'ACTIVE',
    ]);
    const back = await asAdmin('POST', `/api/v1/admin/objectives/${first.id}/reactivate`);
    expect(back.json<Objective>().status).toBe('ACTIVE');

    expect(await auditActions()).toEqual(
      expect.arrayContaining([
        'objective.created',
        'objective.updated',
        'objective.archived',
        'objective.reactivated',
      ]),
    );
    const blank = await asAdmin('POST', `/api/v1/admin/courses/${course.id}/objectives`, {
      statement: ' ',
    });
    expect(blank.statusCode).toBe(400);
    const missing = await asAdmin('GET', `/api/v1/admin/courses/${randomUUID()}/objectives`);
    expect(missing.statusCode).toBe(404);
  });
});

describe('assessment stages (S4.2)', () => {
  it('allows one live assessment per stage and removes only unpublished ones', async () => {
    const { course, module } = await newCourse();
    const pre = await newAssessment(course.id, 'COURSE_PRE');
    expect(pre.working).toMatchObject({ versionNo: 1, status: 'DRAFT', pairingMode: null });
    expect(pre.working.policy).toMatchObject({ attemptsAllowed: 1, timeLimitMinutes: null });

    const again = await asAdmin('POST', `/api/v1/admin/courses/${course.id}/assessments`, {
      stage: 'COURSE_PRE',
      title: 'Second',
    });
    expect(again.statusCode).toBe(409);

    const post = await newAssessment(course.id, 'MODULE_POST', module.id);
    expect(post.working.pairingMode).toBe('EQUIVALENT_OBJECTIVES');
    expect(post.moduleTitle).toBe('Module one');

    const noModule = await asAdmin('POST', `/api/v1/admin/courses/${course.id}/assessments`, {
      stage: 'MODULE_PRE',
      title: 'Missing module',
    });
    expect(noModule.statusCode).toBe(400);
    const other = await newCourse();
    const wrongCourse = await asAdmin('POST', `/api/v1/admin/courses/${course.id}/assessments`, {
      stage: 'MODULE_PRE',
      moduleId: other.module.id,
      title: 'Other module',
    });
    expect(wrongCourse.statusCode).toBe(404);

    const overview = await asAdmin('GET', `/api/v1/admin/courses/${course.id}/assessments`);
    const stages = overview.json<CourseAssessments>();
    expect(stages.modules).toEqual([{ id: module.id, title: 'Module one' }]);
    expect(stages.assessments.map((a) => a.stage).sort()).toEqual(['COURSE_PRE', 'MODULE_POST']);

    // Unpublished: removable, and the stage is free again.
    const removed = await asAdmin('POST', `/api/v1/admin/assessments/${pre.id}/archive`);
    expect(removed.statusCode).toBe(204);
    expect((await asAdmin('GET', `/api/v1/admin/assessments/${pre.id}`)).statusCode).toBe(404);
    const objective = await newObjective(course.id);
    const published = await publishedWith(course.id, 'COURSE_PRE', [singleChoice([objective.id])]);
    // D-50: a published one can be deleted too; it is archived, not erased.
    const deleted = await asAdmin('POST', `/api/v1/admin/assessments/${published.id}/archive`);
    expect(deleted.statusCode).toBe(204);
    expect((await asAdmin('GET', `/api/v1/admin/assessments/${published.id}`)).statusCode).toBe(
      404,
    );
  });
});

describe('question formats and drafts (S4.3, S4.4)', () => {
  it('stores every supported format and rejects invalid ones', async () => {
    const { course } = await newCourse();
    const objective = await newObjective(course.id);
    const a = await newAssessment(course.id, 'COURSE_PRE');
    let latest = a;
    for (const item of ALL_FORMATS([objective.id])) latest = await addOk(a.id, item);
    expect(latest.working.items.map((i) => i.question.type)).toEqual([
      'SINGLE_CHOICE',
      'MULTIPLE_SELECT',
      'TRUE_FALSE',
      'DESCRIPTIVE',
    ]);
    expect(latest.working).toMatchObject({ questionCount: 4, totalMarks: 10 });

    const invalid: unknown[] = [
      { type: 'SINGLE_CHOICE', stem: 'Two right', options: [option('A', true), option('B', true)] },
      { type: 'SINGLE_CHOICE', stem: 'One option', options: [option('A', true)] },
      { type: 'MULTIPLE_SELECT', stem: 'None right', options: [option('A'), option('B')] },
      { type: 'MULTIPLE_SELECT', stem: 'Same text', options: [option('A', true), option('a')] },
      { type: 'TRUE_FALSE', stem: 'No answer' },
      { type: 'ESSAY', stem: 'Unknown format' },
      { type: 'DESCRIPTIVE', stem: ' ' },
    ];
    for (const question of invalid) {
      const res = await addItem(a.id, {
        question,
        marks: 1,
        objectiveIds: [objective.id],
      } as AssessmentItemInput);
      expect(res.statusCode, JSON.stringify(question)).toBe(400);
    }
    const noObjective = await addItem(a.id, singleChoice([]));
    expect(noObjective.statusCode).toBe(400);
    const zeroMarks = await addItem(a.id, singleChoice([objective.id], 0));
    expect(zeroMarks.statusCode).toBe(400);

    const other = await newCourse();
    const foreign = await newObjective(other.course.id);
    const wrongCourse = await addItem(a.id, singleChoice([foreign.id]));
    expect(wrongCourse.statusCode).toBe(422);
    expect(problemPaths(wrongCourse.body)).toEqual(['/objectiveIds']);
    const archived = await newObjective(course.id);
    await asAdmin('POST', `/api/v1/admin/objectives/${archived.id}/archive`);
    expect((await addItem(a.id, singleChoice([archived.id]))).statusCode).toBe(422);
  });

  it('edits, reorders and removes draft questions', async () => {
    const { course } = await newCourse();
    const objective = await newObjective(course.id);
    const a = await newAssessment(course.id, 'COURSE_PRE');
    for (const item of ALL_FORMATS([objective.id]).slice(0, 3)) await addOk(a.id, item);
    const [first, second, third] = (
      await asAdmin('GET', `/api/v1/admin/assessments/${a.id}`)
    ).json<AdminAssessment>().working.items;
    if (first === undefined || second === undefined || third === undefined)
      throw new Error('items');

    const moved = await asAdmin('POST', `/api/v1/admin/assessment-items/${third.id}/move`, {
      direction: 'up',
    });
    expect(moved.json<AdminAssessment>().working.items.map((i) => i.id)).toEqual([
      first.id,
      third.id,
      second.id,
    ]);

    const edited = await asAdmin('PUT', `/api/v1/admin/assessment-items/${first.id}`, {
      question: { type: 'TRUE_FALSE', stem: 'Exits must be kept clear.', answer: true },
      marks: 5,
      objectiveIds: [objective.id],
    });
    expect(edited.statusCode, edited.body).toBe(200);
    expect(edited.json<AdminAssessment>().working.items[0]).toMatchObject({
      questionId: first.questionId,
      marks: 5,
      question: { type: 'TRUE_FALSE', answer: true },
    });

    const removed = await asAdmin('DELETE', `/api/v1/admin/assessment-items/${third.id}`);
    expect(removed.json<AdminAssessment>().working.items.map((i) => [i.id, i.position])).toEqual([
      [first.id, 1],
      [second.id, 2],
    ]);
    expect(await auditActions()).toEqual(
      expect.arrayContaining([
        'assessment_item.created',
        'assessment_item.moved',
        'assessment_item.updated',
        'assessment_item.removed',
      ]),
    );
  });
});

describe('versioning and publishing (S4.5)', () => {
  it('publishes only a complete draft, freezes it and versions later edits', async () => {
    const { course } = await newCourse();
    const objective = await newObjective(course.id);
    const a = await newAssessment(course.id, 'COURSE_PRE');
    expect(a.publishProblems.map((p) => p.path)).toEqual([
      '/passMarkPercent',
      '/timeLimitMinutes',
      '/items',
    ]);
    const empty = await publish(a.id);
    expect(empty.statusCode).toBe(422);
    expect(problemPaths(empty.body)).toEqual(['/passMarkPercent', '/timeLimitMinutes', '/items']);

    for (const item of ALL_FORMATS([objective.id])) await addOk(a.id, item);
    expect((await setPassMark(a.id, 101)).statusCode).toBe(400);
    expect((await setPassMark(a.id, 60, null, 0)).statusCode).toBe(400);
    expect((await setPassMark(a.id, 60, null, 481)).statusCode).toBe(400);
    expect((await setPassMark(a.id, 60, null, null)).statusCode).toBe(200);
    expect(problemPaths((await publish(a.id)).body)).toEqual(['/timeLimitMinutes']);
    expect((await setPassMark(a.id, 60, null, 45)).statusCode).toBe(200);
    const v1 = await publish(a.id);
    expect(v1.statusCode, v1.body).toBe(200);
    const published = v1.json<AdminAssessment>();
    expect(published.working).toMatchObject({
      versionNo: 1,
      status: 'PUBLISHED',
      passMarkPercent: 60,
      policy: { timeLimitMinutes: 45, resultRelease: 'AFTER_GRADING' },
    });
    expect(published.publishProblems).toEqual([]);

    // Published content cannot change through the API.
    const item = published.working.items[0];
    if (item === undefined) throw new Error('no item');
    for (const res of [
      await addItem(a.id, singleChoice([objective.id])),
      await asAdmin(
        'PUT',
        `/api/v1/admin/assessment-items/${item.id}`,
        singleChoice([objective.id]),
      ),
      await asAdmin('DELETE', `/api/v1/admin/assessment-items/${item.id}`),
      await setPassMark(a.id, 80),
    ]) {
      expect(res.statusCode).toBe(409);
      expect(res.json<ProblemDetails>().type).toBe('urn:elearning:problem:no-draft');
    }

    // A new version copies everything, keeping question ids.
    const v2 = (
      await asAdmin('POST', `/api/v1/admin/assessments/${a.id}/versions`)
    ).json<AdminAssessment>();
    expect(v2.working).toMatchObject({
      versionNo: 2,
      status: 'DRAFT',
      passMarkPercent: 60,
      policy: { timeLimitMinutes: 45 },
    });
    expect(v2.working.items.map((i) => [i.questionId, i.marks, i.objectiveIds])).toEqual(
      published.working.items.map((i) => [i.questionId, i.marks, i.objectiveIds]),
    );
    expect(v2.working.items.map((i) => i.id)).not.toEqual(published.working.items.map((i) => i.id));
    const twice = await asAdmin('POST', `/api/v1/admin/assessments/${a.id}/versions`);
    expect(twice.statusCode).toBe(409);

    const v2Item = v2.working.items[0];
    if (v2Item === undefined) throw new Error('no item');
    await asAdmin('DELETE', `/api/v1/admin/assessment-items/${v2Item.id}`);
    const republished = (await publish(a.id)).json<AdminAssessment>();
    expect(republished.versions.map((v) => [v.versionNo, v.status, v.questionCount])).toEqual([
      [2, 'PUBLISHED', 3],
      [1, 'SUPERSEDED', 4],
    ]);
    expect(await auditActions()).toEqual(
      expect.arrayContaining(['assessment.published', 'assessment.version_created']),
    );
  });

  it('blocks publishing a draft that uses an archived objective', async () => {
    const { course } = await newCourse();
    const objective = await newObjective(course.id);
    const a = await newAssessment(course.id, 'COURSE_PRE');
    await addOk(a.id, singleChoice([objective.id]));
    await setPassMark(a.id, 50);
    await asAdmin('POST', `/api/v1/admin/objectives/${objective.id}/archive`);
    const res = await publish(a.id);
    expect(res.statusCode).toBe(422);
    expect(problemPaths(res.body)).toEqual(['/items/1']);
  });

  it('rejects direct database changes to published versions and their questions', async () => {
    const { course } = await newCourse();
    const objective = await newObjective(course.id);
    const a = await publishedWith(course.id, 'COURSE_PRE', [singleChoice([objective.id])]);
    const versionId = a.working.id;
    const itemId = a.working.items[0]?.id;
    const runtime = database.pool;
    const frozen = /cannot be changed/;

    await expect(
      runtime.query('update assessment_versions set pass_mark_percent = 10 where id = $1', [
        versionId,
      ]),
    ).rejects.toThrow(frozen);
    await expect(
      runtime.query('delete from assessment_versions where id = $1', [versionId]),
    ).rejects.toThrow(frozen);
    await expect(
      runtime.query('update assessment_items set marks = 99 where id = $1', [itemId]),
    ).rejects.toThrow(frozen);
    await expect(
      runtime.query('delete from assessment_items where id = $1', [itemId]),
    ).rejects.toThrow(frozen);
    await expect(
      runtime.query(
        `insert into assessment_items (assessment_version_id, position, type, content, marks)
         select assessment_version_id, 2, type, content, marks from assessment_items where id = $1`,
        [itemId],
      ),
    ).rejects.toThrow(frozen);
    await expect(
      runtime.query('delete from assessment_item_objectives where item_id = $1', [itemId]),
    ).rejects.toThrow(frozen);
    await expect(
      runtime.query(
        "update assessment_versions set status = 'SUPERSEDED', pass_mark_percent = 5 where id = $1",
        [versionId],
      ),
    ).rejects.toThrow(frozen);
    await expect(
      runtime.query("update assessment_versions set status = 'DRAFT' where id = $1", [versionId]),
    ).rejects.toThrow(frozen);

    const after = (
      await asAdmin('GET', `/api/v1/admin/assessments/${a.id}`)
    ).json<AdminAssessment>();
    expect(after.working).toEqual(a.working);
  });
});

describe('pre/post pairing (S4.4)', () => {
  it('requires a published pre-assessment and the same questions in same-question mode', async () => {
    const { course } = await newCourse();
    const objective = await newObjective(course.id);
    const pre = await newAssessment(course.id, 'COURSE_PRE');
    await addOk(pre.id, singleChoice([objective.id]));
    await setPassMark(pre.id, 70);

    const post = await newAssessment(course.id, 'COURSE_POST');
    expect(post.counterpart).toMatchObject({ id: pre.id, publishedVersionNo: null });
    await setPassMark(post.id, 70, 'SAME_QUESTIONS');
    const early = await asAdmin('POST', `/api/v1/admin/assessments/${post.id}/copy-pre-questions`);
    expect(early.statusCode).toBe(409);
    const unpublishedPre = await publish(post.id);
    expect(unpublishedPre.json<ProblemDetails>().errors).toEqual(
      expect.arrayContaining([{ path: '/pairing', message: 'Publish the pre-assessment first.' }]),
    );

    const preV1 = (await publish(pre.id)).json<AdminAssessment>();
    const copied = await asAdmin('POST', `/api/v1/admin/assessments/${post.id}/copy-pre-questions`);
    const copy = copied.json<AdminAssessment>();
    expect(copy.working.items.map((i) => [i.questionId, i.question])).toEqual(
      preV1.working.items.map((i) => [i.questionId, i.question]),
    );
    expect(copy.publishProblems).toEqual([]);

    // Changing the copy breaks the pairing.
    const copyItem = copy.working.items[0];
    if (copyItem === undefined) throw new Error('no item');
    await asAdmin('PUT', `/api/v1/admin/assessment-items/${copyItem.id}`, {
      ...singleChoice([objective.id]),
      marks: 9,
    });
    const mismatch = await publish(post.id);
    expect(mismatch.statusCode).toBe(422);
    expect(problemPaths(mismatch.body)).toEqual(['/pairing']);

    await asAdmin('POST', `/api/v1/admin/assessments/${post.id}/copy-pre-questions`);
    const ok = await publish(post.id);
    expect(ok.statusCode, ok.body).toBe(200);
    expect(await auditActions()).toContain('assessment.questions_copied');
  });

  it('requires every pre-assessment objective in equivalent-objective mode', async () => {
    const { course, module } = await newCourse();
    const fire = await newObjective(course.id, 'Fire safety');
    const firstAid = await newObjective(course.id, 'First aid');
    const pre = await newAssessment(course.id, 'MODULE_PRE', module.id);
    await addOk(pre.id, singleChoice([fire.id]));
    await addOk(pre.id, singleChoice([firstAid.id]));
    await setPassMark(pre.id, 50);
    expect((await publish(pre.id)).statusCode).toBe(200);

    const post = await newAssessment(course.id, 'MODULE_POST', module.id);
    await setPassMark(post.id, 50);
    const partial = await addOk(post.id, {
      question: { type: 'TRUE_FALSE', stem: 'Water puts out electrical fires.', answer: false },
      marks: 1,
      objectiveIds: [fire.id],
    });
    expect(partial.publishProblems).toEqual([
      {
        path: `/objectives/${firstAid.id}`,
        message: 'The pre-assessment covers “First aid”. Add a question for it.',
      },
    ]);
    expect((await publish(post.id)).statusCode).toBe(422);
    await addOk(post.id, {
      question: { type: 'DESCRIPTIVE', stem: 'How do you treat a burn?', rubric: '' },
      marks: 4,
      objectiveIds: [firstAid.id],
    });
    expect((await publish(post.id)).statusCode).toBe(200);
  });
});

describe('benchmarks and KRAs (S4.6)', () => {
  it('stores threshold rules for each metric and validates their targets', async () => {
    const { course, module } = await newCourse();
    const objective = await newObjective(course.id, 'Fire safety');
    const create = (body: object) =>
      asAdmin('POST', `/api/v1/admin/courses/${course.id}/benchmarks`, body);

    const kra = await create({
      name: 'Post score',
      isKra: true,
      metric: 'POST_SCORE',
      threshold: 80,
    });
    expect(kra.statusCode, kra.body).toBe(201);
    expect(kra.json<Benchmark>()).toMatchObject({ isKra: true, moduleId: null, status: 'ACTIVE' });
    const moduleRule = await create({
      name: 'Module improvement',
      isKra: false,
      metric: 'IMPROVEMENT',
      moduleId: module.id,
      threshold: 15,
    });
    expect(moduleRule.json<Benchmark>().moduleTitle).toBe('Module one');
    const objectiveRule = await create({
      name: 'Fire safety mastery',
      isKra: true,
      metric: 'OBJECTIVE_SCORE',
      objectiveId: objective.id,
      threshold: 75,
    });
    expect(objectiveRule.json<Benchmark>().objectiveStatement).toBe('Fire safety');

    for (const body of [
      { name: 'No objective', isKra: false, metric: 'OBJECTIVE_SCORE', threshold: 50 },
      {
        name: 'Stray objective',
        isKra: false,
        metric: 'POST_SCORE',
        objectiveId: objective.id,
        threshold: 50,
      },
      { name: 'Too high', isKra: false, metric: 'POST_SCORE', threshold: 101 },
      { name: 'Fraction', isKra: false, metric: 'POST_SCORE', threshold: 50.5 },
    ]) {
      expect((await create(body)).statusCode, body.name).toBe(400);
    }
    const other = await newCourse();
    const foreignModule = await create({
      name: 'Other module',
      isKra: false,
      metric: 'POST_SCORE',
      moduleId: other.module.id,
      threshold: 50,
    });
    expect(foreignModule.statusCode).toBe(422);
    expect(problemPaths(foreignModule.body)).toEqual(['/moduleId']);

    const id = kra.json<Benchmark>().id;
    const edited = await asAdmin('PUT', `/api/v1/admin/benchmarks/${id}`, {
      name: 'Course post score',
      isKra: false,
      metric: 'POST_SCORE',
      threshold: 70,
    });
    expect(edited.json<Benchmark>()).toMatchObject({
      name: 'Course post score',
      threshold: 70,
      isKra: false,
    });
    // Results use the current rule, so the audit keeps the rule it replaced.
    const [update] = await database.db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.action, 'benchmark.updated'));
    expect(update?.metadata).toMatchObject({
      before: { name: 'Post score', isKra: true, metric: 'POST_SCORE', threshold: 80 },
      after: { name: 'Course post score', isKra: false, metric: 'POST_SCORE', threshold: 70 },
    });
    const archived = await asAdmin('POST', `/api/v1/admin/benchmarks/${id}/archive`);
    expect(archived.json<Benchmark>().status).toBe('ARCHIVED');
    const list = await asAdmin('GET', `/api/v1/admin/courses/${course.id}/benchmarks`);
    expect(list.json<BenchmarkListResponse>().items).toHaveLength(3);
    expect(await auditActions()).toEqual(
      expect.arrayContaining(['benchmark.created', 'benchmark.updated', 'benchmark.archived']),
    );
  });
});

describe('access', () => {
  it('keeps every assessment route Admin-only', async () => {
    const { course } = await newCourse();
    const objective = await newObjective(course.id);
    const a = await newAssessment(course.id, 'COURSE_PRE');
    const learnerCookie = await signIn(await newUser('LEARNER'));
    const routes: [Method, string, object?][] = [
      ['GET', `/api/v1/admin/courses/${course.id}/objectives`],
      ['POST', `/api/v1/admin/courses/${course.id}/objectives`, { statement: 'x' }],
      ['PUT', `/api/v1/admin/objectives/${objective.id}`, { statement: 'x' }],
      ['GET', `/api/v1/admin/courses/${course.id}/assessments`],
      ['GET', `/api/v1/admin/assessments/${a.id}`],
      ['POST', `/api/v1/admin/assessments/${a.id}/items`, singleChoice([objective.id])],
      [
        'PUT',
        `/api/v1/admin/assessments/${a.id}/draft`,
        { passMarkPercent: 50, pairingMode: null, timeLimitMinutes: 30 },
      ],
      ['POST', `/api/v1/admin/assessments/${a.id}/publish`],
      ['GET', `/api/v1/admin/courses/${course.id}/benchmarks`],
    ];
    for (const [method, url, body] of routes) {
      expect((await call(method, url, body, learnerCookie)).statusCode, url).toBe(403);
      expect((await call(method, url, body)).statusCode, url).toBe(401);
    }
    const unchanged = (
      await asAdmin('GET', `/api/v1/admin/assessments/${a.id}`)
    ).json<AdminAssessment>();
    expect(unchanged.working.items).toEqual([]);
  });
});
