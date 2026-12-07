import type { CatalogueCourse } from '@elearning/contracts';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import type { Db } from '../../db/client.ts';
import { courses, enrolments, modules, topics } from '../../db/schema/index.ts';

/**
 * D-26 revised: every published course with its live module and topic titles, and the
 * learner's own enrolment state. Four queries whatever the number of courses.
 */
export async function listCatalogue(db: Db, learnerId: string): Promise<CatalogueCourse[]> {
  const listed = await db
    .select({
      id: courses.id,
      code: courses.code,
      title: courses.title,
      summary: courses.summary,
      description: courses.description,
    })
    .from(courses)
    .where(eq(courses.status, 'PUBLISHED'))
    .orderBy(asc(courses.title), asc(courses.id));
  if (listed.length === 0) return [];
  const ids = listed.map((c) => c.id);

  const moduleRows = await db
    .select({ id: modules.id, courseId: modules.courseId, title: modules.title })
    .from(modules)
    .where(and(inArray(modules.courseId, ids), isNull(modules.archivedAt)))
    .orderBy(asc(modules.position));
  const topicRows =
    moduleRows.length === 0
      ? []
      : await db
          .select({ moduleId: topics.moduleId, title: topics.title })
          .from(topics)
          .where(
            and(
              inArray(
                topics.moduleId,
                moduleRows.map((m) => m.id),
              ),
              isNull(topics.archivedAt),
            ),
          )
          .orderBy(asc(topics.position));
  const own = await db
    .select({ courseId: enrolments.courseId, status: enrolments.status })
    .from(enrolments)
    .where(and(eq(enrolments.learnerId, learnerId), inArray(enrolments.courseId, ids)));

  const statusOf = new Map(own.map((e) => [e.courseId, e.status]));
  return listed.map((course) => ({
    ...course,
    modules: moduleRows
      .filter((m) => m.courseId === course.id)
      .map((m) => ({
        title: m.title,
        topics: topicRows.filter((t) => t.moduleId === m.id).map((t) => t.title),
      })),
    enrolment: statusOf.get(course.id) ?? 'NONE',
  }));
}
