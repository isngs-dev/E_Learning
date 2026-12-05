import type { LearnerCourse, LearnerCourseSummary, ResourceKind } from '@elearning/contracts';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import type { Database } from '../../db/client.ts';
import {
  courses,
  enrolments,
  fileObjects,
  learningResources,
  modules,
  topics,
} from '../../db/schema/index.ts';
import { AppError } from '../../lib/errors.ts';
import type { Storage } from '../../lib/storage.ts';
import { courseProgress } from '../attempts/service.ts';

const NOT_FOUND = new AppError(404, 'not-found', 'This item does not exist.');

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
 * Presigned link for a learner. Answers 404 unless every link in the chain is live:
 * enrolment, visible course, open module, topic, resource and a verified file.
 */
export async function learnerResourceLink(
  database: Database,
  storage: Storage,
  learnerId: string,
  resourceId: string,
) {
  const [row] = await database.db
    .select({ ...fileColumns, courseId: courses.id, moduleId: modules.id })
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
  return linkFor(storage, row);
}

const summaryColumns = {
  id: courses.id,
  code: courses.code,
  title: courses.title,
  summary: courses.summary,
  status: courses.status,
  enrolledAt: enrolments.enrolledAt,
};

export async function listLearnerCourses(
  database: Database,
  learnerId: string,
): Promise<LearnerCourseSummary[]> {
  const rows = await database.db
    .select(summaryColumns)
    .from(courses)
    .innerJoin(enrolments, eq(enrolments.courseId, courses.id))
    .where(and(eq(enrolments.learnerId, learnerId), VISIBLE_COURSE, CURRENT_ENROLMENT))
    .orderBy(asc(courses.title), asc(courses.id));
  return rows.map((row) => ({ ...row, enrolledAt: row.enrolledAt.toISOString() }));
}

export async function getLearnerCourse(
  database: Database,
  learnerId: string,
  courseId: string,
): Promise<LearnerCourse> {
  const { db } = database;
  const [course] = await db
    .select({ ...summaryColumns, description: courses.description })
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
  if (course === undefined) throw NOT_FOUND;
  const progress = await courseProgress(db, learnerId, courseId);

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
    assessments: progress.assessments.map((a) => a.summary),
    modules: moduleRows.map((m) => {
      const lockedReason = progress.moduleLocks.get(m.id) ?? null;
      // A locked module is listed without its topics and resources (D-13).
      return {
        ...m,
        locked: lockedReason !== null,
        lockedReason,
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
                    })),
                })),
      };
    }),
  };
}
