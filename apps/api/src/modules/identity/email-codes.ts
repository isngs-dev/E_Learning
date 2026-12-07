import { randomInt } from 'node:crypto';
import { and, desc, eq, gt, isNotNull, isNull, lt, ne, sql } from 'drizzle-orm';
import type { Logger } from 'pino';
import type { Database, Db } from '../../db/client.ts';
import { emailCodes, users } from '../../db/schema/index.ts';
import type { SendEmailCodeJob } from '../../jobs/queues.ts';
import { AppError } from '../../lib/errors.ts';
import type { Mailer } from '../../lib/mailer.ts';
import { accountExistsEmail, resetCodeEmail, signUpCodeEmail } from './emails.ts';
import { hashPassword, verifyPassword } from './password-hashing.ts';

/** D-47: codes last 15 minutes and survive five wrong tries. */
export const CODE_LIFETIME_MS = 15 * 60 * 1000;
export const MAX_FAILED_ATTEMPTS = 5;

export type CodePurpose = 'SIGN_UP' | 'PASSWORD_RESET';

export const INVALID_CODE = new AppError(
  400,
  'invalid-code',
  'The code is incorrect or has expired. Check the email, or ask for a new code.',
  [{ path: '/code', message: 'The code is incorrect or has expired.' }],
);

/**
 * Opens a new code for an address; earlier unused codes of the same purpose stop working.
 * Returns its id for the worker, which generates the code itself so it is never queued.
 */
export async function openCode(db: Db, purpose: CodePurpose, email: string): Promise<string> {
  await db
    .update(emailCodes)
    .set({ usedAt: sql`now()` })
    .where(
      and(eq(emailCodes.email, email), eq(emailCodes.purpose, purpose), isNull(emailCodes.usedAt)),
    );
  const [row] = await db
    .insert(emailCodes)
    .values({ purpose, email, expiresAt: new Date(Date.now() + CODE_LIFETIME_MS) })
    .returning({ id: emailCodes.id });
  if (row === undefined) throw new Error('email code insert returned nothing');
  return row.id;
}

/**
 * Checks the newest usable code for an address and, when it matches, uses it up and runs
 * `action` in the same transaction. A wrong code counts against the limit (committed even
 * though the call fails); if `action` throws, the code stays usable.
 */
export async function withCode<T>(
  database: Database,
  purpose: CodePurpose,
  email: string,
  code: string,
  action: (db: Db) => Promise<T>,
): Promise<T> {
  const result = await database.transaction(async ({ db }) => {
    const [row] = await db
      .select({
        id: emailCodes.id,
        codeHash: emailCodes.codeHash,
        failed: emailCodes.failedAttempts,
      })
      .from(emailCodes)
      .where(
        and(
          eq(emailCodes.email, email),
          eq(emailCodes.purpose, purpose),
          isNull(emailCodes.usedAt),
          isNotNull(emailCodes.codeHash),
          gt(emailCodes.expiresAt, sql`now()`),
        ),
      )
      .orderBy(desc(emailCodes.createdAt))
      .limit(1)
      .for('update');
    if (row?.codeHash === undefined || row.codeHash === null) return { ok: false as const };
    if (!(await verifyPassword({ hash: row.codeHash, password: code }))) {
      const failed = row.failed + 1;
      await db
        .update(emailCodes)
        .set({
          failedAttempts: failed,
          ...(failed >= MAX_FAILED_ATTEMPTS && { usedAt: sql`now()` }),
        })
        .where(eq(emailCodes.id, row.id));
      return { ok: false as const };
    }
    await db
      .update(emailCodes)
      .set({ usedAt: sql`now()` })
      .where(eq(emailCodes.id, row.id));
    return { ok: true as const, value: await action(db) };
  });
  if (!result.ok) throw INVALID_CODE;
  return result.value;
}

interface CodeJobDependencies {
  database: Database;
  mailer: Mailer;
  publicOrigin: string;
  logger: Pick<Logger, 'info'>;
}

/** A uniformly random 6-digit code. */
export function generateCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

/**
 * Worker: generates the code, stores only its hash, and emails it. Sign-up for an address
 * that already has an account gets an "account exists" email instead, so the API's answer
 * never reveals which addresses are registered. A retry issues a fresh code.
 */
export async function sendEmailCode(
  { database, mailer, publicOrigin, logger }: CodeJobDependencies,
  { codeId }: SendEmailCodeJob,
): Promise<void> {
  const message = await database.transaction(async ({ db }) => {
    const [row] = await db
      .select({ purpose: emailCodes.purpose, email: emailCodes.email })
      .from(emailCodes)
      .where(
        and(
          eq(emailCodes.id, codeId),
          isNull(emailCodes.usedAt),
          gt(emailCodes.expiresAt, sql`now()`),
        ),
      )
      .for('update');
    if (row === undefined) return null;
    const [user] = await db
      .select({ name: users.name })
      .from(users)
      .where(and(eq(users.email, row.email), ne(users.status, 'DEACTIVATED')));

    if (row.purpose === 'SIGN_UP' && user !== undefined) {
      await db
        .update(emailCodes)
        .set({ usedAt: sql`now()` })
        .where(eq(emailCodes.id, codeId));
      return accountExistsEmail(row.email, user.name, `${publicOrigin}/forgot-password`);
    }
    if (row.purpose === 'PASSWORD_RESET' && user === undefined) return null;

    const code = generateCode();
    await db
      .update(emailCodes)
      .set({ codeHash: await hashPassword(code) })
      .where(eq(emailCodes.id, codeId));
    return row.purpose === 'SIGN_UP'
      ? signUpCodeEmail(row.email, code)
      : resetCodeEmail(row.email, user?.name ?? '', code);
  });
  if (message === null) {
    logger.info({ codeId }, 'email code skipped: no longer needed');
    return;
  }
  await mailer.send(message);
  logger.info({ codeId }, 'email code sent');
}

/** Maintenance: codes are only useful for 15 minutes; keep a day for support questions. */
export async function purgeEmailCodes(db: Db): Promise<void> {
  await db.delete(emailCodes).where(lt(emailCodes.createdAt, sql`now() - interval '1 day'`));
}
