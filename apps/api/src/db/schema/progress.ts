import { index, pgTable, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { enrolments, learningResources } from './courses.ts';
import { primaryId } from './types.ts';

/**
 * A resource the learner marked complete (D-12). Undoing deletes the row. Only the time of
 * marking is kept: no watch-time, time-on-task or attendance data.
 */
export const resourceCompletions = pgTable(
  'resource_completions',
  {
    id: primaryId(),
    enrolmentId: uuid()
      .notNull()
      .references(() => enrolments.id, { onDelete: 'restrict' }),
    resourceId: uuid()
      .notNull()
      .references(() => learningResources.id, { onDelete: 'restrict' }),
    completedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.enrolmentId, t.resourceId), index().on(t.resourceId)],
);
