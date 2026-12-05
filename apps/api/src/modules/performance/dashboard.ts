import type { AdminDashboard } from '@elearning/contracts';
import { and, asc, count, eq, inArray } from 'drizzle-orm';
import type { Db } from '../../db/client.ts';
import { attempts, certificates, courses, enrolments, users } from '../../db/schema/index.ts';
import { coursePerformance } from './service.ts';

const CURRENT = ['ACTIVE', 'COMPLETED'] as const;

/** Count of rows per value of one column, with every expected value present. */
function tally<K extends string>(keys: readonly K[], rows: { key: K; n: number }[]) {
  return Object.fromEntries(keys.map((k) => [k, rows.find((r) => r.key === k)?.n ?? 0])) as Record<
    K,
    number
  >;
}

/**
 * Admin overview (R-DSH-01). Course rows reuse the course analytics summary, so the figures
 * match the course page by construction.
 */
// ponytail: one analytics load per course (about 50 ms each, run concurrently); add a snapshot table if Sprint 9 load tests show it is slow.
export async function adminDashboard(db: Db): Promise<AdminDashboard> {
  const learnerRows = await db
    .select({ key: users.status, n: count() })
    .from(users)
    .where(eq(users.role, 'LEARNER'))
    .groupBy(users.status);
  const courseRows = await db
    .select({ key: courses.status, n: count() })
    .from(courses)
    .groupBy(courses.status);
  const enrolmentRows = await db
    .select({ key: enrolments.status, n: count() })
    .from(enrolments)
    .groupBy(enrolments.status);
  const certificateRows = await db
    .select({ key: certificates.status, n: count() })
    .from(certificates)
    .groupBy(certificates.status);
  const [grading] = await db
    .select({ n: count() })
    .from(attempts)
    .where(eq(attempts.status, 'PENDING_REVIEW'));
  const validPerCourse = await db
    .select({ courseId: enrolments.courseId, n: count() })
    .from(certificates)
    .innerJoin(enrolments, eq(enrolments.id, certificates.enrolmentId))
    .where(and(eq(certificates.status, 'ISSUED'), inArray(enrolments.status, [...CURRENT])))
    .groupBy(enrolments.courseId);
  const listed = await db
    .select({ id: courses.id })
    .from(courses)
    .where(inArray(courses.status, ['PUBLISHED', 'DEACTIVATED']))
    .orderBy(asc(courses.title), asc(courses.id));

  const learners = tally(['ACTIVE', 'INVITED', 'DEACTIVATED'], learnerRows);
  const courseCounts = tally(['DRAFT', 'PUBLISHED', 'DEACTIVATED'], courseRows);
  const enrolmentCounts = tally(['ACTIVE', 'COMPLETED', 'WITHDRAWN'], enrolmentRows);
  const certificateCounts = tally(['ISSUED', 'REVOKED'], certificateRows);

  // Concurrent; the connection pool caps how many run at once.
  const rows = await Promise.all(
    listed.map(async ({ id }) => {
      const { course, summary } = await coursePerformance(db, id, null);
      return {
        course,
        learners: summary.learners,
        averageProgress: summary.averageProgress,
        averagePre: summary.averagePre,
        averagePost: summary.averagePost,
        averageChange: summary.averageChange,
        postResults: summary.postResults,
        postPassed: summary.postPassed,
        certificates: validPerCourse.find((c) => c.courseId === id)?.n ?? 0,
      };
    }),
  );

  return {
    learners: {
      active: learners.ACTIVE,
      invited: learners.INVITED,
      deactivated: learners.DEACTIVATED,
    },
    courses: {
      draft: courseCounts.DRAFT,
      published: courseCounts.PUBLISHED,
      deactivated: courseCounts.DEACTIVATED,
    },
    enrolments: {
      current: enrolmentCounts.ACTIVE + enrolmentCounts.COMPLETED,
      withdrawn: enrolmentCounts.WITHDRAWN,
    },
    certificates: { issued: certificateCounts.ISSUED, revoked: certificateCounts.REVOKED },
    awaitingGrading: grading?.n ?? 0,
    rows,
  };
}
