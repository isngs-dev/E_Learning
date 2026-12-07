import { index, pgEnum, pgTable, timestamp, uuid } from 'drizzle-orm/pg-core';
import { batches, enrolments } from './courses.ts';
import { users } from './identity.ts';
import { createdAt, primaryId } from './types.ts';

export const notificationKind = pgEnum('notification_kind', ['BATCH_ADDED']);

/**
 * In-app notices for learners (D-48). The batch and course names are read when shown, so a
 * renamed batch shows its current name. Also emailed by the worker.
 */
export const notifications = pgTable(
  'notifications',
  {
    id: primaryId(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    kind: notificationKind().notNull(),
    enrolmentId: uuid()
      .notNull()
      .references(() => enrolments.id, { onDelete: 'restrict' }),
    batchId: uuid()
      .notNull()
      .references(() => batches.id, { onDelete: 'restrict' }),
    createdAt: createdAt(),
    readAt: timestamp({ withTimezone: true }),
  },
  (t) => [index().on(t.userId, t.createdAt)],
);
