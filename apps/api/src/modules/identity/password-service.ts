import { and, eq, gt, isNull, ne, sql } from 'drizzle-orm';
import type { Database } from '../../db/client.ts';
import type { Db } from '../../db/client.ts';
import { accounts, passwordTokens, sessions, users } from '../../db/schema/index.ts';
import { AppError } from '../../lib/errors.ts';
import { recordAudit, type AuditContext } from '../audit/record.ts';
import { hashPassword, verifyPassword } from './password-hashing.ts';
import { checkPasswordPolicy, PASSWORD_POLICY_MESSAGES } from './password-policy.ts';
import { hashToken } from './tokens.ts';

export class PasswordPolicyError extends AppError {
  constructor(field: string, message: string) {
    super(400, 'validation-failed', message, [{ path: field, message }]);
  }
}

const INVALID_LINK = new AppError(400, 'invalid-link', 'This link is invalid or has expired.');

export function assertPolicy(field: string, password: string, email: string): void {
  const result = checkPasswordPolicy(password, email);
  if (!result.ok) throw new PasswordPolicyError(field, PASSWORD_POLICY_MESSAGES[result.reason]);
}

/** Looks up a usable token without consuming it (for showing the right form). */
export async function inspectPasswordToken(database: Database, token: string) {
  const [row] = await database.db
    .select({ purpose: passwordTokens.purpose })
    .from(passwordTokens)
    .innerJoin(users, eq(users.id, passwordTokens.userId))
    .where(
      and(
        eq(passwordTokens.tokenHash, hashToken(token)),
        isNull(passwordTokens.usedAt),
        gt(passwordTokens.expiresAt, sql`now()`),
        ne(users.status, 'DEACTIVATED'),
      ),
    );
  return row ?? null;
}

/**
 * Sets a password from an invitation or reset link. The token is consumed only once
 * the new password passes policy, so a rejected attempt does not burn the link.
 * All other outstanding links and every session of the user are revoked.
 */
export async function setPasswordWithToken(
  database: Database,
  context: AuditContext,
  token: string,
  password: string,
): Promise<void> {
  await database.transaction(async ({ db }) => {
    const [row] = await db
      .select({
        tokenId: passwordTokens.id,
        purpose: passwordTokens.purpose,
        userId: users.id,
        email: users.email,
        status: users.status,
      })
      .from(passwordTokens)
      .innerJoin(users, eq(users.id, passwordTokens.userId))
      .where(
        and(
          eq(passwordTokens.tokenHash, hashToken(token)),
          isNull(passwordTokens.usedAt),
          gt(passwordTokens.expiresAt, sql`now()`),
        ),
      )
      .for('update');
    if (row === undefined || row.status === 'DEACTIVATED') throw INVALID_LINK;

    assertPolicy('/password', password, row.email);
    await applyNewPassword(db, context, row.userId, password, row.purpose);
  });
}

/**
 * Stores a new password (already policy-checked) and proves the email address: retires
 * every outstanding link, activates an invited account and ends every session.
 */
export async function applyNewPassword(
  db: Db,
  context: AuditContext,
  userId: string,
  password: string,
  purpose: 'INVITATION' | 'PASSWORD_RESET',
): Promise<void> {
  const passwordHash = await hashPassword(password);
  await db
    .update(passwordTokens)
    .set({ usedAt: sql`now()` })
    .where(and(eq(passwordTokens.userId, userId), isNull(passwordTokens.usedAt)));
  await db
    .insert(accounts)
    .values({ userId, accountId: userId, providerId: 'credential', password: passwordHash })
    .onConflictDoUpdate({
      target: [accounts.providerId, accounts.accountId],
      set: { password: passwordHash, updatedAt: sql`now()` },
    });
  await db
    .update(users)
    .set({
      emailVerified: true,
      status: sql`case when ${users.status} = 'INVITED' then 'ACTIVE'::user_status else ${users.status} end`,
    })
    .where(eq(users.id, userId));
  await db.delete(sessions).where(eq(sessions.userId, userId));
  await recordAudit(
    db,
    { ...context, actorUserId: userId },
    { action: 'auth.password.set', entityType: 'user', entityId: userId, metadata: { purpose } },
  );
}

/** Changes the signed-in user's password; their other sessions are revoked. */
export async function changePassword(
  database: Database,
  context: AuditContext,
  input: {
    userId: string;
    email: string;
    sessionId: string;
    currentPassword: string;
    newPassword: string;
  },
): Promise<void> {
  const [account] = await database.db
    .select({ id: accounts.id, password: accounts.password })
    .from(accounts)
    .where(and(eq(accounts.userId, input.userId), eq(accounts.providerId, 'credential')));
  const stored = account?.password ?? null;
  const valid =
    stored !== null && (await verifyPassword({ hash: stored, password: input.currentPassword }));
  if (account === undefined || !valid)
    throw new PasswordPolicyError('/currentPassword', 'Your current password is incorrect.');

  assertPolicy('/newPassword', input.newPassword, input.email);
  const passwordHash = await hashPassword(input.newPassword);

  await database.transaction(async ({ db }) => {
    await db
      .update(accounts)
      .set({ password: passwordHash, updatedAt: sql`now()` })
      .where(eq(accounts.id, account.id));
    await db
      .delete(sessions)
      .where(and(eq(sessions.userId, input.userId), ne(sessions.id, input.sessionId)));
    await recordAudit(db, context, {
      action: 'auth.password.changed',
      entityType: 'user',
      entityId: input.userId,
    });
  });
}
