import type { AiInsight } from '@elearning/contracts';
import { sql } from 'drizzle-orm';
import {
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { attempts } from './attempts.ts';
import { enrolments } from './courses.ts';
import { users } from './identity.ts';
import { primaryId } from './types.ts';

export type StoredInsight = Omit<AiInsight, 'nextCourses'> &
  Partial<Pick<AiInsight, 'nextCourses'>>;

export const aiAnalysisStatus = pgEnum('ai_analysis_status', [
  'PENDING',
  'PENDING_REVIEW',
  'APPROVED',
  'REJECTED',
  'FAILED',
]);

export const aiFailure = pgEnum('ai_failure', [
  'UNAVAILABLE',
  'REFUSED',
  'INVALID_OUTPUT',
  'BUDGET',
  'NOTHING_TO_ANALYSE',
]);

/**
 * AI analyses of one learner's results in a course (Sprint 7, ADR 0007). Advisory only: the
 * AI module writes this table and nothing else. Prompts are not stored, only their hash.
 */
export const aiAnalyses = pgTable(
  'ai_analyses',
  {
    id: primaryId(),
    enrolmentId: uuid()
      .notNull()
      .references(() => enrolments.id, { onDelete: 'restrict' }),
    status: aiAnalysisStatus().notNull().default('PENDING'),
    /**
     * The graded course post-assessment attempt that finished the course (D-05 revised). Set
     * only on automatic course-completion analyses, which the learner sees without review.
     */
    triggerAttemptId: uuid().references(() => attempts.id, { onDelete: 'restrict' }),
    requestedBy: uuid().references(() => users.id, { onDelete: 'restrict' }),
    requestedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp({ withTimezone: true }),
    reviewedBy: uuid().references(() => users.id, { onDelete: 'restrict' }),
    reviewedAt: timestamp({ withTimezone: true }),
    failure: aiFailure(),
    model: text(),
    promptVersion: text(),
    /** SHA-256 of the data sent, for provenance without keeping learner text twice. */
    inputHash: text(),
    inputTokens: integer().notNull().default(0),
    outputTokens: integer().notNull().default(0),
    /** Estimated cost in millionths of a US dollar. */
    costMicroUsd: integer().notNull().default(0),
    /** Analyses stored before course suggestions existed have no `nextCourses`. */
    insight: jsonb().$type<StoredInsight>(),
  },
  (t) => [
    index().on(t.enrolmentId, t.requestedAt),
    index().on(t.requestedAt),
    // One analysis in preparation per learner and course.
    // One automatic analysis per finished attempt, however often the sweep runs.
    uniqueIndex().on(t.triggerAttemptId),
    uniqueIndex('ai_analyses_one_pending')
      .on(t.enrolmentId)
      .where(sql`${t.status} = 'PENDING'`),
  ],
);

export const aiGradingStatus = pgEnum('ai_grading_status', ['PENDING', 'GRADED', 'FAILED']);

/**
 * One AI marking run per submitted attempt with written answers (D-49). The marks themselves
 * are stored by the attempts module as `AI` grades; this row keeps provenance and cost. A
 * failed run leaves the attempt to an Admin and is never retried.
 */
export const aiGradings = pgTable(
  'ai_gradings',
  {
    id: primaryId(),
    attemptId: uuid()
      .notNull()
      .unique()
      .references(() => attempts.id, { onDelete: 'restrict' }),
    status: aiGradingStatus().notNull().default('PENDING'),
    failure: aiFailure(),
    model: text(),
    promptVersion: text(),
    /** SHA-256 of everything sent, for provenance without keeping learner text twice. */
    inputHash: text(),
    inputTokens: integer().notNull().default(0),
    outputTokens: integer().notNull().default(0),
    costMicroUsd: integer().notNull().default(0),
    startedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp({ withTimezone: true }),
  },
  (t) => [index().on(t.startedAt)],
);
