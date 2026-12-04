import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { users } from './identity.ts';
import { citext, createdAt, primaryId, updatedAt } from './types.ts';

export const courseStatus = pgEnum('course_status', ['DRAFT', 'PUBLISHED', 'DEACTIVATED']);
export const fileStatus = pgEnum('file_status', ['QUARANTINED', 'AVAILABLE', 'REJECTED']);
export const resourceKind = pgEnum('resource_kind', ['VIDEO', 'PDF', 'DOCUMENT']);
export const enrolmentStatus = pgEnum('enrolment_status', ['ACTIVE', 'COMPLETED', 'WITHDRAWN']);

export const courses = pgTable('courses', {
  id: primaryId(),
  code: citext().notNull().unique(),
  title: text().notNull(),
  summary: text().notNull().default(''),
  description: text().notNull().default(''),
  status: courseStatus().notNull().default('DRAFT'),
  publishedAt: timestamp({ withTimezone: true }),
  createdBy: uuid()
    .notNull()
    .references(() => users.id, { onDelete: 'restrict' }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/**
 * Ordered curriculum items are never deleted (D-26): removing one sets `archived_at`
 * and clears `position`. Live siblings keep gap-free positions 1..n. The unique
 * constraint is DEFERRABLE (added by hand in migration 0003) so a reorder can swap
 * two positions inside one transaction.
 */
const ordering = (t: { position: unknown; archivedAt: unknown }) =>
  check(
    'position_iff_live',
    sql`(${t.archivedAt} is null) = (${t.position} is not null and ${t.position} > 0)`,
  );

export const modules = pgTable(
  'modules',
  {
    id: primaryId(),
    courseId: uuid()
      .notNull()
      .references(() => courses.id, { onDelete: 'restrict' }),
    title: text().notNull(),
    description: text().notNull().default(''),
    position: integer(),
    archivedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [unique('modules_course_position').on(t.courseId, t.position), ordering(t)],
);

export const topics = pgTable(
  'topics',
  {
    id: primaryId(),
    moduleId: uuid()
      .notNull()
      .references(() => modules.id, { onDelete: 'restrict' }),
    title: text().notNull(),
    description: text().notNull().default(''),
    position: integer(),
    archivedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [unique('topics_module_position').on(t.moduleId, t.position), ordering(t)],
);

/**
 * An uploaded file. The object lives at `quarantine/<storage_key>` until the worker
 * verifies it, then at `content/<storage_key>`. Served only when AVAILABLE.
 */
export const fileObjects = pgTable(
  'file_objects',
  {
    id: primaryId(),
    storageKey: text().notNull().unique(),
    /** Display only; never used as a path. */
    originalFilename: text().notNull(),
    mimeType: text().notNull(),
    sizeBytes: bigint({ mode: 'number' }).notNull(),
    status: fileStatus().notNull().default('QUARANTINED'),
    rejectionReason: text(),
    /** Multipart upload in progress; null once completed or aborted. */
    uploadId: text(),
    uploadedBy: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.status, t.createdAt)],
);

export const learningResources = pgTable(
  'learning_resources',
  {
    id: primaryId(),
    topicId: uuid()
      .notNull()
      .references(() => topics.id, { onDelete: 'restrict' }),
    fileObjectId: uuid()
      .notNull()
      .unique()
      .references(() => fileObjects.id, { onDelete: 'restrict' }),
    title: text().notNull(),
    description: text().notNull().default(''),
    kind: resourceKind().notNull(),
    isRequired: boolean().notNull().default(true),
    position: integer(),
    archivedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [unique('learning_resources_topic_position').on(t.topicId, t.position), ordering(t)],
);

/**
 * Learner ↔ course assignment (D-36). Created now so Learner pages show only assigned
 * courses; the Admin screens that manage it arrive in Sprint 3.
 */
export const enrolments = pgTable(
  'enrolments',
  {
    id: primaryId(),
    courseId: uuid()
      .notNull()
      .references(() => courses.id, { onDelete: 'restrict' }),
    learnerId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    status: enrolmentStatus().notNull().default('ACTIVE'),
    enrolledBy: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    enrolledAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp({ withTimezone: true }),
  },
  (t) => [unique().on(t.courseId, t.learnerId), index().on(t.learnerId, t.status)],
);
