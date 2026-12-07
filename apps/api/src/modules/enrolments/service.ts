import type {
  Batch,
  BatchInputSchema,
  BatchListQuerySchema,
  EnrolRequestSchema,
  EnrolResponse,
  Enrolment,
  EnrolmentListQuerySchema,
  EnrolmentListResponse,
  EnrolmentStatus,
} from '@elearning/contracts';
import {
  and,
  asc,
  count,
  desc,
  eq,
  ilike,
  inArray,
  isNotNull,
  isNull,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { z } from 'zod';
import type { Database, Db } from '../../db/client.ts';
import { batches, courses, enrolments, users } from '../../db/schema/index.ts';
import type { JobQueue } from '../../jobs/queue.ts';
import { AppError, type FieldError } from '../../lib/errors.ts';
import { notifyBatchAdded } from '../notifications/service.ts';
import { isUniqueViolation, likePattern } from '../../lib/sql.ts';
import { recordAudit, type AuditContext } from '../audit/record.ts';

type BatchInput = z.infer<typeof BatchInputSchema>;
type BatchListQuery = z.infer<typeof BatchListQuerySchema>;
type EnrolRequest = z.infer<typeof EnrolRequestSchema>;
type EnrolmentListQuery = z.infer<typeof EnrolmentListQuerySchema>;

const BATCH_NOT_FOUND = new AppError(404, 'not-found', 'This batch does not exist.');
const ENROLMENT_NOT_FOUND = new AppError(404, 'not-found', 'This enrolment does not exist.');
const NAME_IN_USE = new AppError(409, 'name-in-use', 'A batch with this name already exists.', [
  { path: '/name', message: 'A batch with this name already exists.' },
]);

// ---------------------------------------------------------------------------
// Batches (D-09)
// ---------------------------------------------------------------------------

const batchColumns = {
  id: batches.id,
  name: batches.name,
  description: batches.description,
  archivedAt: batches.archivedAt,
  createdAt: batches.createdAt,
  enrolmentCount: sql<number>`(select count(*)::int from "enrolments" where "enrolments"."batch_id" = "batches"."id")`,
};

function toBatch(row: {
  id: string;
  name: string;
  description: string;
  archivedAt: Date | null;
  createdAt: Date;
  enrolmentCount: number;
}): Batch {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    status: row.archivedAt === null ? 'ACTIVE' : 'ARCHIVED',
    enrolmentCount: row.enrolmentCount,
    createdAt: row.createdAt.toISOString(),
  };
}

// ponytail: no paging; batches are expected to number in the tens. Page like users if that changes.
export async function listBatches(database: Database, query: BatchListQuery) {
  const where =
    query.status === 'ACTIVE'
      ? isNull(batches.archivedAt)
      : query.status === 'ARCHIVED'
        ? isNotNull(batches.archivedAt)
        : undefined;
  const rows = await database.db
    .select(batchColumns)
    .from(batches)
    .where(where)
    .orderBy(sql`${batches.archivedAt} is not null`, asc(batches.name));
  return { items: rows.map(toBatch) };
}

async function getBatch(db: Db, id: string): Promise<Batch> {
  const [row] = await db.select(batchColumns).from(batches).where(eq(batches.id, id));
  if (row === undefined) throw BATCH_NOT_FOUND;
  return toBatch(row);
}

export async function createBatch(
  database: Database,
  context: AuditContext,
  input: BatchInput,
): Promise<Batch> {
  return database.transaction(async ({ db }) => {
    const [created] = await db
      .insert(batches)
      .values(input)
      .onConflictDoNothing({ target: batches.name })
      .returning({ id: batches.id });
    if (created === undefined) throw NAME_IN_USE;
    await recordAudit(db, context, {
      action: 'batch.created',
      entityType: 'batch',
      entityId: created.id,
    });
    return getBatch(db, created.id);
  });
}

export async function updateBatch(
  database: Database,
  context: AuditContext,
  id: string,
  input: BatchInput,
): Promise<Batch> {
  try {
    return await database.transaction(async ({ db }) => {
      const [updated] = await db
        .update(batches)
        .set(input)
        .where(eq(batches.id, id))
        .returning({ id: batches.id });
      if (updated === undefined) throw BATCH_NOT_FOUND;
      await recordAudit(db, context, {
        action: 'batch.updated',
        entityType: 'batch',
        entityId: id,
      });
      return getBatch(db, id);
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw NAME_IN_USE;
    throw error;
  }
}

/** Archived batches stay on existing enrolments but cannot be chosen for new ones. */
export async function setBatchArchived(
  database: Database,
  context: AuditContext,
  id: string,
  archived: boolean,
): Promise<Batch> {
  return database.transaction(async ({ db }) => {
    const [changed] = await db
      .update(batches)
      .set({ archivedAt: archived ? new Date() : null })
      .where(
        and(
          eq(batches.id, id),
          archived ? isNull(batches.archivedAt) : isNotNull(batches.archivedAt),
        ),
      )
      .returning({ id: batches.id });
    if (changed !== undefined) {
      await recordAudit(db, context, {
        action: archived ? 'batch.archived' : 'batch.reactivated',
        entityType: 'batch',
        entityId: id,
      });
    }
    return getBatch(db, id);
  });
}

/** Locks an active batch so it cannot be archived while it is being assigned. */
async function requireActiveBatch(db: Db, batchId: string): Promise<void> {
  const [batch] = await db
    .select({ archivedAt: batches.archivedAt })
    .from(batches)
    .where(eq(batches.id, batchId))
    .for('share');
  if (batch === undefined) {
    throw new AppError(422, 'batch-unavailable', 'This batch does not exist.', [
      { path: '/batchId', message: 'This batch does not exist.' },
    ]);
  }
  if (batch.archivedAt !== null) {
    throw new AppError(422, 'batch-unavailable', 'This batch is archived.', [
      { path: '/batchId', message: 'This batch is archived. Choose an active batch.' },
    ]);
  }
}

// ---------------------------------------------------------------------------
// Enrolments
// ---------------------------------------------------------------------------

const enrolmentColumns = {
  id: enrolments.id,
  status: enrolments.status,
  enrolledAt: enrolments.enrolledAt,
  completedAt: enrolments.completedAt,
  courseId: courses.id,
  courseCode: courses.code,
  courseTitle: courses.title,
  courseStatus: courses.status,
  learnerId: users.id,
  learnerName: users.name,
  learnerEmail: users.email,
  learnerStatus: users.status,
  batchId: batches.id,
  batchName: batches.name,
};

function enrolmentQuery(db: Db) {
  return db
    .select(enrolmentColumns)
    .from(enrolments)
    .innerJoin(courses, eq(courses.id, enrolments.courseId))
    .innerJoin(users, eq(users.id, enrolments.learnerId))
    .leftJoin(batches, eq(batches.id, enrolments.batchId));
}

function toEnrolment(row: Awaited<ReturnType<typeof enrolmentQuery>>[number]): Enrolment {
  return {
    id: row.id,
    status: row.status,
    enrolledAt: row.enrolledAt.toISOString(),
    completedAt: row.completedAt?.toISOString() ?? null,
    course: {
      id: row.courseId,
      code: row.courseCode,
      title: row.courseTitle,
      status: row.courseStatus,
    },
    learner: {
      id: row.learnerId,
      name: row.learnerName,
      email: row.learnerEmail,
      status: row.learnerStatus,
    },
    batch:
      row.batchId === null || row.batchName === null
        ? null
        : { id: row.batchId, name: row.batchName },
  };
}

const ENROLMENT_SORT = {
  learner: users.name,
  course: courses.title,
  enrolledAt: enrolments.enrolledAt,
};

export async function listEnrolments(
  database: Database,
  query: EnrolmentListQuery,
): Promise<EnrolmentListResponse> {
  const filters: SQL[] = [];
  if (query.courseId) filters.push(eq(enrolments.courseId, query.courseId));
  if (query.learnerId) filters.push(eq(enrolments.learnerId, query.learnerId));
  if (query.batchId) filters.push(eq(enrolments.batchId, query.batchId));
  if (query.status) filters.push(eq(enrolments.status, query.status));
  if (query.search) {
    const pattern = likePattern(query.search);
    const match = or(ilike(users.name, pattern), ilike(users.email, pattern));
    if (match) filters.push(match);
  }
  const where = filters.length > 0 ? and(...filters) : undefined;
  const direction = query.direction === 'asc' ? asc : desc;
  const { db } = database;
  const [rows, totals] = await Promise.all([
    enrolmentQuery(db)
      .where(where)
      .orderBy(direction(ENROLMENT_SORT[query.sort]), asc(enrolments.id))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db
      .select({ total: count() })
      .from(enrolments)
      .innerJoin(users, eq(users.id, enrolments.learnerId))
      .where(where),
  ]);
  return {
    items: rows.map(toEnrolment),
    page: query.page,
    pageSize: query.pageSize,
    total: totals[0]?.total ?? 0,
  };
}

async function getEnrolment(db: Db, id: string): Promise<Enrolment> {
  const [row] = await enrolmentQuery(db).where(eq(enrolments.id, id));
  if (row === undefined) throw ENROLMENT_NOT_FOUND;
  return toEnrolment(row);
}

interface LearnerRow {
  id: string;
  name: string;
  role: 'ADMIN' | 'LEARNER';
  status: 'INVITED' | 'ACTIVE' | 'DEACTIVATED';
}

/** One field error per requested learner who cannot be enrolled. Invited learners can. */
export function learnerProblems(learnerIds: readonly string[], rows: readonly LearnerRow[]) {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const problems: FieldError[] = [];
  learnerIds.forEach((id, index) => {
    const learner = byId.get(id);
    const path = `/learnerIds/${String(index)}`;
    if (learner === undefined) problems.push({ path, message: 'This learner does not exist.' });
    else if (learner.role !== 'LEARNER')
      problems.push({ path, message: `${learner.name} is an Admin, not a learner.` });
    else if (learner.status === 'DEACTIVATED')
      problems.push({ path, message: `${learner.name} is deactivated.` });
  });
  return problems;
}

/** Splits requested learners by their current enrolment in the course (D-38). */
export function classifyEnrolments(
  learnerIds: readonly string[],
  existing: readonly { learnerId: string; status: EnrolmentStatus }[],
) {
  const statusOf = new Map(existing.map((row) => [row.learnerId, row.status]));
  const fresh: string[] = [];
  const restore: string[] = [];
  const already: string[] = [];
  for (const id of learnerIds) {
    const status = statusOf.get(id);
    if (status === undefined) fresh.push(id);
    else if (status === 'WITHDRAWN') restore.push(id);
    else already.push(id);
  }
  return { fresh, restore, already };
}

/**
 * Enrols learners into a published course as one all-or-nothing change. The course,
 * batch and learner rows are share-locked so none can be deactivated or archived
 * mid-request; the unique (course, learner) constraint absorbs concurrent requests.
 */
export async function enrolLearners(
  database: Database,
  jobs: JobQueue,
  context: AuditContext & { actorUserId: string },
  courseId: string,
  { learnerIds, batchId }: EnrolRequest,
): Promise<EnrolResponse> {
  return database.transaction(async (tx) => {
    const { db } = tx;
    const [course] = await db
      .select({ status: courses.status })
      .from(courses)
      .where(eq(courses.id, courseId))
      .for('share');
    if (course === undefined) throw new AppError(404, 'not-found', 'This course does not exist.');
    if (course.status !== 'PUBLISHED') {
      throw new AppError(409, 'course-not-open', 'Only published courses can take new enrolments.');
    }
    if (batchId !== null) await requireActiveBatch(db, batchId);

    const learners = await db
      .select({ id: users.id, name: users.name, role: users.role, status: users.status })
      .from(users)
      .where(inArray(users.id, learnerIds))
      .orderBy(asc(users.id))
      .for('share');
    const problems = learnerProblems(learnerIds, learners);
    if (problems.length > 0) {
      throw new AppError(422, 'enrolment-refused', 'Some learners can’t be enrolled.', problems);
    }

    const existing = await db
      .select({ learnerId: enrolments.learnerId, status: enrolments.status })
      .from(enrolments)
      .where(and(eq(enrolments.courseId, courseId), inArray(enrolments.learnerId, learnerIds)))
      .orderBy(asc(enrolments.learnerId))
      .for('update');
    const { fresh, restore, already } = classifyEnrolments(learnerIds, existing);

    const inserted =
      fresh.length === 0
        ? []
        : await db
            .insert(enrolments)
            .values(
              fresh.map((learnerId) => ({
                courseId,
                learnerId,
                batchId,
                enrolledBy: context.actorUserId,
              })),
            )
            .onConflictDoNothing()
            .returning({ id: enrolments.id, learnerId: enrolments.learnerId });
    const restored =
      restore.length === 0
        ? []
        : await db
            .update(enrolments)
            .set({ status: 'ACTIVE', ...(batchId === null ? {} : { batchId }) })
            .where(
              and(
                eq(enrolments.courseId, courseId),
                inArray(enrolments.learnerId, restore),
                eq(enrolments.status, 'WITHDRAWN'),
              ),
            )
            .returning({ id: enrolments.id, learnerId: enrolments.learnerId });

    for (const [action, rows] of [
      ['enrolment.created', inserted],
      ['enrolment.restored', restored],
    ] as const) {
      for (const row of rows) {
        await recordAudit(db, context, {
          action,
          entityType: 'enrolment',
          entityId: row.id,
          metadata: { courseId, learnerId: row.learnerId, batchId },
        });
      }
    }
    if (batchId !== null) {
      await notifyBatchAdded(
        tx,
        jobs,
        [...inserted, ...restored].map((row) => ({
          enrolmentId: row.id,
          learnerId: row.learnerId,
          batchId,
        })),
      );
    }
    return {
      enrolled: inserted.length,
      restored: restored.length,
      // A row another request inserted first counts as already enrolled.
      alreadyEnrolled:
        already.length + (fresh.length - inserted.length) + (restore.length - restored.length),
    };
  });
}

async function lockEnrolment(db: Db, id: string) {
  const [row] = await db
    .select({
      status: enrolments.status,
      batchId: enrolments.batchId,
      learnerId: enrolments.learnerId,
    })
    .from(enrolments)
    .where(eq(enrolments.id, id))
    .for('update');
  if (row === undefined) throw ENROLMENT_NOT_FOUND;
  return row;
}

/** Hides the course from the learner and keeps every record (D-38). */
export async function withdrawEnrolment(
  database: Database,
  context: AuditContext,
  id: string,
): Promise<Enrolment> {
  return database.transaction(async ({ db }) => {
    const current = await lockEnrolment(db, id);
    if (current.status === 'COMPLETED') {
      throw new AppError(409, 'enrolment-completed', 'A completed enrolment can’t be withdrawn.');
    }
    if (current.status === 'ACTIVE') {
      await db.update(enrolments).set({ status: 'WITHDRAWN' }).where(eq(enrolments.id, id));
      await recordAudit(db, context, {
        action: 'enrolment.withdrawn',
        entityType: 'enrolment',
        entityId: id,
      });
    }
    return getEnrolment(db, id);
  });
}

export async function changeEnrolmentBatch(
  database: Database,
  jobs: JobQueue,
  context: AuditContext,
  id: string,
  batchId: string | null,
): Promise<Enrolment> {
  return database.transaction(async (tx) => {
    const { db } = tx;
    const current = await lockEnrolment(db, id);
    if (current.batchId !== batchId) {
      if (batchId !== null) await requireActiveBatch(db, batchId);
      await db.update(enrolments).set({ batchId }).where(eq(enrolments.id, id));
      if (batchId !== null) {
        await notifyBatchAdded(tx, jobs, [
          { enrolmentId: id, learnerId: current.learnerId, batchId },
        ]);
      }
      await recordAudit(db, context, {
        action: 'enrolment.batch_changed',
        entityType: 'enrolment',
        entityId: id,
        metadata: { from: current.batchId, to: batchId },
      });
    }
    return getEnrolment(db, id);
  });
}

/**
 * D-26 revised: a learner enrols themselves into a published course, without a batch.
 * Already enrolled is fine. A withdrawn enrolment is restored, with its history and batch,
 * as an Admin's re-enrolment does (D-38).
 */
export async function selfEnrol(
  database: Database,
  context: AuditContext & { actorUserId: string },
  courseId: string,
): Promise<void> {
  const learnerId = context.actorUserId;
  await database.transaction(async ({ db }) => {
    const [course] = await db
      .select({ status: courses.status })
      .from(courses)
      .where(eq(courses.id, courseId))
      .for('share');
    if (course === undefined || course.status === 'DRAFT') {
      throw new AppError(404, 'not-found', 'This course does not exist.');
    }
    if (course.status !== 'PUBLISHED') {
      throw new AppError(409, 'course-not-open', 'This course is no longer taking enrolments.');
    }
    const [created] = await db
      .insert(enrolments)
      .values({ courseId, learnerId, batchId: null, enrolledBy: learnerId })
      .onConflictDoNothing()
      .returning({ id: enrolments.id });
    if (created !== undefined) {
      await recordAudit(db, context, {
        action: 'enrolment.self_enrolled',
        entityType: 'enrolment',
        entityId: created.id,
        metadata: { courseId, learnerId },
      });
      return;
    }
    const [restored] = await db
      .update(enrolments)
      .set({ status: 'ACTIVE' })
      .where(
        and(
          eq(enrolments.courseId, courseId),
          eq(enrolments.learnerId, learnerId),
          eq(enrolments.status, 'WITHDRAWN'),
        ),
      )
      .returning({ id: enrolments.id, batchId: enrolments.batchId });
    if (restored !== undefined) {
      await recordAudit(db, context, {
        action: 'enrolment.self_restored',
        entityType: 'enrolment',
        entityId: restored.id,
        metadata: { courseId, learnerId, batchId: restored.batchId },
      });
    }
  });
}
