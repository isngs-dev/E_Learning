import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { and, asc, eq, isNull } from 'drizzle-orm';
import PDFDocument from 'pdfkit';
import { pino } from 'pino';
import { loadConfig } from '../config/env.ts';
import { createDatabase } from '../db/client.ts';
import { courses, learningResources, modules, topics, users } from '../db/schema/index.ts';
import { startJobQueue } from '../jobs/queue.ts';
import { loggerOptions } from '../lib/logger.ts';
import { createStorage } from '../lib/storage.ts';
import {
  addModule,
  addTopic,
  changeCourseStatus,
  createCourse,
  type Actor,
} from '../modules/courses/service.ts';
import { seedAssessments, uploadResource, waitForVerification } from './course-seeding.ts';
import { ITI_COURSES, type ItiCourse, type Lesson, videoImportKey } from './iti-courses.ts';

/**
 * Adds the five ITI trade courses (iti-courses.ts) as published courses: modules, lessons
 * with a generated PDF each, and published course and module pre- and post-assessments.
 * PDFs go through the normal quarantine path, so the worker must be running to check and
 * scan them before each course is published. Courses whose code already exists are left
 * alone, so it is safe to run again. Lesson videos staged by record-iti-videos are added
 * to new and existing courses. Needs an active Admin; creates no users.
 *
 *   node apps/api/dist/cli/seed-iti-courses.js          (hosted, from the web service shell)
 *   npm run courses:seed-iti -w @elearning/api          (locally, with the worker running)
 */

const VERIFY_TIMEOUT_MS = 15 * 60_000;
/** fontkit honours `false` here, as in the certificate PDF. */
const NO_LIGATURES = { liga: false, clig: false } as unknown as PDFKit.Mixins.OpenTypeFeatures[];

const require = createRequire(import.meta.url);
const font = (weight: 400 | 600) =>
  readFileSync(
    require.resolve(
      `@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-${String(weight)}-normal.woff`,
    ),
  );

/** One lesson as an A4 PDF: title, context, key points and the course's safety reminder. */
function renderLesson(
  course: ItiCourse,
  moduleTitle: string,
  position: string,
  [title, description, points]: Lesson,
): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4',
    margin: 64,
    info: { Title: title, Subject: course.title },
  });
  doc.registerFont('regular', font(400));
  doc.registerFont('bold', font(600));
  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));
  const finished = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => {
      resolve(Buffer.concat(chunks));
    });
    doc.on('error', reject);
  });

  // No ligatures: a combined “fi” glyph is missed by PDF text search and screen readers.
  const plain = { features: NO_LIGATURES };
  const ink = '#1b1a17';
  const muted = '#66625a';
  doc
    .font('regular')
    .fontSize(10)
    .fillColor(muted)
    .text(`${course.code}  ·  ${course.title}`, plain);
  doc.text(`${position}  ·  ${moduleTitle}`, plain);
  doc.moveDown(1.5);
  doc.font('bold').fontSize(22).fillColor(ink).text(title, plain);
  doc.moveDown(0.4);
  doc.font('regular').fontSize(13).fillColor(muted).text(description, plain);
  doc.moveDown(1.2);
  doc.font('bold').fontSize(14).fillColor(ink).text('Key points', plain);
  doc.moveDown(0.5);
  doc.font('regular').fontSize(12).fillColor(ink);
  for (const point of points) {
    doc.text(`•  ${point}`, { ...plain, paragraphGap: 8, lineGap: 2 });
  }
  doc.moveDown(1);
  doc.font('bold').fontSize(12).text('Safety reminder', plain);
  doc.moveDown(0.3);
  doc
    .font('regular')
    .fontSize(11)
    .fillColor(muted)
    .text(course.safety, { ...plain, lineGap: 2 });
  doc.moveDown(1.5);
  doc
    .fontSize(9)
    .text(
      'Training material. Practical work must be carried out under the supervision of a qualified instructor.',
      plain,
    );
  doc.end();
  return finished;
}

const config = loadConfig();
const logger = pino(loggerOptions(config.LOG_LEVEL, 'seed-iti-courses'));
const database = createDatabase({
  url: config.DATABASE_URL,
  poolMax: 2,
  applicationName: 'elearning-cli',
  logger,
});
const storage = createStorage(config);
const jobs = await startJobQueue(config.DATABASE_URL, (err) => {
  logger.error({ err }, 'job queue error');
});

async function seedCourse(actor: Actor, course: ItiCourse) {
  const [existing] = await database.db
    .select({ id: courses.id })
    .from(courses)
    .where(eq(courses.code, course.code));
  if (existing !== undefined) {
    logger.info({ code: course.code }, 'course already exists; skipped');
    return;
  }
  const { code, title, summary, description } = course;
  const created = await createCourse(database, actor, { code, title, summary, description });
  for (const [m, [moduleTitle, moduleDescription, lessons]] of course.modules.entries()) {
    const withModule = await addModule(database, actor, created.id, {
      title: moduleTitle,
      description: moduleDescription,
    });
    const moduleId = withModule.modules.at(-1)?.id ?? '';
    for (const [l, lesson] of lessons.entries()) {
      const [lessonTitle, lessonDescription] = lesson;
      const withTopic = await addTopic(database, actor, moduleId, {
        title: lessonTitle,
        description: lessonDescription,
      });
      const topicId = withTopic.modules.find((x) => x.id === moduleId)?.topics.at(-1)?.id ?? '';
      const body = await renderLesson(
        course,
        moduleTitle,
        `Module ${m + 1}, lesson ${l + 1}`,
        lesson,
      );
      await uploadResource({ database, storage, jobs }, actor, topicId, {
        filename: `${lessonTitle.replace(/[^A-Za-z0-9]+/g, '-').toLowerCase()}.pdf`,
        body,
        title: 'Lesson notes',
        description: lessonDescription,
      });
    }
  }
  logger.info({ code }, 'waiting for the worker to check and scan the lesson files');
  await waitForVerification(database, created.id, VERIFY_TIMEOUT_MS);
  await changeCourseStatus(database, actor, created.id, 'publish');
  logger.info({ code }, 'course published');
}

/**
 * Attaches each lesson's walkthrough video from the bucket's `imports` area (uploaded by
 * record-iti-videos), as an optional resource after the lesson notes, then removes the
 * staged copy. Lessons that already have a video, or have none staged, are left alone.
 */
async function attachVideos(actor: Actor, course: ItiCourse) {
  const [row] = await database.db
    .select({ id: courses.id })
    .from(courses)
    .where(eq(courses.code, course.code));
  if (row === undefined) return;
  const liveModules = await database.db
    .select({ id: modules.id })
    .from(modules)
    .where(and(eq(modules.courseId, row.id), isNull(modules.archivedAt)))
    .orderBy(asc(modules.position));
  let attached = 0;
  let missing = 0;
  for (const [m, { id: moduleId }] of liveModules.entries()) {
    const lessonTopics = await database.db
      .select({ id: topics.id, title: topics.title })
      .from(topics)
      .where(and(eq(topics.moduleId, moduleId), isNull(topics.archivedAt)))
      .orderBy(asc(topics.position));
    for (const [l, topic] of lessonTopics.entries()) {
      const [video] = await database.db
        .select({ id: learningResources.id })
        .from(learningResources)
        .where(
          and(
            eq(learningResources.topicId, topic.id),
            eq(learningResources.kind, 'VIDEO'),
            isNull(learningResources.archivedAt),
          ),
        );
      if (video !== undefined) continue;
      const key = videoImportKey(course.code, m, l);
      const size = await storage.size('imports', key);
      if (size === null) {
        missing += 1;
        continue;
      }
      await uploadResource({ database, storage, jobs }, actor, topic.id, {
        filename: `${topic.title.replace(/[^A-Za-z0-9]+/g, '-').toLowerCase()}.webm`,
        body: await storage.readRange('imports', key, 0, size - 1),
        title: 'Video walkthrough',
        description:
          'A silent walkthrough of the key points, about one minute. The lesson notes have the same content.',
        isRequired: false,
      });
      await storage.remove('imports', key);
      attached += 1;
    }
  }
  if (missing > 0) logger.warn({ code: course.code, missing }, 'lesson videos not staged; skipped');
  if (attached === 0) return;
  logger.info({ code: course.code, attached }, 'waiting for the worker to scan the videos');
  await waitForVerification(database, row.id, VERIFY_TIMEOUT_MS);
  logger.info({ code: course.code, attached }, 'lesson videos added');
}

try {
  const [admin] = await database.db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.role, 'ADMIN'), eq(users.status, 'ACTIVE')))
    .orderBy(users.createdAt)
    .limit(1);
  if (admin === undefined) throw new Error('Create the first Admin before seeding courses.');
  const actor: Actor = {
    actorUserId: admin.id,
    requestId: 'cli:seed-iti-courses',
    ipAddress: null,
  };
  for (const course of ITI_COURSES) {
    await seedCourse(actor, course);
    await attachVideos(actor, course);
    await seedAssessments(database, logger, actor, course.code, course.quizzes);
  }
} catch (err) {
  logger.fatal({ err }, 'ITI course seed failed');
  process.exitCode = 1;
} finally {
  await jobs.stop();
  await database.close();
}
