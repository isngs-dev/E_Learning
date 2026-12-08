import {
  DEFAULT_POLICY,
  type AdminAttempt,
  type Answer,
  type AssessmentAttemptsResponse,
  type AssessmentPolicy,
  type GradeRequestSchema,
  type GradingQueueResponse,
  type LearnerAssessment,
  type LearnerAssessmentSummary,
  type Result,
} from '@elearning/contracts';
import { and, asc, count, desc, eq, inArray, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { Database, Db } from '../../db/client.ts';
import {
  assessmentItems,
  assessments,
  assessmentVersions,
  attemptGrants,
  attemptResults,
  attempts,
  courses,
  enrolments,
  fileObjects,
  learningResources,
  modules,
  resourceCompletions,
  responseGrades,
  responses,
  topics,
  users,
} from '../../db/schema/index.ts';
import { AppError, type FieldError } from '../../lib/errors.ts';
import { issueIfEligible } from '../certificates/service.ts';
import { recordAudit, type AuditContext } from '../audit/record.ts';
import type { Actor } from '../courses/service.ts';
import {
  answerProblem,
  assessmentRank,
  autoMarks,
  calculateResult,
  DEADLINE_GRACE_MS,
  deadlineFor,
  gating,
  isOverdue,
  RULE_VERSION,
  secondsLeft,
  toLearnerQuestion,
} from './rules.ts';

type Attempt = typeof attempts.$inferSelect;
type ResultRow = typeof attemptResults.$inferSelect;
export type GradeInput = z.infer<typeof GradeRequestSchema>['grades'][number];

const NOT_FOUND = new AppError(404, 'not-found', 'This item does not exist.');
const CLOSED = new AppError(
  409,
  'assessment-closed',
  'This assessment no longer takes answers for your enrolment.',
);
const SUBMITTED = new AppError(409, 'attempt-submitted', 'This attempt has been submitted.');
const TIME_UP = new AppError(409, 'time-up', 'Time is up. Your saved answers have been submitted.');

const iso = (d: Date | null) => d?.toISOString() ?? null;
const toResult = (r: ResultRow): Result => ({
  marks: r.rawMarks,
  maxMarks: r.maxMarks,
  percentage: r.percentage,
  passed: r.passed,
});
const allowedAttempts = (grants: number) => DEFAULT_POLICY.attemptsAllowed + grants;

// ---------------------------------------------------------------------------
// A learner's progress through one course: gating, attempts and results.
// ---------------------------------------------------------------------------

export interface ProgressAssessment {
  id: string;
  versionId: string;
  timeLimitMinutes: number | null;
  moduleTitle: string | null;
  attempts: Attempt[];
  allowed: number;
  summary: LearnerAssessmentSummary;
}

export interface CourseProgress {
  course: { id: string; title: string };
  /** Locked reason per live module, or null when open. */
  moduleLocks: Map<string, string | null>;
  /** Published assessments in course order. */
  assessments: ProgressAssessment[];
}

/** 404 unless the learner holds a current enrolment on a visible course (D-26). */
export async function courseProgress(
  db: Db,
  learnerId: string,
  courseId: string,
): Promise<CourseProgress> {
  const progress = (await coursesProgress(db, learnerId, [courseId])).get(courseId);
  if (progress === undefined) throw NOT_FOUND;
  return progress;
}

/**
 * The learner's progress through several courses, in a fixed number of queries. Courses
 * without a current enrolment on a visible course (D-26) are missing from the result.
 */
export async function coursesProgress(
  db: Db,
  learnerId: string,
  courseIds: string[],
): Promise<Map<string, CourseProgress>> {
  const byCourse = new Map<string, CourseProgress>();
  if (courseIds.length === 0) return byCourse;
  const enrolmentRows = await db
    .select({
      id: enrolments.id,
      courseId: enrolments.courseId,
      status: enrolments.status,
      courseStatus: courses.status,
      courseTitle: courses.title,
    })
    .from(enrolments)
    .innerJoin(courses, eq(courses.id, enrolments.courseId))
    .where(
      and(
        inArray(enrolments.courseId, courseIds),
        eq(enrolments.learnerId, learnerId),
        inArray(courses.status, ['PUBLISHED', 'DEACTIVATED']),
        inArray(enrolments.status, ['ACTIVE', 'COMPLETED']),
      ),
    );
  if (enrolmentRows.length === 0) return byCourse;
  const visible = enrolmentRows.map((e) => e.courseId);
  const enrolmentIds = enrolmentRows.map((e) => e.id);

  const moduleRows = await db
    .select({ id: modules.id, courseId: modules.courseId })
    .from(modules)
    .where(and(inArray(modules.courseId, visible), isNull(modules.archivedAt)));
  const published = await db
    .select({
      id: assessments.id,
      courseId: assessments.courseId,
      stage: assessments.stage,
      moduleId: assessments.moduleId,
      title: assessments.title,
      versionId: assessmentVersions.id,
      policy: assessmentVersions.policy,
      moduleTitle: modules.title,
      modulePosition: modules.position,
    })
    .from(assessments)
    .innerJoin(
      assessmentVersions,
      and(
        eq(assessmentVersions.assessmentId, assessments.id),
        eq(assessmentVersions.status, 'PUBLISHED'),
      ),
    )
    .leftJoin(modules, eq(modules.id, assessments.moduleId))
    // A course-level assessment has no module row, so its archived_at is null too.
    .where(
      and(
        inArray(assessments.courseId, visible),
        isNull(assessments.archivedAt),
        isNull(modules.archivedAt),
      ),
    );
  published.sort((a, b) => assessmentRank(a) - assessmentRank(b));

  // Required lessons per module, and which ones each enrolment has marked complete (D-13).
  const required = await db
    .select({ id: learningResources.id, moduleId: modules.id })
    .from(learningResources)
    .innerJoin(fileObjects, eq(fileObjects.id, learningResources.fileObjectId))
    .innerJoin(topics, eq(topics.id, learningResources.topicId))
    .innerJoin(modules, eq(modules.id, topics.moduleId))
    .where(
      and(
        inArray(modules.courseId, visible),
        eq(learningResources.isRequired, true),
        eq(fileObjects.status, 'AVAILABLE'),
        isNull(learningResources.archivedAt),
        isNull(topics.archivedAt),
        isNull(modules.archivedAt),
      ),
    );
  const completionRows = await db
    .select({
      enrolmentId: resourceCompletions.enrolmentId,
      resourceId: resourceCompletions.resourceId,
    })
    .from(resourceCompletions)
    .where(inArray(resourceCompletions.enrolmentId, enrolmentIds));
  const completed = new Set(completionRows.map((c) => `${c.enrolmentId}:${c.resourceId}`));

  const attemptRows = await db
    .select()
    .from(attempts)
    .where(inArray(attempts.enrolmentId, enrolmentIds))
    .orderBy(asc(attempts.attemptNo));
  const grantRows = await db
    .select({
      enrolmentId: attemptGrants.enrolmentId,
      assessmentId: attemptGrants.assessmentId,
      n: count(),
    })
    .from(attemptGrants)
    .where(inArray(attemptGrants.enrolmentId, enrolmentIds))
    .groupBy(attemptGrants.enrolmentId, attemptGrants.assessmentId);
  const resultRows =
    attemptRows.length === 0
      ? []
      : await db
          .select()
          .from(attemptResults)
          .where(
            inArray(
              attemptResults.attemptId,
              attemptRows.map((a) => a.id),
            ),
          );

  for (const enrolment of enrolmentRows) {
    const ofCourse = published.filter((a) => a.courseId === enrolment.courseId);
    const ownAttempts = attemptRows.filter((a) => a.enrolmentId === enrolment.id);
    const gates = gating({
      moduleIds: moduleRows.filter((m) => m.courseId === enrolment.courseId).map((m) => m.id),
      assessments: ofCourse,
      submitted: new Set(
        ownAttempts.filter((a) => a.status !== 'IN_PROGRESS').map((a) => a.assessmentId),
      ),
      unfinished: new Set(
        required.filter((r) => !completed.has(`${enrolment.id}:${r.id}`)).map((r) => r.moduleId),
      ),
    });
    const open = enrolment.courseStatus === 'PUBLISHED' && enrolment.status === 'ACTIVE';

    byCourse.set(enrolment.courseId, {
      course: { id: enrolment.courseId, title: enrolment.courseTitle },
      moduleLocks: gates.modules,
      assessments: ofCourse.map((a) => {
        const mine = ownAttempts.filter((x) => x.assessmentId === a.id);
        const allowed = allowedAttempts(
          grantRows.find((g) => g.enrolmentId === enrolment.id && g.assessmentId === a.id)?.n ?? 0,
        );
        const lockedReason = gates.assessments.get(a.id) ?? null;
        const latest = mine.filter((x) => x.status !== 'IN_PROGRESS').at(-1);
        const result = resultRows.find((r) => r.attemptId === latest?.id);
        const state = !open
          ? 'CLOSED'
          : mine.some((x) => x.status === 'IN_PROGRESS')
            ? 'IN_PROGRESS'
            : lockedReason !== null
              ? 'LOCKED'
              : mine.length < allowed
                ? 'AVAILABLE'
                : 'DONE';
        return {
          id: a.id,
          versionId: a.versionId,
          timeLimitMinutes: a.policy.timeLimitMinutes,
          moduleTitle: a.moduleTitle,
          attempts: mine,
          allowed,
          summary: {
            id: a.id,
            stage: a.stage,
            moduleId: a.moduleId,
            title: a.title,
            state,
            lockedReason: state === 'LOCKED' ? lockedReason : null,
            latest:
              latest === undefined
                ? null
                : {
                    id: latest.id,
                    attemptNo: latest.attemptNo,
                    status: latest.status,
                    submittedAt: iso(latest.submittedAt),
                    // Learners see a result only once it is released (D-04).
                    result:
                      result === undefined || result.releasedAt === null ? null : toResult(result),
                  },
          },
        };
      }),
    });
  }
  return byCourse;
}

async function courseOf(db: Db, assessmentId: string) {
  const [row] = await db
    .select({ courseId: assessments.courseId })
    .from(assessments)
    .where(eq(assessments.id, assessmentId));
  if (row === undefined) throw NOT_FOUND;
  return row.courseId;
}

export async function getLearnerAssessment(
  db: Db,
  learnerId: string,
  assessmentId: string,
): Promise<LearnerAssessment> {
  const progress = await courseProgress(db, learnerId, await courseOf(db, assessmentId));
  const a = progress.assessments.find((x) => x.id === assessmentId);
  if (a === undefined) throw NOT_FOUND;

  const inProgress =
    a.summary.state === 'IN_PROGRESS'
      ? a.attempts.find((x) => x.status === 'IN_PROGRESS')
      : undefined;
  const versionId = inProgress?.assessmentVersionId ?? a.versionId;
  const [version] = await db
    .select({ policy: assessmentVersions.policy })
    .from(assessmentVersions)
    .where(eq(assessmentVersions.id, versionId));
  const items = await db
    .select({
      id: assessmentItems.id,
      position: assessmentItems.position,
      marks: assessmentItems.marks,
      content: assessmentItems.content,
    })
    .from(assessmentItems)
    .where(eq(assessmentItems.assessmentVersionId, versionId))
    .orderBy(asc(assessmentItems.position));
  const saved =
    inProgress === undefined
      ? []
      : await db
          .select({ itemId: responses.assessmentItemId, answer: responses.answer })
          .from(responses)
          .where(eq(responses.attemptId, inProgress.id));

  return {
    ...a.summary,
    courseId: progress.course.id,
    courseTitle: progress.course.title,
    moduleTitle: a.moduleTitle,
    questionCount: items.length,
    totalMarks: items.reduce((sum, i) => sum + i.marks, 0),
    attemptsAllowed: a.allowed,
    attemptsUsed: a.attempts.length,
    timeLimitMinutes: version?.policy.timeLimitMinutes ?? null,
    attempt:
      inProgress === undefined
        ? null
        : {
            id: inProgress.id,
            attemptNo: inProgress.attemptNo,
            deadlineAt: iso(inProgress.deadlineAt),
            secondsLeft: secondsLeft(inProgress.deadlineAt, new Date()),
            // Questions only, never correct flags, answers or rubrics (R-ASM-07).
            items: items.map((i) => ({
              id: i.id,
              position: i.position,
              marks: i.marks,
              question: toLearnerQuestion(i.content),
              answer: saved.find((s) => s.itemId === i.id)?.answer ?? null,
            })),
          },
  };
}

// ---------------------------------------------------------------------------
// Learner: start, answer, submit
// ---------------------------------------------------------------------------

/** Starts an attempt, or returns the one in progress. */
export async function startAttempt(database: Database, actor: Actor, assessmentId: string) {
  const learnerId = actor.actorUserId;
  // A timed attempt that ran out is submitted first, so it cannot be "continued".
  await expireOverdue(database, learnerId);
  return database.transaction(async ({ db }) => {
    const courseId = await courseOf(db, assessmentId);
    // Serialises starts per enrolment so two requests cannot create two attempts.
    const [enrolment] = await db
      .select({ id: enrolments.id })
      .from(enrolments)
      .where(and(eq(enrolments.courseId, courseId), eq(enrolments.learnerId, learnerId)))
      .for('update');
    const progress = await courseProgress(db, learnerId, courseId);
    const a = progress.assessments.find((x) => x.id === assessmentId);
    if (a === undefined) throw NOT_FOUND;

    switch (a.summary.state) {
      case 'CLOSED':
        throw CLOSED;
      case 'LOCKED':
        throw new AppError(409, 'assessment-locked', a.summary.lockedReason ?? 'Locked.');
      case 'DONE':
        throw new AppError(
          409,
          'no-attempts-left',
          'You have used every attempt allowed for this assessment.',
        );
      case 'AVAILABLE': {
        if (enrolment === undefined) throw NOT_FOUND;
        const [attempt] = await db
          .insert(attempts)
          .values({
            assessmentId,
            assessmentVersionId: a.versionId,
            enrolmentId: enrolment.id,
            learnerId,
            attemptNo: a.attempts.length + 1,
            deadlineAt: deadlineFor(new Date(), a.timeLimitMinutes),
          })
          .returning();
        if (attempt === undefined) throw new Error('insert failed');
        await recordAudit(db, actor, {
          action: 'attempt.started',
          entityType: 'attempt',
          entityId: attempt.id,
          metadata: { assessmentId, attemptNo: attempt.attemptNo },
        });
        break;
      }
      case 'IN_PROGRESS':
        break;
    }
    return getLearnerAssessment(db, learnerId, assessmentId);
  });
}

/** The learner's own attempt, locked. Another learner's attempt is 404. */
async function lockOwnAttempt(db: Db, learnerId: string, attemptId: string) {
  const [attempt] = await db
    .select()
    .from(attempts)
    .where(and(eq(attempts.id, attemptId), eq(attempts.learnerId, learnerId)))
    .for('update');
  if (attempt === undefined) throw NOT_FOUND;
  return attempt;
}

/** Answers are taken only on an active enrolment, a published course and a live assessment. */
async function requireOpen(db: Db, attempt: Attempt) {
  const [row] = await db
    .select({ id: attempts.id })
    .from(attempts)
    .innerJoin(enrolments, eq(enrolments.id, attempts.enrolmentId))
    .innerJoin(courses, eq(courses.id, enrolments.courseId))
    .innerJoin(assessments, eq(assessments.id, attempts.assessmentId))
    .leftJoin(modules, eq(modules.id, assessments.moduleId))
    .where(
      and(
        eq(attempts.id, attempt.id),
        eq(enrolments.status, 'ACTIVE'),
        eq(courses.status, 'PUBLISHED'),
        isNull(assessments.archivedAt),
        isNull(modules.archivedAt),
      ),
    );
  if (row === undefined) throw CLOSED;
}

export async function saveResponse(
  database: Database,
  learnerId: string,
  attemptId: string,
  itemId: string,
  answer: Answer | null,
) {
  const saved = await database.transaction(async ({ db }) => {
    const attempt = await lockOwnAttempt(db, learnerId, attemptId);
    if (attempt.status !== 'IN_PROGRESS') throw SUBMITTED;
    if (isOverdue(attempt.deadlineAt, new Date())) {
      // Commit the automatic submission, then tell the learner.
      await expireAttempt(db, attempt);
      return null;
    }
    await requireOpen(db, attempt);
    const [item] = await db
      .select({ content: assessmentItems.content })
      .from(assessmentItems)
      .where(
        and(
          eq(assessmentItems.id, itemId),
          eq(assessmentItems.assessmentVersionId, attempt.assessmentVersionId),
        ),
      );
    if (item === undefined) throw NOT_FOUND;
    const problem = answer === null ? null : answerProblem(item.content, answer);
    if (problem !== null) {
      throw new AppError(422, 'invalid-answer', problem, [{ path: '/answer', message: problem }]);
    }
    const [saved] = await db
      .insert(responses)
      .values({ attemptId, assessmentItemId: itemId, answer })
      .onConflictDoUpdate({
        target: [responses.attemptId, responses.assessmentItemId],
        set: { answer, savedAt: sql`now()` },
      })
      .returning({ savedAt: responses.savedAt });
    if (saved === undefined) throw new Error('upsert failed');
    return { savedAt: saved.savedAt.toISOString() };
  });
  if (saved === null) throw TIME_UP;
  return saved;
}

/** Calculates and stores the result of a fully graded attempt, and marks it GRADED. */
async function finishGrading(db: Db, attempt: Attempt) {
  const [version] = await db
    .select({ passMark: assessmentVersions.passMarkPercent, policy: assessmentVersions.policy })
    .from(assessmentVersions)
    .where(eq(assessmentVersions.id, attempt.assessmentVersionId));
  const [totals] = await db
    .select({
      marks: sql<number>`coalesce(sum(${responseGrades.awardedMarks}), 0)::int`,
      max: sql<number>`coalesce(sum(${responseGrades.maxMarks}), 0)::int`,
    })
    .from(responseGrades)
    .innerJoin(responses, eq(responses.id, responseGrades.responseId))
    .where(eq(responses.attemptId, attempt.id));
  if (version === undefined || version.passMark === null || totals === undefined) {
    throw new Error('a published version has a pass mark');
  }
  const result = calculateResult(totals.marks, totals.max, version.passMark);
  const policy: AssessmentPolicy = version.policy;
  await db.insert(attemptResults).values({
    attemptId: attempt.id,
    rawMarks: result.marks,
    maxMarks: result.maxMarks,
    percentage: result.percentage,
    passed: result.passed,
    ruleVersion: RULE_VERSION,
    releasedAt: policy.resultRelease === 'AFTER_GRADING' ? new Date() : null,
  });
  await db.update(attempts).set({ status: 'GRADED' }).where(eq(attempts.id, attempt.id));
  await issueIfEligible(db, attempt.enrolmentId);
}

/**
 * Grades what was saved and moves the attempt out of IN_PROGRESS: unanswered questions get
 * an empty response, automatic formats are marked, and the result is calculated when
 * nothing is left for an Admin. The attempt row must already be locked.
 */
async function finalize(db: Db, attempt: Attempt, submittedAt: Date) {
  const items = await db
    .select({
      id: assessmentItems.id,
      marks: assessmentItems.marks,
      content: assessmentItems.content,
    })
    .from(assessmentItems)
    .where(eq(assessmentItems.assessmentVersionId, attempt.assessmentVersionId));
  const saved = await db.select().from(responses).where(eq(responses.attemptId, attempt.id));
  const missing = items.filter((i) => !saved.some((r) => r.assessmentItemId === i.id));
  if (missing.length > 0) {
    saved.push(
      ...(await db
        .insert(responses)
        .values(
          missing.map((i) => ({ attemptId: attempt.id, assessmentItemId: i.id, answer: null })),
        )
        .returning()),
    );
  }

  let pending = 0;
  const grades = [];
  for (const item of items) {
    const response = saved.find((r) => r.assessmentItemId === item.id);
    if (response === undefined) throw new Error('every question has a response');
    const marks = autoMarks(item.content, response.answer, item.marks);
    if (marks === null) pending += 1;
    else {
      grades.push({
        responseId: response.id,
        method: 'AUTO' as const,
        awardedMarks: marks,
        maxMarks: item.marks,
        ruleVersion: RULE_VERSION,
      });
    }
  }
  if (grades.length > 0) await db.insert(responseGrades).values(grades);
  await db
    .update(attempts)
    .set({ status: 'PENDING_REVIEW', submittedAt })
    .where(eq(attempts.id, attempt.id));
  if (pending === 0) await finishGrading(db, attempt);
  return pending;
}

const SYSTEM: AuditContext = { actorUserId: null, requestId: null, ipAddress: null };

/** Submits a timed attempt whose time ran out, as of its deadline. Row already locked. */
async function expireAttempt(db: Db, attempt: Attempt) {
  if (attempt.deadlineAt === null) throw new Error('only timed attempts expire');
  const pending = await finalize(db, attempt, attempt.deadlineAt);
  await recordAudit(db, SYSTEM, {
    action: 'attempt.expired',
    entityType: 'attempt',
    entityId: attempt.id,
    metadata: { assessmentId: attempt.assessmentId, attemptNo: attempt.attemptNo, pending },
  });
}

/**
 * Submits every timed attempt past its deadline and grace period, optionally for one
 * learner. Run by the worker every minute, and before a learner's pages load so they never
 * see an attempt that has run out. Each attempt is its own transaction.
 */
export async function expireOverdue(database: Database, learnerId?: string): Promise<number> {
  const cutoff = new Date(Date.now() - DEADLINE_GRACE_MS);
  // ponytail: 500 per run; the next run takes the rest.
  const due = await database.db
    .select({ id: attempts.id })
    .from(attempts)
    .where(
      and(
        eq(attempts.status, 'IN_PROGRESS'),
        isNotNull(attempts.deadlineAt),
        lt(attempts.deadlineAt, cutoff),
        ...(learnerId === undefined ? [] : [eq(attempts.learnerId, learnerId)]),
      ),
    )
    .limit(500);
  let expired = 0;
  for (const { id } of due) {
    await database.transaction(async ({ db }) => {
      const attempt = await lockAttempt(db, id);
      // Another request may have submitted it meanwhile.
      if (attempt.status === 'IN_PROGRESS' && isOverdue(attempt.deadlineAt, new Date())) {
        await expireAttempt(db, attempt);
        expired += 1;
      }
    });
  }
  return expired;
}

/**
 * Submits every attempt still in progress on an assessment an Admin is deleting (D-50),
 * with the answers saved so far: as of its deadline when that has passed, otherwise now.
 * Runs in the caller's transaction. Returns how many were submitted.
 */
export async function closeOpenAttempts(db: Db, actor: Actor, assessmentId: string) {
  const open = await db
    .select()
    .from(attempts)
    .where(and(eq(attempts.assessmentId, assessmentId), eq(attempts.status, 'IN_PROGRESS')))
    .orderBy(asc(attempts.id))
    .for('update');
  const now = new Date();
  for (const attempt of open) {
    const at = isOverdue(attempt.deadlineAt, now) ? (attempt.deadlineAt ?? now) : now;
    const pending = await finalize(db, attempt, at);
    await recordAudit(db, actor, {
      action: 'attempt.closed',
      entityType: 'attempt',
      entityId: attempt.id,
      metadata: {
        assessmentId,
        attemptNo: attempt.attemptNo,
        pending,
        reason: 'assessment-deleted',
      },
    });
  }
  return open.length;
}

/** Submits once. Repeating a submission returns the same state and changes nothing. */
export async function submitAttempt(database: Database, actor: Actor, attemptId: string) {
  const learnerId = actor.actorUserId;
  return database.transaction(async ({ db }) => {
    const attempt = await lockOwnAttempt(db, learnerId, attemptId);
    if (attempt.status === 'IN_PROGRESS') {
      if (isOverdue(attempt.deadlineAt, new Date())) {
        await expireAttempt(db, attempt);
      } else {
        await requireOpen(db, attempt);
        const pending = await finalize(db, attempt, new Date());
        await recordAudit(db, actor, {
          action: 'attempt.submitted',
          entityType: 'attempt',
          entityId: attempt.id,
          metadata: { assessmentId: attempt.assessmentId, attemptNo: attempt.attemptNo, pending },
        });
      }
    }
    return getLearnerAssessment(db, learnerId, attempt.assessmentId);
  });
}

// ---------------------------------------------------------------------------
// Admin: grading queue, review, release, attempts per assessment, grants
// ---------------------------------------------------------------------------

const person = { id: users.id, name: users.name, email: users.email };

// ponytail: unpaginated; add paging when the queue regularly passes a few hundred.
export async function gradingQueue(db: Db): Promise<GradingQueueResponse> {
  const rows = await db
    .select({
      attemptId: attempts.id,
      learner: person,
      courseTitle: courses.title,
      assessmentId: assessments.id,
      assessmentTitle: assessments.title,
      versionNo: assessmentVersions.versionNo,
      submittedAt: attempts.submittedAt,
    })
    .from(attempts)
    .innerJoin(users, eq(users.id, attempts.learnerId))
    .innerJoin(assessments, eq(assessments.id, attempts.assessmentId))
    .innerJoin(courses, eq(courses.id, assessments.courseId))
    .innerJoin(assessmentVersions, eq(assessmentVersions.id, attempts.assessmentVersionId))
    .where(eq(attempts.status, 'PENDING_REVIEW'))
    .orderBy(asc(attempts.submittedAt), asc(attempts.id));
  return {
    items: rows.map((r) => ({ ...r, submittedAt: r.submittedAt?.toISOString() ?? '' })),
  };
}

export async function getAdminAttempt(db: Db, attemptId: string): Promise<AdminAttempt> {
  const [row] = await db
    .select({
      attempt: attempts,
      learner: person,
      assessmentTitle: assessments.title,
      courseId: courses.id,
      courseTitle: courses.title,
      versionNo: assessmentVersions.versionNo,
      passMark: assessmentVersions.passMarkPercent,
      policy: assessmentVersions.policy,
    })
    .from(attempts)
    .innerJoin(users, eq(users.id, attempts.learnerId))
    .innerJoin(assessments, eq(assessments.id, attempts.assessmentId))
    .innerJoin(courses, eq(courses.id, assessments.courseId))
    .innerJoin(assessmentVersions, eq(assessmentVersions.id, attempts.assessmentVersionId))
    .where(eq(attempts.id, attemptId));
  if (row === undefined) throw NOT_FOUND;
  const { attempt } = row;

  const items = await db
    .select()
    .from(assessmentItems)
    .where(eq(assessmentItems.assessmentVersionId, attempt.assessmentVersionId))
    .orderBy(asc(assessmentItems.position));
  const answered = await db
    .select({
      itemId: responses.assessmentItemId,
      answer: responses.answer,
      grade: {
        method: responseGrades.method,
        awardedMarks: responseGrades.awardedMarks,
        comment: responseGrades.comment,
        gradedAt: responseGrades.gradedAt,
      },
      graderName: users.name,
    })
    .from(responses)
    .leftJoin(responseGrades, eq(responseGrades.responseId, responses.id))
    .leftJoin(users, eq(users.id, responseGrades.graderId))
    .where(eq(responses.attemptId, attempt.id));
  const [result] = await db
    .select()
    .from(attemptResults)
    .where(eq(attemptResults.attemptId, attempt.id));

  return {
    id: attempt.id,
    attemptNo: attempt.attemptNo,
    status: attempt.status,
    learner: row.learner,
    assessment: {
      id: attempt.assessmentId,
      title: row.assessmentTitle,
      courseId: row.courseId,
      courseTitle: row.courseTitle,
    },
    versionNo: row.versionNo,
    passMarkPercent: row.passMark ?? 0,
    timeLimitMinutes: row.policy.timeLimitMinutes,
    submittedAt: iso(attempt.submittedAt),
    timedOut:
      attempt.deadlineAt !== null &&
      attempt.submittedAt !== null &&
      attempt.submittedAt >= attempt.deadlineAt,
    result:
      result === undefined ? null : { ...toResult(result), releasedAt: iso(result.releasedAt) },
    items: items.map((i) => {
      const r = answered.find((a) => a.itemId === i.id);
      const grade = r?.grade ?? null;
      return {
        id: i.id,
        position: i.position,
        marks: i.marks,
        question: i.content,
        answer: r?.answer ?? null,
        grade:
          grade === null
            ? null
            : {
                ...grade,
                gradedAt: grade.gradedAt.toISOString(),
                graderName: r?.graderName ?? null,
              },
      };
    }),
  };
}

async function lockAttempt(db: Db, attemptId: string) {
  const [attempt] = await db
    .select()
    .from(attempts)
    .where(eq(attempts.id, attemptId))
    .for('update');
  if (attempt === undefined) throw NOT_FOUND;
  return attempt;
}

/** Grades descriptive answers. When every answer is graded the result is calculated. */
export async function gradeAttempt(
  database: Database,
  actor: Actor,
  attemptId: string,
  grades: GradeInput[],
) {
  return database.transaction(async ({ db }) => {
    const attempt = await lockAttempt(db, attemptId);
    if (attempt.status !== 'PENDING_REVIEW') {
      throw new AppError(409, 'not-pending-review', 'This attempt is not waiting for grading.');
    }
    const rows = await db
      .select({
        responseId: responses.id,
        itemId: responses.assessmentItemId,
        marks: assessmentItems.marks,
        gradeId: responseGrades.id,
      })
      .from(responses)
      .innerJoin(assessmentItems, eq(assessmentItems.id, responses.assessmentItemId))
      .leftJoin(responseGrades, eq(responseGrades.responseId, responses.id))
      .where(eq(responses.attemptId, attempt.id));

    const errors: FieldError[] = [];
    const seen = new Set<string>();
    grades.forEach((g, i) => {
      const row = rows.find((r) => r.itemId === g.itemId);
      if (row === undefined || seen.has(g.itemId)) {
        errors.push({ path: `/grades/${String(i)}/itemId`, message: 'Grade each question once.' });
      } else if (row.gradeId !== null) {
        errors.push({ path: `/grades/${String(i)}/itemId`, message: 'Already graded.' });
      } else if (g.awardedMarks > row.marks) {
        errors.push({
          path: `/grades/${String(i)}/awardedMarks`,
          message: `Use at most ${String(row.marks)}`,
        });
      }
      seen.add(g.itemId);
    });
    if (errors.length > 0) {
      throw new AppError(422, 'invalid-grades', 'Some grades can’t be saved.', errors);
    }

    await db.insert(responseGrades).values(
      grades.map((g) => {
        const row = rows.find((r) => r.itemId === g.itemId);
        if (row === undefined) throw new Error('checked above');
        return {
          responseId: row.responseId,
          method: 'MANUAL' as const,
          awardedMarks: g.awardedMarks,
          maxMarks: row.marks,
          graderId: actor.actorUserId,
          comment: g.comment,
          ruleVersion: RULE_VERSION,
        };
      }),
    );
    const complete = rows.filter((r) => r.gradeId === null).length === grades.length;
    if (complete) await finishGrading(db, attempt);
    await recordAudit(db, actor, {
      action: 'attempt.graded',
      entityType: 'attempt',
      entityId: attempt.id,
      metadata: { assessmentId: attempt.assessmentId, graded: grades.length, complete },
    });
    return getAdminAttempt(db, attempt.id);
  });
}

/** A written answer still waiting for marks, with what the AI needs to mark it (D-49). */
export interface WrittenAnswer {
  itemId: string;
  question: string;
  rubric: string;
  answer: string;
  maxMarks: number;
}

/** The ungraded written answers of an attempt waiting for grading; empty otherwise. */
export async function ungradedWrittenAnswers(db: Db, attemptId: string): Promise<WrittenAnswer[]> {
  const rows = await db
    .select({
      itemId: responses.assessmentItemId,
      answer: responses.answer,
      content: assessmentItems.content,
      marks: assessmentItems.marks,
    })
    .from(responses)
    .innerJoin(attempts, eq(attempts.id, responses.attemptId))
    .innerJoin(assessmentItems, eq(assessmentItems.id, responses.assessmentItemId))
    .leftJoin(responseGrades, eq(responseGrades.responseId, responses.id))
    .where(
      and(
        eq(responses.attemptId, attemptId),
        eq(attempts.status, 'PENDING_REVIEW'),
        isNull(responseGrades.id),
      ),
    );
  return rows.flatMap((r): WrittenAnswer[] =>
    r.content.type === 'DESCRIPTIVE'
      ? [
          {
            itemId: r.itemId,
            question: r.content.stem,
            rubric: r.content.rubric,
            answer: r.answer?.type === 'DESCRIPTIVE' ? r.answer.text : '',
            maxMarks: r.marks,
          },
        ]
      : [],
  );
}

/**
 * Stores the AI's marks for every remaining written answer and finishes the attempt, so the
 * result is calculated and released like a manual grade (D-49). Returns false, changing
 * nothing, if the attempt was graded meanwhile or the marks do not cover exactly what is left.
 */
export async function applyAiGrades(
  database: Database,
  attemptId: string,
  grades: GradeInput[],
): Promise<boolean> {
  return database.transaction(async ({ db }) => {
    const attempt = await lockAttempt(db, attemptId);
    if (attempt.status !== 'PENDING_REVIEW') return false;
    const left = await db
      .select({
        responseId: responses.id,
        itemId: responses.assessmentItemId,
        marks: assessmentItems.marks,
      })
      .from(responses)
      .innerJoin(assessmentItems, eq(assessmentItems.id, responses.assessmentItemId))
      .leftJoin(responseGrades, eq(responseGrades.responseId, responses.id))
      .where(and(eq(responses.attemptId, attempt.id), isNull(responseGrades.id)));
    const fits =
      left.length === grades.length &&
      grades.every((g) => {
        const row = left.find((r) => r.itemId === g.itemId);
        return (
          row !== undefined &&
          Number.isInteger(g.awardedMarks) &&
          g.awardedMarks >= 0 &&
          g.awardedMarks <= row.marks
        );
      });
    if (!fits) return false;
    await db.insert(responseGrades).values(
      grades.map((g) => {
        const row = left.find((r) => r.itemId === g.itemId);
        if (row === undefined) throw new Error('checked above');
        return {
          responseId: row.responseId,
          method: 'AI' as const,
          awardedMarks: g.awardedMarks,
          maxMarks: row.marks,
          graderId: null,
          comment: g.comment,
          ruleVersion: RULE_VERSION,
        };
      }),
    );
    await finishGrading(db, attempt);
    await recordAudit(
      db,
      { actorUserId: null, requestId: 'ai-grading', ipAddress: null },
      {
        action: 'attempt.ai_graded',
        entityType: 'attempt',
        entityId: attempt.id,
        metadata: { assessmentId: attempt.assessmentId, graded: grades.length },
      },
    );
    return true;
  });
}

/** Shows a held result to the learner (versions with HELD_UNTIL_RELEASED). Idempotent. */
export async function releaseResult(database: Database, actor: Actor, attemptId: string) {
  return database.transaction(async ({ db }) => {
    const attempt = await lockAttempt(db, attemptId);
    const [result] = await db
      .select()
      .from(attemptResults)
      .where(eq(attemptResults.attemptId, attempt.id));
    if (result === undefined) {
      throw new AppError(409, 'not-graded', 'This attempt has no result yet.');
    }
    if (result.releasedAt === null) {
      await db
        .update(attemptResults)
        .set({ releasedAt: new Date() })
        .where(eq(attemptResults.id, result.id));
      await issueIfEligible(db, attempt.enrolmentId);
      await recordAudit(db, actor, {
        action: 'attempt.result-released',
        entityType: 'attempt',
        entityId: attempt.id,
        metadata: { assessmentId: attempt.assessmentId },
      });
    }
    return getAdminAttempt(db, attempt.id);
  });
}

export async function listAssessmentAttempts(
  db: Db,
  assessmentId: string,
): Promise<AssessmentAttemptsResponse> {
  await courseOf(db, assessmentId);
  const rows = await db
    .select({
      attempt: attempts,
      learner: person,
      enrolmentStatus: enrolments.status,
      versionNo: assessmentVersions.versionNo,
      result: attemptResults,
    })
    .from(attempts)
    .innerJoin(users, eq(users.id, attempts.learnerId))
    .innerJoin(enrolments, eq(enrolments.id, attempts.enrolmentId))
    .innerJoin(assessmentVersions, eq(assessmentVersions.id, attempts.assessmentVersionId))
    .leftJoin(attemptResults, eq(attemptResults.attemptId, attempts.id))
    .where(eq(attempts.assessmentId, assessmentId))
    .orderBy(asc(users.name), asc(users.id), desc(attempts.attemptNo));
  const grants = await db
    .select({ enrolmentId: attemptGrants.enrolmentId, n: count() })
    .from(attemptGrants)
    .where(eq(attemptGrants.assessmentId, assessmentId))
    .groupBy(attemptGrants.enrolmentId);

  return {
    items: rows.map(({ attempt, learner, enrolmentStatus, versionNo, result }) => {
      const used = rows.filter((r) => r.attempt.enrolmentId === attempt.enrolmentId);
      const allowed = allowedAttempts(
        grants.find((g) => g.enrolmentId === attempt.enrolmentId)?.n ?? 0,
      );
      return {
        id: attempt.id,
        attemptNo: attempt.attemptNo,
        learner,
        enrolmentId: attempt.enrolmentId,
        versionNo,
        status: attempt.status,
        submittedAt: iso(attempt.submittedAt),
        result:
          result === null ? null : { ...toResult(result), releasedAt: iso(result.releasedAt) },
        canGrantAttempt:
          enrolmentStatus === 'ACTIVE' &&
          attempt.status !== 'IN_PROGRESS' &&
          attempt.attemptNo === used.length &&
          used.length >= allowed,
      };
    }),
  };
}

/** Allows one more attempt for a learner who has used every attempt (D-02). */
export async function grantAttempt(
  database: Database,
  actor: Actor,
  assessmentId: string,
  enrolmentId: string,
) {
  return database.transaction(async ({ db }) => {
    const courseId = await courseOf(db, assessmentId);
    const [enrolment] = await db
      .select()
      .from(enrolments)
      .where(and(eq(enrolments.id, enrolmentId), eq(enrolments.courseId, courseId)))
      .for('update');
    if (enrolment === undefined) throw NOT_FOUND;
    if (enrolment.status !== 'ACTIVE') {
      throw new AppError(
        409,
        'enrolment-not-active',
        'Only a learner with an active enrolment can be allowed another attempt.',
      );
    }
    const mine = await db
      .select({ status: attempts.status })
      .from(attempts)
      .where(and(eq(attempts.enrolmentId, enrolmentId), eq(attempts.assessmentId, assessmentId)));
    const [granted] = await db
      .select({ n: count() })
      .from(attemptGrants)
      .where(
        and(
          eq(attemptGrants.enrolmentId, enrolmentId),
          eq(attemptGrants.assessmentId, assessmentId),
        ),
      );
    if (
      mine.some((a) => a.status === 'IN_PROGRESS') ||
      mine.length < allowedAttempts(granted?.n ?? 0)
    ) {
      throw new AppError(409, 'attempt-available', 'This learner can still take the assessment.');
    }
    await db
      .insert(attemptGrants)
      .values({ enrolmentId, assessmentId, grantedBy: actor.actorUserId });
    await recordAudit(db, actor, {
      action: 'attempt.granted',
      entityType: 'assessment',
      entityId: assessmentId,
      metadata: { courseId, enrolmentId, learnerId: enrolment.learnerId },
    });
    return listAssessmentAttempts(db, assessmentId);
  });
}
