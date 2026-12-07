import type { Answer } from '@elearning/contracts';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { assessmentItems, assessments, assessmentVersions } from './assessments.ts';
import { enrolments } from './courses.ts';
import { users } from './identity.ts';
import { createdAt, primaryId, updatedAt } from './types.ts';

export const attemptStatus = pgEnum('attempt_status', ['IN_PROGRESS', 'PENDING_REVIEW', 'GRADED']);
/** AI: a written answer marked by the AI against its rubric, final without review (D-49). */
export const gradeMethod = pgEnum('grade_method', ['AUTO', 'MANUAL', 'AI']);

/**
 * One learner's attempt at an assessment, fixed to the version it started on. The
 * composite foreign key keeps the version inside the assessment. Status only moves
 * forward (trigger in 0006). A timed attempt is submitted by the server at its deadline.
 */
export const attempts = pgTable(
  'attempts',
  {
    id: primaryId(),
    assessmentId: uuid()
      .notNull()
      .references(() => assessments.id, { onDelete: 'restrict' }),
    assessmentVersionId: uuid().notNull(),
    enrolmentId: uuid()
      .notNull()
      .references(() => enrolments.id, { onDelete: 'restrict' }),
    learnerId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    attemptNo: integer().notNull(),
    status: attemptStatus().notNull().default('IN_PROGRESS'),
    startedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    submittedAt: timestamp({ withTimezone: true }),
    /** Set at start when the version has a time limit; fixed afterwards (trigger in 0006). */
    deadlineAt: timestamp({ withTimezone: true }),
    updatedAt: updatedAt(),
  },
  (t) => [
    foreignKey({
      name: 'attempts_version_in_assessment_fk',
      columns: [t.assessmentVersionId, t.assessmentId],
      foreignColumns: [assessmentVersions.id, assessmentVersions.assessmentId],
    }).onDelete('restrict'),
    unique().on(t.enrolmentId, t.assessmentId, t.attemptNo),
    uniqueIndex('attempts_one_in_progress')
      .on(t.enrolmentId, t.assessmentId)
      .where(sql`${t.status} = 'IN_PROGRESS'`),
    check(
      'submitted_iff_not_in_progress',
      sql`(${t.status} = 'IN_PROGRESS') = (${t.submittedAt} is null)`,
    ),
    check('attempt_no_positive', sql`${t.attemptNo} > 0`),
    check('deadline_after_start', sql`${t.deadlineAt} > ${t.startedAt}`),
    index('attempts_overdue')
      .on(t.deadlineAt)
      .where(sql`${t.status} = 'IN_PROGRESS' and ${t.deadlineAt} is not null`),
    index().on(t.assessmentId, t.status),
    index().on(t.learnerId),
  ],
);

/** An extra attempt allowed by an Admin (D-02). Allowed attempts = 1 + grants. */
export const attemptGrants = pgTable(
  'attempt_grants',
  {
    id: primaryId(),
    enrolmentId: uuid()
      .notNull()
      .references(() => enrolments.id, { onDelete: 'restrict' }),
    assessmentId: uuid()
      .notNull()
      .references(() => assessments.id, { onDelete: 'restrict' }),
    grantedBy: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.enrolmentId, t.assessmentId)],
);

/** A saved answer. Changes only while its attempt is in progress (trigger in 0006). */
export const responses = pgTable(
  'responses',
  {
    id: primaryId(),
    attemptId: uuid()
      .notNull()
      .references(() => attempts.id, { onDelete: 'restrict' }),
    assessmentItemId: uuid()
      .notNull()
      .references(() => assessmentItems.id, { onDelete: 'restrict' }),
    /** Null when the question was left unanswered. */
    answer: jsonb().$type<Answer>(),
    savedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.attemptId, t.assessmentItemId)],
);

/** Append-only: the application role cannot update or delete grades. */
export const responseGrades = pgTable(
  'response_grades',
  {
    id: primaryId(),
    responseId: uuid()
      .notNull()
      .references(() => responses.id, { onDelete: 'restrict' }),
    method: gradeMethod().notNull(),
    awardedMarks: integer().notNull(),
    maxMarks: integer().notNull(),
    graderId: uuid().references(() => users.id, { onDelete: 'restrict' }),
    comment: text().notNull().default(''),
    ruleVersion: text().notNull(),
    gradedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique().on(t.responseId),
    check('awarded_in_range', sql`${t.awardedMarks} between 0 and ${t.maxMarks}`),
    check('manual_has_grader', sql`(${t.method} = 'MANUAL') = (${t.graderId} is not null)`),
  ],
);

/** The calculated result of a fully graded attempt. Only `released_at` may be set later. */
export const attemptResults = pgTable(
  'attempt_results',
  {
    id: primaryId(),
    attemptId: uuid()
      .notNull()
      .unique()
      .references(() => attempts.id, { onDelete: 'restrict' }),
    rawMarks: integer().notNull(),
    maxMarks: integer().notNull(),
    percentage: numeric({ precision: 5, scale: 2 }).notNull(),
    passed: boolean().notNull(),
    ruleVersion: text().notNull(),
    calculatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    releasedAt: timestamp({ withTimezone: true }),
  },
  (t) => [check('raw_in_range', sql`${t.rawMarks} between 0 and ${t.maxMarks}`)],
);
