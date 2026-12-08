import type {
  AiAnalysesResponse,
  AiAnalysis,
  AiInsight,
  LearnerInsight,
  NextCourse,
} from '@elearning/contracts';
import { and, asc, desc, eq, gte, inArray, isNull, lt, notExists, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Logger } from 'pino';
import type { Database, Db } from '../../db/client.ts';
import {
  aiAnalyses,
  aiGradings,
  assessmentItemObjectives,
  assessments,
  attemptResults,
  attempts,
  courses,
  enrolments,
  learningObjectives,
  modules,
  type StoredInsight,
  users,
} from '../../db/schema/index.ts';
import type { JobQueue } from '../../jobs/queue.ts';
import { type AiAnalyseJob, QUEUES } from '../../jobs/queues.ts';
import { AppError } from '../../lib/errors.ts';
import { isUniqueViolation } from '../../lib/sql.ts';
import { applyAiGrades, getAdminAttempt, ungradedWrittenAnswers } from '../attempts/service.ts';
import { recordAudit } from '../audit/record.ts';
import type { Actor } from '../courses/service.ts';
import { enrolmentPerformance } from '../performance/service.ts';
import type { AiProvider } from './provider.ts';
import {
  type AnalysisInput,
  type AnalysisQuestion,
  CATALOGUE_LIMIT,
  type CatalogueEntry,
  costMicroUsd,
  GRADING_PROMPT_VERSION,
  GRADING_SYSTEM_PROMPT,
  inputHash,
  keepKnownCourses,
  markingPrompt,
  monthStart,
  PROMPT_VERSION,
  SYSTEM_PROMPT,
  toCatalogueEntry,
  toInput,
  toMarkingInput,
  toQuestion,
  usd,
  userPrompt,
  withinBudget,
} from './rules.ts';

/** Per environment, from configuration. */
export interface AiSettings {
  enabled: boolean;
  monthlyBudgetUsd: number;
}

const NOT_FOUND = new AppError(404, 'not-found', 'This item does not exist.');
const DISABLED = new AppError(
  409,
  'ai-disabled',
  'AI analysis is switched off for this environment.',
);
const NOTHING = new AppError(
  409,
  'nothing-to-analyse',
  'This learner has no graded results to analyse yet.',
);
const BUDGET = new AppError(
  409,
  'ai-budget-reached',
  'This month’s AI budget is used up. Analyses can be requested again next month.',
);
const PENDING = new AppError(
  409,
  'ai-analysis-pending',
  'An analysis for this learner is already being prepared.',
);
const NOT_REVIEWABLE = new AppError(
  409,
  'not-reviewable',
  'Only an analysis waiting for review can be approved or rejected.',
);

/** A request whose job was lost (worker stopped) stops blocking new ones after this long. */
const STALE_MS = 15 * 60_000;

/** Insights stored before course suggestions existed read as having none. */
const withCourses = (insight: StoredInsight): AiInsight => ({
  ...insight,
  nextCourses: insight.nextCourses ?? [],
});

/** Analyses and AI marking share one monthly budget. */
async function spentThisMonth(db: Db): Promise<number> {
  const since = monthStart(new Date());
  const [analysed] = await db
    .select({ spent: sql<string>`coalesce(sum(${aiAnalyses.costMicroUsd}), 0)` })
    .from(aiAnalyses)
    .where(gte(aiAnalyses.requestedAt, since));
  const [marked] = await db
    .select({ spent: sql<string>`coalesce(sum(${aiGradings.costMicroUsd}), 0)` })
    .from(aiGradings)
    .where(gte(aiGradings.startedAt, since));
  return Number(analysed?.spent ?? 0) + Number(marked?.spent ?? 0);
}

const requester = alias(users, 'requester');
const reviewer = alias(users, 'reviewer');

/** What started an automatic analysis: the finished attempt's assessment and its module. */
const triggerAttempt = alias(attempts, 'trigger_attempt');
const triggerAssessment = alias(assessments, 'trigger_assessment');
const triggerModule = alias(modules, 'trigger_module');

async function analyses(db: Db, where: ReturnType<typeof eq>, limit: number) {
  const rows = await db
    .select({
      a: aiAnalyses,
      requestedBy: requester.name,
      reviewedBy: reviewer.name,
      module: triggerModule.title,
    })
    .from(aiAnalyses)
    .leftJoin(requester, eq(requester.id, aiAnalyses.requestedBy))
    .leftJoin(reviewer, eq(reviewer.id, aiAnalyses.reviewedBy))
    .leftJoin(triggerAttempt, eq(triggerAttempt.id, aiAnalyses.triggerAttemptId))
    .leftJoin(triggerAssessment, eq(triggerAssessment.id, triggerAttempt.assessmentId))
    .leftJoin(triggerModule, eq(triggerModule.id, triggerAssessment.moduleId))
    .where(where)
    .orderBy(desc(aiAnalyses.requestedAt), desc(aiAnalyses.id))
    .limit(limit);
  return rows.map(({ a, requestedBy, reviewedBy, module }): AiAnalysis => ({
    id: a.id,
    status: a.status,
    requestedAt: a.requestedAt.toISOString(),
    requestedBy,
    completedAt: a.completedAt?.toISOString() ?? null,
    reviewedAt: a.reviewedAt?.toISOString() ?? null,
    reviewedBy,
    failure: a.failure,
    model: a.model,
    costUsd: usd(a.costMicroUsd),
    automatic: a.triggerAttemptId !== null,
    module,
    insight: a.insight === null ? null : withCourses(a.insight),
  }));
}

async function getAnalysis(db: Db, id: string): Promise<AiAnalysis> {
  const [analysis] = await analyses(db, eq(aiAnalyses.id, id), 1);
  if (analysis === undefined) throw NOT_FOUND;
  return analysis;
}

export async function listAnalyses(
  db: Db,
  settings: AiSettings,
  enrolmentId: string,
): Promise<AiAnalysesResponse> {
  const [enrolment] = await db
    .select({ id: enrolments.id })
    .from(enrolments)
    .where(eq(enrolments.id, enrolmentId));
  if (enrolment === undefined) throw NOT_FOUND;
  return {
    enabled: settings.enabled,
    budget: {
      limitUsd: settings.monthlyBudgetUsd.toFixed(2),
      spentUsd: usd(await spentThisMonth(db)),
    },
    items: await analyses(db, eq(aiAnalyses.enrolmentId, enrolmentId), 20),
  };
}

/** S7.1: queues one analysis; the worker does the rest. */
export async function requestAnalysis(
  database: Database,
  jobs: JobQueue,
  settings: AiSettings,
  actor: Actor,
  enrolmentId: string,
): Promise<AiAnalysis> {
  if (!settings.enabled) throw DISABLED;
  const performance = await enrolmentPerformance(database.db, enrolmentId);
  if (performance.results.length === 0) throw NOTHING;
  // ponytail: two concurrent requests can overshoot the cap by one analysis (about a cent).
  if (!withinBudget(await spentThisMonth(database.db), settings.monthlyBudgetUsd)) throw BUDGET;

  const id = await database.transaction(async (tx) => {
    await tx.db
      .update(aiAnalyses)
      .set({ status: 'FAILED', failure: 'UNAVAILABLE', completedAt: new Date() })
      .where(
        and(
          eq(aiAnalyses.enrolmentId, enrolmentId),
          eq(aiAnalyses.status, 'PENDING'),
          lt(aiAnalyses.requestedAt, new Date(Date.now() - STALE_MS)),
        ),
      );
    let created: { id: string } | undefined;
    try {
      [created] = await tx.db
        .insert(aiAnalyses)
        .values({ enrolmentId, requestedBy: actor.actorUserId })
        .returning({ id: aiAnalyses.id });
    } catch (error) {
      if (isUniqueViolation(error)) throw PENDING;
      throw error;
    }
    if (created === undefined) throw new Error('insert returned no row');
    const job: AiAnalyseJob = { analysisId: created.id };
    await jobs.send(QUEUES.aiAnalyse, job, tx.sql);
    await recordAudit(tx.db, actor, {
      action: 'ai_analysis.requested',
      entityType: 'ai_analysis',
      entityId: created.id,
      metadata: { enrolmentId },
    });
    return created.id;
  });
  return getAnalysis(database.db, id);
}

/** S7.2: the learner's results, without anything that identifies them or gives answers away. */
export async function analysisInput(db: Db, enrolmentId: string): Promise<AnalysisInput> {
  const performance = await enrolmentPerformance(db, enrolmentId);
  const attempts = new Map<string, AnalysisQuestion[]>();
  for (const result of performance.results) {
    const attempt = await getAdminAttempt(db, result.attemptId);
    const links =
      attempt.items.length === 0
        ? []
        : await db
            .select({
              itemId: assessmentItemObjectives.itemId,
              statement: learningObjectives.statement,
            })
            .from(assessmentItemObjectives)
            .innerJoin(
              learningObjectives,
              eq(learningObjectives.id, assessmentItemObjectives.objectiveId),
            )
            .where(
              inArray(
                assessmentItemObjectives.itemId,
                attempt.items.map((i) => i.id),
              ),
            );
    attempts.set(
      result.attemptId,
      attempt.items.map((item) =>
        toQuestion(
          item,
          links.filter((l) => l.itemId === item.id).map((l) => l.statement),
        ),
      ),
    );
  }
  return toInput(performance, attempts);
}

/** Published courses the enrolment's learner is not enrolled in, for next-course suggestions. */
export async function otherCourses(db: Db, enrolmentId: string): Promise<CatalogueEntry[]> {
  const [enrolment] = await db
    .select({ learnerId: enrolments.learnerId })
    .from(enrolments)
    .where(eq(enrolments.id, enrolmentId));
  if (enrolment === undefined) return [];
  const mine = db
    .select({ id: enrolments.id })
    .from(enrolments)
    .where(
      and(
        eq(enrolments.courseId, courses.id),
        eq(enrolments.learnerId, enrolment.learnerId),
        eq(enrolments.status, 'ACTIVE'),
      ),
    );
  const rows = await db
    .select({ code: courses.code, title: courses.title, summary: courses.summary })
    .from(courses)
    .where(and(eq(courses.status, 'PUBLISHED'), notExists(mine)))
    .orderBy(asc(courses.title))
    // ponytail: the first 30 by title; rank by relevance if catalogues grow past that.
    .limit(CATALOGUE_LIMIT);
  return rows.map(toCatalogueEntry);
}

export interface AnalysisDeps {
  database: Database;
  provider: AiProvider;
  settings: AiSettings;
  logger: Pick<Logger, 'info' | 'warn'>;
}

/**
 * Worker job. Never throws for a provider problem: the analysis is stored as failed instead,
 * so a retry cannot spend the budget twice. It writes only `ai_analyses` (R-AI-02).
 */
export async function runAnalysis(deps: AnalysisDeps, job: AiAnalyseJob): Promise<void> {
  const { db } = deps.database;
  const [row] = await db.select().from(aiAnalyses).where(eq(aiAnalyses.id, job.analysisId));
  if (row?.status !== 'PENDING') return;
  const finish = async (values: Partial<typeof aiAnalyses.$inferInsert>) => {
    await db
      .update(aiAnalyses)
      .set({ ...values, completedAt: new Date() })
      .where(and(eq(aiAnalyses.id, row.id), eq(aiAnalyses.status, 'PENDING')));
  };

  if (!deps.settings.enabled) return finish({ status: 'FAILED', failure: 'UNAVAILABLE' });
  if (!withinBudget(await spentThisMonth(db), deps.settings.monthlyBudgetUsd)) {
    return finish({ status: 'FAILED', failure: 'BUDGET' });
  }
  const input = await analysisInput(db, row.enrolmentId);
  if (input.assessments.length === 0) {
    return finish({ status: 'FAILED', failure: 'NOTHING_TO_ANALYSE' });
  }
  if (row.triggerAttemptId !== null) {
    const [trigger] = await db
      .select({ stage: assessments.stage, module: modules.title })
      .from(attempts)
      .innerJoin(assessments, eq(assessments.id, attempts.assessmentId))
      .leftJoin(modules, eq(modules.id, assessments.moduleId))
      .where(eq(attempts.id, row.triggerAttemptId));
    input.moment = trigger?.stage === 'MODULE_POST' ? 'MODULE_FINISHED' : 'COURSE_FINISHED';
    input.finishedModule = trigger?.module ?? null;
  }
  // Next courses are suggested only on request or once the course is finished.
  if (input.moment !== 'MODULE_FINISHED') {
    input.otherCourses = await otherCourses(db, row.enrolmentId);
  }

  const user = userPrompt(input);
  const provenance = {
    model: deps.provider.model,
    promptVersion: PROMPT_VERSION,
    inputHash: inputHash(user),
  };
  let reply;
  try {
    reply = await deps.provider.analyse({ system: SYSTEM_PROMPT, user });
  } catch (error) {
    // Only the error's kind is logged: never the prompt, which holds learner answers.
    deps.logger.warn(
      { analysisId: row.id, error: error instanceof Error ? error.name : 'unknown' },
      'AI provider unavailable',
    );
    return finish({ ...provenance, status: 'FAILED', failure: 'UNAVAILABLE' });
  }
  const usage = {
    inputTokens: reply.usage.inputTokens,
    outputTokens: reply.usage.outputTokens,
    costMicroUsd: costMicroUsd(deps.provider.model, reply.usage),
  };
  if (reply.outcome === 'OK') {
    const insight = {
      ...reply.insight,
      nextCourses: keepKnownCourses(reply.insight.nextCourses, input.otherCourses),
    };
    // Module and course completion analyses go straight to the learner (D-05 revised); others wait for review.
    if (row.triggerAttemptId !== null) {
      deps.logger.info({ analysisId: row.id, ...usage }, 'AI completion analysis shown');
      return finish({
        ...provenance,
        ...usage,
        status: 'APPROVED',
        reviewedAt: new Date(),
        insight,
      });
    }
    deps.logger.info({ analysisId: row.id, ...usage }, 'AI analysis ready for review');
    return finish({ ...provenance, ...usage, status: 'PENDING_REVIEW', insight });
  }
  return finish({ ...provenance, ...usage, status: 'FAILED', failure: reply.outcome });
}

/** Only courses finished this recently get an automatic analysis, so switching AI on does not bill for old history. */
const COMPLETION_WINDOW_MS = 7 * 24 * 60 * 60_000;

/**
 * Worker sweep, every minute (D-05 revised 2026-12-08): one automatic analysis for each graded,
 * released module or course post-assessment attempt, pass or fail. Nothing happens while AI is off or over budget.
 * Returns how many analyses were queued.
 */
export async function queueCompletionAnalyses(
  database: Database,
  jobs: JobQueue,
  settings: AiSettings,
  now = new Date(),
): Promise<number> {
  if (!settings.enabled) return 0;
  if (!withinBudget(await spentThisMonth(database.db), settings.monthlyBudgetUsd)) return 0;
  const analysed = database.db
    .select({ id: aiAnalyses.id })
    .from(aiAnalyses)
    .where(eq(aiAnalyses.triggerAttemptId, attempts.id));
  // One analysis in preparation per learner: the others wait for the next sweep.
  const preparing = database.db
    .select({ id: aiAnalyses.id })
    .from(aiAnalyses)
    .where(and(eq(aiAnalyses.enrolmentId, attempts.enrolmentId), eq(aiAnalyses.status, 'PENDING')));
  const finished = await database.db
    .select({ attemptId: attempts.id, enrolmentId: attempts.enrolmentId })
    .from(attempts)
    .innerJoin(assessments, eq(assessments.id, attempts.assessmentId))
    .innerJoin(attemptResults, eq(attemptResults.attemptId, attempts.id))
    .innerJoin(enrolments, eq(enrolments.id, attempts.enrolmentId))
    .where(
      and(
        inArray(assessments.stage, ['MODULE_POST', 'COURSE_POST']),
        isNull(assessments.archivedAt),
        eq(attempts.status, 'GRADED'),
        eq(enrolments.status, 'ACTIVE'),
        gte(attemptResults.releasedAt, new Date(now.getTime() - COMPLETION_WINDOW_MS)),
        notExists(analysed),
        notExists(preparing),
      ),
    )
    .orderBy(asc(attemptResults.releasedAt))
    .limit(20);
  let queued = 0;
  for (const f of finished) {
    await database.transaction(async (tx) => {
      // Skipped (not failed) if an Admin's request for this learner is being prepared.
      const [created] = await tx.db
        .insert(aiAnalyses)
        .values({ enrolmentId: f.enrolmentId, triggerAttemptId: f.attemptId })
        .onConflictDoNothing()
        .returning({ id: aiAnalyses.id });
      if (created === undefined) return;
      const job: AiAnalyseJob = { analysisId: created.id };
      await jobs.send(QUEUES.aiAnalyse, job, tx.sql);
      queued += 1;
    });
  }
  return queued;
}

/**
 * Worker sweep, every minute (D-49): the AI marks the written answers of each attempt waiting
 * for grading, and its marks are final. Returns how many attempts were graded.
 */
export async function gradeWrittenAnswers(deps: AnalysisDeps, now = new Date()): Promise<number> {
  if (!deps.settings.enabled) return 0;
  const tried = deps.database.db
    .select({ id: aiGradings.id })
    .from(aiGradings)
    .where(eq(aiGradings.attemptId, attempts.id));
  const waiting = await deps.database.db
    .select({ id: attempts.id })
    .from(attempts)
    .where(
      and(
        eq(attempts.status, 'PENDING_REVIEW'),
        gte(attempts.submittedAt, new Date(now.getTime() - COMPLETION_WINDOW_MS)),
        notExists(tried),
      ),
    )
    .orderBy(asc(attempts.submittedAt))
    .limit(10);
  let graded = 0;
  for (const { id } of waiting) if (await markAttempt(deps, id)) graded += 1;
  return graded;
}

/**
 * Marks one attempt's written answers with AI and applies the marks as final (D-49). One try
 * per attempt: if AI is off, over budget, unreachable, refuses or replies out of range, the
 * attempt stays with an Admin. Returns true when the attempt was graded.
 */
export async function markAttempt(deps: AnalysisDeps, attemptId: string): Promise<boolean> {
  if (!deps.settings.enabled) return false;
  const { db } = deps.database;
  const [claim] = await db
    .insert(aiGradings)
    .values({ attemptId })
    .onConflictDoNothing()
    .returning({ id: aiGradings.id });
  if (claim === undefined) return false;
  const finish = async (values: Partial<typeof aiGradings.$inferInsert>) => {
    await db
      .update(aiGradings)
      .set({ ...values, completedAt: new Date() })
      .where(eq(aiGradings.id, claim.id));
  };
  if (!withinBudget(await spentThisMonth(db), deps.settings.monthlyBudgetUsd)) {
    await finish({ status: 'FAILED', failure: 'BUDGET' });
    return false;
  }
  const answers = await ungradedWrittenAnswers(db, attemptId);
  if (answers.length === 0) {
    await finish({ status: 'FAILED', failure: 'NOTHING_TO_ANALYSE' });
    return false;
  }
  const prompts = answers.map((a) => markingPrompt(toMarkingInput(a)));
  const usage = { inputTokens: 0, outputTokens: 0 };
  const meta = () => ({
    model: deps.provider.model,
    promptVersion: GRADING_PROMPT_VERSION,
    inputHash: inputHash(prompts.join('|')),
    ...usage,
    costMicroUsd: costMicroUsd(deps.provider.model, usage),
  });
  const grades: { itemId: string; awardedMarks: number; comment: string }[] = [];
  for (const [i, answer] of answers.entries()) {
    let failure: 'UNAVAILABLE' | 'REFUSED' | 'INVALID_OUTPUT' | null = null;
    try {
      const reply = await deps.provider.mark({
        system: GRADING_SYSTEM_PROMPT,
        user: prompts[i] ?? '',
      });
      usage.inputTokens += reply.usage.inputTokens;
      usage.outputTokens += reply.usage.outputTokens;
      if (reply.outcome !== 'OK') failure = reply.outcome;
      else if (reply.mark.marks > answer.maxMarks) failure = 'INVALID_OUTPUT';
      else {
        grades.push({
          itemId: answer.itemId,
          awardedMarks: reply.mark.marks,
          comment: `AI: ${reply.mark.comment}`,
        });
      }
    } catch (error) {
      // Only the error's kind is logged: never the prompt, which holds learner answers.
      deps.logger.warn(
        { attemptId, error: error instanceof Error ? error.name : 'unknown' },
        'AI marking unavailable',
      );
      failure = 'UNAVAILABLE';
    }
    if (failure !== null) {
      await finish({ ...meta(), status: 'FAILED', failure });
      return false;
    }
  }
  const applied = await applyAiGrades(deps.database, attemptId, grades);
  await finish(
    applied
      ? { ...meta(), status: 'GRADED' }
      : { ...meta(), status: 'FAILED', failure: 'NOTHING_TO_ANALYSE' },
  );
  if (applied) deps.logger.info({ attemptId, ...usage }, 'written answers marked by AI');
  return applied;
}

/** S7.4: approve or reject once (D-05). */
export async function reviewAnalysis(
  database: Database,
  actor: Actor,
  id: string,
  decision: 'APPROVED' | 'REJECTED',
): Promise<AiAnalysis> {
  await database.transaction(async (tx) => {
    const [reviewed] = await tx.db
      .update(aiAnalyses)
      .set({ status: decision, reviewedBy: actor.actorUserId, reviewedAt: new Date() })
      .where(and(eq(aiAnalyses.id, id), eq(aiAnalyses.status, 'PENDING_REVIEW')))
      .returning({ enrolmentId: aiAnalyses.enrolmentId });
    if (reviewed === undefined) {
      const [exists] = await tx.db
        .select({ id: aiAnalyses.id })
        .from(aiAnalyses)
        .where(eq(aiAnalyses.id, id));
      throw exists === undefined ? NOT_FOUND : NOT_REVIEWABLE;
    }
    await recordAudit(tx.db, actor, {
      action: decision === 'APPROVED' ? 'ai_analysis.approved' : 'ai_analysis.rejected',
      entityType: 'ai_analysis',
      entityId: id,
      metadata: { enrolmentId: reviewed.enrolmentId },
    });
  });
  return getAnalysis(database.db, id);
}

/** Courses the learner is taking or has completed are not suggested. */
const notJoined = (db: Db, learnerId: string) =>
  notExists(
    db
      .select({ id: enrolments.id })
      .from(enrolments)
      .where(
        and(
          eq(enrolments.courseId, courses.id),
          eq(enrolments.learnerId, learnerId),
          inArray(enrolments.status, ['ACTIVE', 'COMPLETED']),
        ),
      ),
  );

/** The AI's picks that are still published and not joined, in the AI's order. */
async function stillOpen(
  db: Db,
  learnerId: string,
  picks: readonly { code: string; reason: string }[],
): Promise<NextCourse[]> {
  if (picks.length === 0) return [];
  const available = await db
    .select({
      courseId: courses.id,
      code: courses.code,
      title: courses.title,
      summary: courses.summary,
    })
    .from(courses)
    .where(
      and(
        inArray(
          courses.code,
          picks.map((p) => p.code),
        ),
        eq(courses.status, 'PUBLISHED'),
        notJoined(db, learnerId),
      ),
    );
  return picks.flatMap((pick): NextCourse[] => {
    const course = available.find((c) => c.code === pick.code);
    return course === undefined ? [] : [{ ...course, reason: pick.reason }];
  });
}

/**
 * The latest approved or automatic analysis, as the learner sees it; null when there is none.
 * Suggested courses are shown only while published and not yet joined.
 */
export async function learnerInsight(db: Db, enrolmentId: string): Promise<LearnerInsight | null> {
  const [row] = await db
    .select({
      insight: aiAnalyses.insight,
      reviewedAt: aiAnalyses.reviewedAt,
      triggerAttemptId: aiAnalyses.triggerAttemptId,
      module: triggerModule.title,
      learnerId: enrolments.learnerId,
    })
    .from(aiAnalyses)
    .innerJoin(enrolments, eq(enrolments.id, aiAnalyses.enrolmentId))
    .leftJoin(triggerAttempt, eq(triggerAttempt.id, aiAnalyses.triggerAttemptId))
    .leftJoin(triggerAssessment, eq(triggerAssessment.id, triggerAttempt.assessmentId))
    .leftJoin(triggerModule, eq(triggerModule.id, triggerAssessment.moduleId))
    .where(and(eq(aiAnalyses.enrolmentId, enrolmentId), eq(aiAnalyses.status, 'APPROVED')))
    .orderBy(desc(aiAnalyses.reviewedAt))
    .limit(1);
  if (row === undefined || row.insight === null || row.reviewedAt === null) return null;
  const insight = withCourses(row.insight);
  return {
    ...insight,
    nextCourses: await stillOpen(db, row.learnerId, insight.nextCourses),
    approvedAt: row.reviewedAt.toISOString(),
    automatic: row.triggerAttemptId !== null,
    module: row.module,
  };
}

/**
 * My courses: the courses suggested when the learner finished each of their courses (the
 * latest course-completion analysis per course), newest first, each once, still open.
 */
export async function suggestedCourses(db: Db, learnerId: string): Promise<NextCourse[]> {
  const rows = await db
    .selectDistinctOn([aiAnalyses.enrolmentId], {
      insight: aiAnalyses.insight,
      reviewedAt: aiAnalyses.reviewedAt,
    })
    .from(aiAnalyses)
    .innerJoin(enrolments, eq(enrolments.id, aiAnalyses.enrolmentId))
    .innerJoin(triggerAttempt, eq(triggerAttempt.id, aiAnalyses.triggerAttemptId))
    .innerJoin(triggerAssessment, eq(triggerAssessment.id, triggerAttempt.assessmentId))
    .where(
      and(
        eq(enrolments.learnerId, learnerId),
        inArray(enrolments.status, ['ACTIVE', 'COMPLETED']),
        eq(aiAnalyses.status, 'APPROVED'),
        eq(triggerAssessment.stage, 'COURSE_POST'),
      ),
    )
    .orderBy(aiAnalyses.enrolmentId, desc(aiAnalyses.reviewedAt));
  rows.sort((a, b) => (b.reviewedAt?.getTime() ?? 0) - (a.reviewedAt?.getTime() ?? 0));
  const seen = new Set<string>();
  const picks = rows
    .flatMap((r) => r.insight?.nextCourses ?? [])
    .filter((p) => !seen.has(p.code) && seen.add(p.code));
  return stillOpen(db, learnerId, picks);
}
