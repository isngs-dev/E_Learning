import type { AssessmentPolicy, QuestionContent } from '@elearning/contracts';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { courses, modules } from './courses.ts';
import { users } from './identity.ts';
import { createdAt, primaryId, updatedAt } from './types.ts';

export const assessmentStage = pgEnum('assessment_stage', [
  'COURSE_PRE',
  'MODULE_PRE',
  'MODULE_POST',
  'COURSE_POST',
]);
export const versionStatus = pgEnum('assessment_version_status', [
  'DRAFT',
  'PUBLISHED',
  'SUPERSEDED',
]);
export const questionType = pgEnum('question_type', [
  'SINGLE_CHOICE',
  'MULTIPLE_SELECT',
  'TRUE_FALSE',
  'DESCRIPTIVE',
]);
export const pairingMode = pgEnum('pairing_mode', ['SAME_QUESTIONS', 'EQUIVALENT_OBJECTIVES']);
export const benchmarkMetric = pgEnum('benchmark_metric', [
  'POST_SCORE',
  'IMPROVEMENT',
  'OBJECTIVE_SCORE',
]);

/** Course-level learning objectives (D-40). Archived, never deleted. */
export const learningObjectives = pgTable(
  'learning_objectives',
  {
    id: primaryId(),
    courseId: uuid()
      .notNull()
      .references(() => courses.id, { onDelete: 'restrict' }),
    statement: text().notNull(),
    archivedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.courseId)],
);

/** One live assessment per course stage or module stage. */
export const assessments = pgTable(
  'assessments',
  {
    id: primaryId(),
    courseId: uuid()
      .notNull()
      .references(() => courses.id, { onDelete: 'restrict' }),
    moduleId: uuid().references(() => modules.id, { onDelete: 'restrict' }),
    stage: assessmentStage().notNull(),
    title: text().notNull(),
    createdBy: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    archivedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check(
      'module_iff_module_stage',
      sql`(${t.stage} in ('MODULE_PRE', 'MODULE_POST')) = (${t.moduleId} is not null)`,
    ),
    uniqueIndex('assessments_course_stage_live')
      .on(t.courseId, t.stage)
      .where(sql`${t.moduleId} is null and ${t.archivedAt} is null`),
    uniqueIndex('assessments_module_stage_live')
      .on(t.moduleId, t.stage)
      .where(sql`${t.moduleId} is not null and ${t.archivedAt} is null`),
  ],
);

/**
 * A version is editable only while DRAFT. Once published it is frozen, together with its
 * items, by triggers in migration 0005; the only change allowed is PUBLISHED → SUPERSEDED.
 */
export const assessmentVersions = pgTable(
  'assessment_versions',
  {
    id: primaryId(),
    assessmentId: uuid()
      .notNull()
      .references(() => assessments.id, { onDelete: 'restrict' }),
    versionNo: integer().notNull(),
    status: versionStatus().notNull().default('DRAFT'),
    passMarkPercent: integer(),
    pairingMode: pairingMode(),
    policy: jsonb().$type<AssessmentPolicy>().notNull(),
    publishedAt: timestamp({ withTimezone: true }),
    publishedBy: uuid().references(() => users.id, { onDelete: 'restrict' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique().on(t.assessmentId, t.versionNo),
    // Target of the attempts composite foreign key (version must belong to the assessment).
    unique('assessment_versions_id_assessment').on(t.id, t.assessmentId),
    check('pass_mark_range', sql`${t.passMarkPercent} between 1 and 100`),
    check(
      'published_has_publisher',
      sql`(${t.status} = 'DRAFT') = (${t.publishedAt} is null and ${t.publishedBy} is null)`,
    ),
    uniqueIndex('assessment_versions_one_draft')
      .on(t.assessmentId)
      .where(sql`${t.status} = 'DRAFT'`),
    uniqueIndex('assessment_versions_one_published')
      .on(t.assessmentId)
      .where(sql`${t.status} = 'PUBLISHED'`),
  ],
);

/**
 * A question as it appears in one version. `content` is validated by the shared
 * format registry; `question_id` follows the question across versions and pre/post copies.
 * Position uniqueness is DEFERRABLE (hand-edited in 0005) so reorders can swap.
 */
export const assessmentItems = pgTable(
  'assessment_items',
  {
    id: primaryId(),
    assessmentVersionId: uuid()
      .notNull()
      .references(() => assessmentVersions.id, { onDelete: 'restrict' }),
    questionId: uuid()
      .notNull()
      .default(sql`uuidv7()`),
    position: integer().notNull(),
    type: questionType().notNull(),
    content: jsonb().$type<QuestionContent>().notNull(),
    marks: integer().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('assessment_items_version_position').on(t.assessmentVersionId, t.position),
    unique().on(t.assessmentVersionId, t.questionId),
    check('marks_range', sql`${t.marks} between 1 and 100`),
    check('position_positive', sql`${t.position} > 0`),
    check('type_matches_content', sql`${t.content} ->> 'type' = ${t.type}::text`),
  ],
);

export const assessmentItemObjectives = pgTable(
  'assessment_item_objectives',
  {
    itemId: uuid()
      .notNull()
      .references(() => assessmentItems.id, { onDelete: 'cascade' }),
    objectiveId: uuid()
      .notNull()
      .references(() => learningObjectives.id, { onDelete: 'restrict' }),
  },
  (t) => [primaryKey({ columns: [t.itemId, t.objectiveId] }), index().on(t.objectiveId)],
);

/** Course benchmark or KRA: `metric ≥ threshold` (D-14). Evaluated in Sprint 6. */
export const benchmarks = pgTable(
  'benchmarks',
  {
    id: primaryId(),
    courseId: uuid()
      .notNull()
      .references(() => courses.id, { onDelete: 'restrict' }),
    name: text().notNull(),
    isKra: boolean().notNull().default(false),
    metric: benchmarkMetric().notNull(),
    moduleId: uuid().references(() => modules.id, { onDelete: 'restrict' }),
    objectiveId: uuid().references(() => learningObjectives.id, { onDelete: 'restrict' }),
    threshold: integer().notNull(),
    archivedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index().on(t.courseId),
    check('threshold_range', sql`${t.threshold} between 0 and 100`),
    check(
      'objective_iff_objective_metric',
      sql`(${t.metric} = 'OBJECTIVE_SCORE') = (${t.objectiveId} is not null)`,
    ),
    check(
      'objective_metric_course_level',
      sql`${t.metric} <> 'OBJECTIVE_SCORE' or ${t.moduleId} is null`,
    ),
  ],
);
