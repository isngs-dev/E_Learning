import type { InviteUserRequest, UserListQuerySchema, UserSummary } from '@elearning/contracts';
import { and, asc, count, desc, eq, ilike, isNull, or, sql, type SQL } from 'drizzle-orm';
import type { z } from 'zod';
import type { Database, Db } from '../../db/client.ts';
import { accounts, passwordTokens, sessions, users } from '../../db/schema/index.ts';
import type { JobQueue } from '../../jobs/queue.ts';
import { QUEUES, type SendPasswordLinkJob } from '../../jobs/queues.ts';
import { AppError } from '../../lib/errors.ts';
import { likePattern } from '../../lib/sql.ts';
import { recordAudit, type AuditContext } from '../audit/record.ts';

type UserListQuery = z.infer<typeof UserListQuerySchema>;

const summaryColumns = {
  id: users.id,
  name: users.name,
  email: users.email,
  role: users.role,
  status: users.status,
  lastSignInAt: users.lastSignInAt,
  createdAt: users.createdAt,
};

type SummaryRow = Omit<UserSummary, 'lastSignInAt' | 'createdAt'> & {
  lastSignInAt: Date | null;
  createdAt: Date;
};

function toSummary(row: SummaryRow): UserSummary {
  return {
    ...row,
    lastSignInAt: row.lastSignInAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

const NOT_FOUND = new AppError(404, 'user-not-found', 'This user does not exist.');

const SORT_COLUMNS = {
  name: users.name,
  email: users.email,
  createdAt: users.createdAt,
  lastSignInAt: users.lastSignInAt,
};

export async function listUsers(database: Database, query: UserListQuery) {
  const filters: SQL[] = [];
  if (query.role) filters.push(eq(users.role, query.role));
  if (query.status) filters.push(eq(users.status, query.status));
  if (query.search) {
    const pattern = likePattern(query.search);
    const match = or(ilike(users.name, pattern), ilike(users.email, pattern));
    if (match) filters.push(match);
  }
  const where = filters.length > 0 ? and(...filters) : undefined;
  const direction = query.direction === 'asc' ? asc : desc;
  const offset = (query.page - 1) * query.pageSize;

  const [rows, totals] = await Promise.all([
    database.db
      .select(summaryColumns)
      .from(users)
      .where(where)
      .orderBy(sql`${direction(SORT_COLUMNS[query.sort])} nulls last`, asc(users.id))
      .limit(query.pageSize)
      .offset(offset),
    database.db.select({ total: count() }).from(users).where(where),
  ]);
  return {
    items: rows.map(toSummary),
    page: query.page,
    pageSize: query.pageSize,
    total: totals[0]?.total ?? 0,
  };
}

/** Creates an invited user and queues the invitation email in the same transaction. */
export async function inviteUser(
  database: Database,
  jobs: JobQueue,
  context: AuditContext,
  input: InviteUserRequest,
): Promise<UserSummary> {
  return database.transaction(async (tx) => {
    const [created] = await tx.db
      .insert(users)
      .values({ name: input.name, email: input.email, role: input.role, status: 'INVITED' })
      .onConflictDoNothing({ target: users.email })
      .returning(summaryColumns);
    if (created === undefined) {
      throw new AppError(409, 'email-in-use', 'A user with this email address already exists.', [
        { path: '/email', message: 'A user with this email address already exists.' },
      ]);
    }
    const job: SendPasswordLinkJob = { userId: created.id, purpose: 'INVITATION' };
    await jobs.send(QUEUES.sendPasswordLink, job, tx.sql);
    await recordAudit(tx.db, context, {
      action: 'user.invited',
      entityType: 'user',
      entityId: created.id,
      metadata: { role: created.role },
    });
    return toSummary(created);
  });
}

async function lockUser(db: Db, id: string) {
  const [row] = await db.select(summaryColumns).from(users).where(eq(users.id, id)).for('update');
  if (row === undefined) throw NOT_FOUND;
  return row;
}

/**
 * Deactivates a user, revoking all sessions and outstanding links immediately.
 * Admin rows are locked in a fixed order so concurrent deactivations cannot
 * leave the platform without an active Admin.
 */
export async function deactivateUser(
  database: Database,
  context: AuditContext & { actorUserId: string },
  id: string,
): Promise<UserSummary> {
  if (id === context.actorUserId) {
    throw new AppError(409, 'cannot-deactivate-self', 'You cannot deactivate your own account.');
  }
  return database.transaction(async ({ db }) => {
    const [preview] = await db.select({ role: users.role }).from(users).where(eq(users.id, id));
    if (preview === undefined) throw NOT_FOUND;
    if (preview.role === 'ADMIN') {
      const activeAdmins = await db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.role, 'ADMIN'), eq(users.status, 'ACTIVE')))
        .orderBy(asc(users.id))
        .for('update');
      if (!activeAdmins.some((admin) => admin.id === context.actorUserId)) {
        throw new AppError(403, 'forbidden', 'You do not have permission to do this.');
      }
    }
    const target = await lockUser(db, id);
    if (target.status === 'DEACTIVATED') return toSummary(target);

    const [updated] = await db
      .update(users)
      .set({ status: 'DEACTIVATED' })
      .where(eq(users.id, id))
      .returning(summaryColumns);
    await db
      .update(passwordTokens)
      .set({ usedAt: sql`now()` })
      .where(and(eq(passwordTokens.userId, id), isNull(passwordTokens.usedAt)));
    await db.delete(sessions).where(eq(sessions.userId, id));
    await recordAudit(db, context, {
      action: 'user.deactivated',
      entityType: 'user',
      entityId: id,
    });
    if (updated === undefined) throw NOT_FOUND;
    return toSummary(updated);
  });
}

/** Reactivates a user: ACTIVE if they have set a password, otherwise back to INVITED. */
export async function reactivateUser(
  database: Database,
  context: AuditContext,
  id: string,
): Promise<UserSummary> {
  return database.transaction(async ({ db }) => {
    const target = await lockUser(db, id);
    if (target.status !== 'DEACTIVATED') return toSummary(target);
    const [credential] = await db
      .select({ id: accounts.id })
      .from(accounts)
      .where(and(eq(accounts.userId, id), eq(accounts.providerId, 'credential')));
    const [updated] = await db
      .update(users)
      .set({ status: credential === undefined ? 'INVITED' : 'ACTIVE' })
      .where(eq(users.id, id))
      .returning(summaryColumns);
    await recordAudit(db, context, {
      action: 'user.reactivated',
      entityType: 'user',
      entityId: id,
    });
    if (updated === undefined) throw NOT_FOUND;
    return toSummary(updated);
  });
}

export async function resendInvitation(
  database: Database,
  jobs: JobQueue,
  context: AuditContext,
  id: string,
): Promise<UserSummary> {
  return database.transaction(async (tx) => {
    const target = await lockUser(tx.db, id);
    if (target.status !== 'INVITED') {
      throw new AppError(
        409,
        'not-invited',
        'Only users with a pending invitation can be sent a new one.',
      );
    }
    const job: SendPasswordLinkJob = { userId: id, purpose: 'INVITATION' };
    await jobs.send(QUEUES.sendPasswordLink, job, tx.sql);
    await recordAudit(tx.db, context, {
      action: 'user.invitation_resent',
      entityType: 'user',
      entityId: id,
    });
    return toSummary(target);
  });
}

export async function getUser(database: Database, id: string): Promise<UserSummary> {
  const [row] = await database.db.select(summaryColumns).from(users).where(eq(users.id, id));
  if (row === undefined) throw NOT_FOUND;
  return toSummary(row);
}

/** Changes a user's display name. Email is the sign-in identity and stays fixed (D-39). */
export async function renameUser(
  database: Database,
  context: AuditContext,
  id: string,
  name: string,
): Promise<UserSummary> {
  return database.transaction(async ({ db }) => {
    const target = await lockUser(db, id);
    if (target.name === name) return toSummary(target);
    const [updated] = await db
      .update(users)
      .set({ name })
      .where(eq(users.id, id))
      .returning(summaryColumns);
    await recordAudit(db, context, { action: 'user.renamed', entityType: 'user', entityId: id });
    if (updated === undefined) throw NOT_FOUND;
    return toSummary(updated);
  });
}
