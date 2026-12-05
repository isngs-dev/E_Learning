import type { LearnerCourse, LearnerCourseSummary, ResourceKind } from '@elearning/contracts';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import type { Database, Db } from '../../db/client.ts';
import {
  courses,
  enrolments,
  fileObjects,
  learningResources,
  modules,
  resourceCompletions,
  topics,
} from '../../db/schema/index.ts';
import { AppError } from '../../lib/errors.ts';
import type { Storage } from '../../lib/storage.ts';
import { courseProgress, coursesProgress } from '../attempts/service.ts';
import { learnerProgressMany, learnerResults } from '../performance/service.ts';
import { certificatesOf, issueIfEligible } from '../certificates/service.ts';
import { learnerInsight } from '../ai/service.ts';

const NOT_FOUND = new AppError(404, 'not-found', 'This item does not exist.');
const READ_ONLY = new AppError(
  409,
  'course-closed',
  'This course is no longer active, so its progress can’t change.',
);

/** Course states a learner may still open (D-26: deactivated stays read-only). */
const VISIBLE_COURSE = inArray(courses.status, ['PUBLISHED', 'DEACTIVATED']);
const CURRENT_ENROLMENT = inArray(enrolments.status, ['ACTIVE', 'COMPLETED']);

/**
 * `Content-Disposition` with a safe ASCII fallback and the exact name per RFC 6266.
 * The stored filename is never trusted: quotes, control characters and anything
 * outside printable ASCII are replaced in the fallback and percent-encoded in `filename*`.
 */
export function contentDisposition(type: 'inline' | 'attachment', filename: string): string {
  const fallback = filename.replace(/[^\x20-\x7e]|["\\%;]/g, '_');
  const encoded = encodeURIComponent(filename).replace(
    /['()*!]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${type}; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

function dispositionFor(kind: ResourceKind): 'inline' | 'attachment' {
  return kind === 'DOCUMENT' ? 'attachment' : 'inline';
}

const fileColumns = {
  kind: learningResources.kind,
  storageKey: fileObjects.storageKey,
  mimeType: fileObjects.mimeType,
  filename: fileObjects.originalFilename,
};

function linkFor(
  storage: Storage,
  row: { kind: ResourceKind; storageKey: string; mimeType: string; filename: string },
) {
  return storage.downloadUrl(row.storageKey, {
    contentType: row.mimeType,
    disposition: contentDisposition(dispositionFor(row.kind), row.filename),
  });
}

/** Presigned link for an Admin preview of any verified file. */
export async function adminResourceLink(database: Database, storage: Storage, resourceId: string) {
  const [row] = await database.db
    .select(fileColumns)
    .from(learningResources)
    .innerJoin(fileObjects, eq(fileObjects.id, learningResources.fileObjectId))
    .where(and(eq(learningResources.id, resourceId), eq(fileObjects.status, 'AVAILABLE')));
  if (row === undefined) throw NOT_FOUND;
  return linkFor(storage, row);
}

/**
 * A resource as its learner may see it. Answers 404 unless every link in the chain is live:
 * enrolment, visible course, open module, topic, resource and a verified file.
 */
async function learnerResource(database: Database, learnerId: string, resourceId: string) {
  const [row] = await database.db
    .select({
      ...fileColumns,
      courseId: courses.id,
      courseStatus: courses.status,
      moduleId: modules.id,
      enrolmentId: enrolments.id,
    })
    .from(learningResources)
    .innerJoin(fileObjects, eq(fileObjects.id, learningResources.fileObjectId))
    .innerJoin(topics, eq(topics.id, learningResources.topicId))
    .innerJoin(modules, eq(modules.id, topics.moduleId))
    .innerJoin(courses, eq(courses.id, modules.courseId))
    .innerJoin(
      enrolments,
      and(eq(enrolments.courseId, courses.id), eq(enrolments.learnerId, learnerId)),
    )
    .where(
      and(
        eq(learningResources.id, resourceId),
        isNull(learningResources.archivedAt),
        isNull(topics.archivedAt),
        isNull(modules.archivedAt),
        eq(fileObjects.status, 'AVAILABLE'),
        VISIBLE_COURSE,
        CURRENT_ENROLMENT,
      ),
    );
  if (row === undefined) throw NOT_FOUND;
  // Content of a locked module stays closed (D-13).
  const progress = await courseProgress(database.db, learnerId, row.courseId);
  if ((progress.moduleLocks.get(row.moduleId) ?? null) !== null) throw NOT_FOUND;
  return row;
}

/** Presigned link for a learner. Opening a resource records nothing (D-12). */
export async function learnerResourceLink(
  database: Database,
  storage: Storage,
  learnerId: string,
  resourceId: string,
) {
  return linkFor(storage, await learnerResource(database, learnerId, resourceId));
}

/**
 * The learner marks a resource complete, or undoes it (D-12). Repeating either changes
 * nothing. A deactivated course is read-only.
 */
export async function setResourceCompletion(
  database: Database,
  learnerId: string,
  resourceId: string,
  completed: boolean,
) {
  const row = await learnerResource(database, learnerId, resourceId);
  if (row.courseStatus !== 'PUBLISHED') throw READ_ONLY;
  const { db } = database;
  if (completed) {
    await db
      .insert(resourceCompletions)
      .values({ enrolmentId: row.enrolmentId, resourceId })
      .onConflictDoNothing();
    await issueIfEligible(db, row.enrolmentId);
  } else {
    await db
      .delete(resourceCompletions)
      .where(
        and(
          eq(resourceCompletions.enrolmentId, row.enrolmentId),
          eq(resourceCompletions.resourceId, resourceId),
        ),
      );
  }
}

const summaryColumns = {
  id: courses.id,
  code: courses.code,
  title: courses.title,
  summary: courses.summary,
  status: courses.status,
  enrolledAt: enrolments.enrolledAt,
};

const OPEN_STATES = new Set(['AVAILABLE', 'IN_PROGRESS']);

/** Progress, open assessments and certificate: the learner's dashboard figures, by enrolment. */
async function dashboardFigures(
  db: Db,
  learnerId: string,
  enrolled: { courseId: string; enrolmentId: string }[],
) {
  const gates = await coursesProgress(
    db,
    learnerId,
    enrolled.map((e) => e.courseId),
  );
  const done = await learnerProgressMany(db, enrolled);
  const certificates = await certificatesOf(
    db,
    enrolled.map((e) => e.enrolmentId),
  );
  return new Map(
    enrolled.map(({ courseId, enrolmentId }) => {
      const progress = gates.get(courseId);
      const own = done.get(courseId);
      if (progress === undefined || own === undefined) throw NOT_FOUND;
      return [
        enrolmentId,
        {
          gates: progress,
          done: own,
          progress: own.course,
          openAssessments: progress.assessments.filter((a) => OPEN_STATES.has(a.summary.state))
            .length,
          certificate: certificates.get(enrolmentId) ?? null,
        },
      ] as const;
    }),
  );
}

/** The learner dashboard (R-DSH-02): every current course with its figures. */
export async function listLearnerCourses(
  database: Database,
  learnerId: string,
): Promise<LearnerCourseSummary[]> {
  const { db } = database;
  const rows = await db
    .select({ ...summaryColumns, enrolmentId: enrolments.id })
    .from(courses)
    .innerJoin(enrolments, eq(enrolments.courseId, courses.id))
    .where(and(eq(enrolments.learnerId, learnerId), VISIBLE_COURSE, CURRENT_ENROLMENT))
    .orderBy(asc(courses.title), asc(courses.id));
  const figures = await dashboardFigures(
    db,
    learnerId,
    rows.map((r) => ({ courseId: r.id, enrolmentId: r.enrolmentId })),
  );
  return rows.map(({ enrolmentId, ...row }) => {
    const mine = figures.get(enrolmentId);
    if (mine === undefined) throw NOT_FOUND;
    return {
      ...row,
      enrolledAt: row.enrolledAt.toISOString(),
      progress: mine.progress,
      openAssessments: mine.openAssessments,
      certificate: mine.certificate,
    };
  });
}

/** The learner's own pre/post and objective figures for one course (released results only). */
export async function getLearnerResults(database: Database, learnerId: string, courseId: string) {
  const [row] = await database.db
    .select({ enrolmentId: enrolments.id })
    .from(enrolments)
    .innerJoin(courses, eq(courses.id, enrolments.courseId))
    .where(
      and(
        eq(enrolments.courseId, courseId),
        eq(enrolments.learnerId, learnerId),
        VISIBLE_COURSE,
        CURRENT_ENROLMENT,
      ),
    );
  if (row === undefined) throw NOT_FOUND;
  return learnerResults(database.db, courseId, row.enrolmentId);
}

export async function getLearnerCourse(
  database: Database,
  learnerId: string,
  courseId: string,
): Promise<LearnerCourse> {
  const { db } = database;
  const [row] = await db
    .select({ ...summaryColumns, description: courses.description, enrolmentId: enrolments.id })
    .from(courses)
    .innerJoin(enrolments, eq(enrolments.courseId, courses.id))
    .where(
      and(
        eq(courses.id, courseId),
        eq(enrolments.learnerId, learnerId),
        VISIBLE_COURSE,
        CURRENT_ENROLMENT,
      ),
    );
  if (row === undefined) throw NOT_FOUND;
  const { enrolmentId, ...course } = row;
  const figures = (await dashboardFigures(db, learnerId, [{ courseId, enrolmentId }])).get(
    enrolmentId,
  );
  if (figures === undefined) throw NOT_FOUND;
  const { gates: progress, done } = figures;

  const moduleRows = await db
    .select({ id: modules.id, title: modules.title, description: modules.description })
    .from(modules)
    .where(and(eq(modules.courseId, courseId), isNull(modules.archivedAt)))
    .orderBy(asc(modules.position));
  const topicRows = await db
    .select({
      id: topics.id,
      moduleId: topics.moduleId,
      title: topics.title,
      description: topics.description,
    })
    .from(topics)
    .innerJoin(modules, eq(modules.id, topics.moduleId))
    .where(
      and(eq(modules.courseId, courseId), isNull(modules.archivedAt), isNull(topics.archivedAt)),
    )
    .orderBy(asc(topics.position));
  const resourceRows = await db
    .select({
      id: learningResources.id,
      topicId: learningResources.topicId,
      title: learningResources.title,
      description: learningResources.description,
      kind: learningResources.kind,
      isRequired: learningResources.isRequired,
      fileName: fileObjects.originalFilename,
      sizeBytes: fileObjects.sizeBytes,
    })
    .from(learningResources)
    .innerJoin(fileObjects, eq(fileObjects.id, learningResources.fileObjectId))
    .innerJoin(topics, eq(topics.id, learningResources.topicId))
    .innerJoin(modules, eq(modules.id, topics.moduleId))
    .where(
      and(
        eq(modules.courseId, courseId),
        isNull(learningResources.archivedAt),
        eq(fileObjects.status, 'AVAILABLE'),
      ),
    )
    .orderBy(asc(learningResources.position));

  return {
    ...course,
    enrolledAt: course.enrolledAt.toISOString(),
    progress: figures.progress,
    openAssessments: figures.openAssessments,
    certificate: figures.certificate,
    insight: await learnerInsight(db, enrolmentId),
    assessments: progress.assessments.map((a) => a.summary),
    modules: moduleRows.map((m) => {
      const lockedReason = progress.moduleLocks.get(m.id) ?? null;
      // A locked module is listed without its topics and resources (D-13).
      return {
        ...m,
        locked: lockedReason !== null,
        lockedReason,
        progress: done.module(m.id),
        topics:
          lockedReason !== null
            ? []
            : topicRows
                .filter((t) => t.moduleId === m.id)
                .map((t) => ({
                  id: t.id,
                  title: t.title,
                  description: t.description,
                  resources: resourceRows
                    .filter((r) => r.topicId === t.id)
                    .map(({ id, title, description, kind, isRequired, fileName, sizeBytes }) => ({
                      id,
                      title,
                      description,
                      kind,
                      isRequired,
                      fileName,
                      sizeBytes,
                      completed: done.completed.has(id),
                    })),
                })),
      };
    }),
  };
}
