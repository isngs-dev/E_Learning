import type { NotificationListResponse } from '@elearning/contracts';
import { and, count, desc, eq, isNull, sql } from 'drizzle-orm';
import type { Logger } from 'pino';
import type { Database, Db, Transaction } from '../../db/client.ts';
import { batches, courses, enrolments, notifications, users } from '../../db/schema/index.ts';
import type { JobQueue } from '../../jobs/queue.ts';
import { type NotifyBatchAddedJob, QUEUES } from '../../jobs/queues.ts';
import type { Mailer } from '../../lib/mailer.ts';
import { batchAddedEmail } from '../identity/emails.ts';

const SHOWN = 50;

/**
 * D-48: records a notice for each learner put into a batch and queues its email, in the
 * caller's transaction so a rolled-back enrolment sends nothing.
 */
export async function notifyBatchAdded(
  tx: Transaction,
  jobs: JobQueue,
  rows: readonly { enrolmentId: string; learnerId: string; batchId: string }[],
): Promise<void> {
  if (rows.length === 0) return;
  const created = await tx.db
    .insert(notifications)
    .values(
      rows.map((r) => ({
        userId: r.learnerId,
        kind: 'BATCH_ADDED' as const,
        enrolmentId: r.enrolmentId,
        batchId: r.batchId,
      })),
    )
    .returning({ id: notifications.id });
  for (const { id } of created) {
    const job: NotifyBatchAddedJob = { notificationId: id };
    await jobs.send(QUEUES.notifyBatchAdded, job, tx.sql);
  }
}

const notice = {
  id: notifications.id,
  batchName: batches.name,
  courseId: courses.id,
  courseTitle: courses.title,
  createdAt: notifications.createdAt,
  readAt: notifications.readAt,
  learnerName: users.name,
  learnerEmail: users.email,
};

function noticeQuery(db: Db) {
  return db
    .select(notice)
    .from(notifications)
    .innerJoin(batches, eq(batches.id, notifications.batchId))
    .innerJoin(enrolments, eq(enrolments.id, notifications.enrolmentId))
    .innerJoin(courses, eq(courses.id, enrolments.courseId))
    .innerJoin(users, eq(users.id, notifications.userId));
}

/** The learner's latest notices, newest first, with the unread count. */
export async function listNotifications(db: Db, userId: string): Promise<NotificationListResponse> {
  const rows = await noticeQuery(db)
    .where(eq(notifications.userId, userId))
    .orderBy(desc(notifications.createdAt), desc(notifications.id))
    .limit(SHOWN);
  const [unread] = await db
    .select({ n: count() })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
  return {
    items: rows.map((r) => ({
      id: r.id,
      kind: 'BATCH_ADDED' as const,
      batchName: r.batchName,
      courseId: r.courseId,
      courseTitle: r.courseTitle,
      createdAt: r.createdAt.toISOString(),
      read: r.readAt !== null,
    })),
    unread: unread?.n ?? 0,
  };
}

export async function markNotificationsRead(db: Db, userId: string): Promise<void> {
  await db
    .update(notifications)
    .set({ readAt: sql`now()` })
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
}

/** Worker: emails one notice. A learner deactivated meanwhile gets nothing. */
export async function sendBatchAddedEmail(
  deps: {
    database: Database;
    mailer: Mailer;
    publicOrigin: string;
    logger: Pick<Logger, 'info'>;
  },
  { notificationId }: NotifyBatchAddedJob,
): Promise<void> {
  const [row] = await noticeQuery(deps.database.db).where(
    and(eq(notifications.id, notificationId), eq(users.status, 'ACTIVE')),
  );
  if (row === undefined) {
    deps.logger.info({ notificationId }, 'batch email skipped: learner not active');
    return;
  }
  await deps.mailer.send(
    batchAddedEmail(
      row.learnerEmail,
      row.learnerName,
      row.batchName,
      row.courseTitle,
      `${deps.publicOrigin}/learner/courses/${row.courseId}`,
    ),
  );
  deps.logger.info({ notificationId }, 'batch email sent');
}
