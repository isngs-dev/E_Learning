import { randomUUID } from 'node:crypto';
import { and, asc, eq, isNull } from 'drizzle-orm';
import type { Logger } from 'pino';
import type { Database } from '../db/client.ts';
import {
  assessments,
  courses,
  fileObjects,
  learningResources,
  modules,
  topics,
} from '../db/schema/index.ts';
import type { JobQueue } from '../jobs/queue.ts';
import type { Storage } from '../lib/storage.ts';
import {
  addItem,
  copyPreQuestions,
  createAssessment,
  createObjective,
  publishAssessment,
  updateDraftSettings,
} from '../modules/assessments/service.ts';
import type { Actor } from '../modules/courses/service.ts';
import { completeUpload, presignParts, startUpload } from '../modules/courses/uploads.ts';

/** Shared by the course seed commands: lesson uploads and published pre/post assessments. */

/** A true/false question, or a single-choice question with the correct option first. */
export type Question =
  [stem: string, answer: boolean] | [stem: string, correct: string, ...wrong: string[]];
/** One learning objective per module, and the questions that test it. */
export type Quiz = [objective: string, ...questions: Question[]];

const PASS_MARK_PERCENT = 70;
const MODULE_MINUTES = 10;
const COURSE_MINUTES = 20;

/** Single-choice options rotate so the correct answer is not always in the same place. */
function itemFor(question: Question, objectiveId: string, n: number) {
  const [stem, ...rest] = question;
  if (typeof rest[0] === 'boolean') {
    return {
      question: { type: 'TRUE_FALSE' as const, stem, answer: rest[0] },
      marks: 1,
      objectiveIds: [objectiveId],
    };
  }
  const texts = rest as string[];
  const options = texts.map((text, i) => ({ id: randomUUID(), text, isCorrect: i === 0 }));
  const shift = n % options.length;
  return {
    question: {
      type: 'SINGLE_CHOICE' as const,
      stem,
      options: [...options.slice(shift), ...options.slice(0, shift)],
    },
    marks: 2,
    objectiveIds: [objectiveId],
  };
}

/** Publishes a pre-assessment, then a post-assessment with the same questions. */
async function publishPair(
  database: Database,
  actor: Actor,
  courseId: string,
  moduleId: string | null,
  label: string,
  items: ReturnType<typeof itemFor>[],
  minutes: number,
) {
  const stages =
    moduleId === null
      ? (['COURSE_PRE', 'COURSE_POST'] as const)
      : (['MODULE_PRE', 'MODULE_POST'] as const);
  const pre = await createAssessment(database, actor, courseId, {
    stage: stages[0],
    moduleId,
    title: `${label} pre-assessment`,
  });
  for (const item of items) await addItem(database, actor, pre.id, item);
  const settings = { passMarkPercent: PASS_MARK_PERCENT, timeLimitMinutes: minutes };
  await updateDraftSettings(database, actor, pre.id, { ...settings, pairingMode: null });
  await publishAssessment(database, actor, pre.id);
  const post = await createAssessment(database, actor, courseId, {
    stage: stages[1],
    moduleId,
    title: `${label} post-assessment`,
  });
  await updateDraftSettings(database, actor, post.id, {
    ...settings,
    pairingMode: 'SAME_QUESTIONS',
  });
  await copyPreQuestions(database, actor, post.id);
  await publishAssessment(database, actor, post.id);
}

/**
 * Adds one objective per module, published module pre/post assessments with that module's
 * quiz, and course pre/post assessments with the first question of every module. Skips a
 * course that already has assessments.
 */
export async function seedAssessments(
  database: Database,
  logger: Pick<Logger, 'info'>,
  actor: Actor,
  code: string,
  quizzes: Quiz[],
) {
  const [row] = await database.db
    .select({ id: courses.id })
    .from(courses)
    .where(eq(courses.code, code));
  if (row === undefined) return;
  const [existing] = await database.db
    .select({ id: assessments.id })
    .from(assessments)
    .where(eq(assessments.courseId, row.id))
    .limit(1);
  if (existing !== undefined) {
    logger.info({ code }, 'course already has assessments; skipped');
    return;
  }
  const liveModules = await database.db
    .select({ id: modules.id, title: modules.title })
    .from(modules)
    .where(and(eq(modules.courseId, row.id), isNull(modules.archivedAt)))
    .orderBy(asc(modules.position));
  const courseItems: ReturnType<typeof itemFor>[] = [];
  for (const [m, [objective, ...questions]] of quizzes.entries()) {
    const module = liveModules[m];
    if (module === undefined) throw new Error(`${code} has no module ${m + 1}`);
    const { id: objectiveId } = await createObjective(database, actor, row.id, {
      statement: objective,
    });
    const items = questions.map((q, n) => itemFor(q, objectiveId, m + n));
    await publishPair(database, actor, row.id, module.id, `Module ${m + 1}`, items, MODULE_MINUTES);
    const [first] = questions;
    if (first !== undefined) courseItems.push(itemFor(first, objectiveId, m + 1));
  }
  await publishPair(database, actor, row.id, null, 'Course', courseItems, COURSE_MINUTES);
  logger.info({ code }, 'assessments published');
}

/** Uploads one file as a required topic resource, through the normal quarantine path. */
export async function uploadResource(
  deps: { database: Database; storage: Storage; jobs: JobQueue },
  actor: Actor,
  topicId: string,
  file: {
    filename: string;
    body: Buffer;
    title: string;
    description: string;
    isRequired?: boolean;
  },
) {
  const { database, storage, jobs } = deps;
  const { fileId, partCount } = await startUpload(database, storage, actor, topicId, {
    filename: file.filename,
    sizeBytes: file.body.length,
  });
  if (partCount !== 1) throw new Error(`expected one part for ${file.filename}`);
  const { parts } = await presignParts(database, storage, fileId, [1]);
  const response = await fetch(parts[0]?.url ?? '', { method: 'PUT', body: file.body });
  const etag = response.headers.get('etag');
  if (!response.ok || etag === null) throw new Error(`upload failed (${response.status})`);
  await completeUpload(database, storage, jobs, actor, fileId, {
    topicId,
    title: file.title,
    description: file.description,
    isRequired: file.isRequired ?? true,
    parts: [{ partNumber: 1, etag }],
  });
}

/** Waits until the worker has checked and scanned every file in the course. */
export async function waitForVerification(database: Database, courseId: string, timeoutMs: number) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const files = await database.db
      .select({ status: fileObjects.status })
      .from(fileObjects)
      .innerJoin(learningResources, eq(learningResources.fileObjectId, fileObjects.id))
      .innerJoin(topics, eq(topics.id, learningResources.topicId))
      .innerJoin(modules, eq(modules.id, topics.moduleId))
      .where(eq(modules.courseId, courseId));
    if (files.some((f) => f.status === 'REJECTED')) throw new Error('a lesson file was rejected');
    if (files.every((f) => f.status === 'AVAILABLE')) return;
    if (Date.now() > deadline)
      throw new Error('files not verified in time: is the worker running?');
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
}
