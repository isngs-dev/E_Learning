import { and, eq, isNull, lt, or, sql } from 'drizzle-orm';
import type { Logger } from 'pino';
import type { Database } from '../../db/client.ts';
import {
  passwordTokens,
  rateLimits,
  sessions,
  users,
  verifications,
} from '../../db/schema/index.ts';
import type { SendPasswordLinkJob } from '../../jobs/queues.ts';
import type { Mailer } from '../../lib/mailer.ts';
import { purgeEmailCodes } from './email-codes.ts';
import { invitationEmail, passwordResetEmail } from './emails.ts';
import { generateToken, hashToken } from './tokens.ts';

const TOKEN_LIFETIME_MS = {
  INVITATION: 72 * 60 * 60 * 1000,
  PASSWORD_RESET: 60 * 60 * 1000,
} as const;

/** Status a user must have for each link type to be issued. */
const REQUIRED_STATUS = { INVITATION: 'INVITED', PASSWORD_RESET: 'ACTIVE' } as const;

interface JobDependencies {
  database: Database;
  mailer: Mailer;
  publicOrigin: string;
  logger: Pick<Logger, 'info'>;
}

/**
 * Issues a fresh single-use link and emails it. The raw token is generated here and
 * never stored or queued, so it exists only in the email. Earlier links of the same
 * kind are invalidated. On a send failure the job retries with a new token.
 */
export async function sendPasswordLink(
  { database, mailer, publicOrigin, logger }: JobDependencies,
  { userId, purpose }: SendPasswordLinkJob,
): Promise<void> {
  const issued = await database.transaction(async ({ db }) => {
    const [user] = await db
      .select({ name: users.name, email: users.email, status: users.status })
      .from(users)
      .where(eq(users.id, userId))
      .for('update');
    if (user?.status !== REQUIRED_STATUS[purpose]) return null;

    await db
      .update(passwordTokens)
      .set({ usedAt: sql`now()` })
      .where(
        and(
          eq(passwordTokens.userId, userId),
          eq(passwordTokens.purpose, purpose),
          isNull(passwordTokens.usedAt),
        ),
      );
    const token = generateToken();
    await db.insert(passwordTokens).values({
      userId,
      purpose,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + TOKEN_LIFETIME_MS[purpose]),
    });
    return { user, token };
  });

  if (issued === null) {
    logger.info({ userId, purpose }, 'password link skipped: user no longer eligible');
    return;
  }
  // Fragment, not query string: the token is never sent to the server in a page request.
  const link = `${publicOrigin}/set-password#token=${issued.token}`;
  const message =
    purpose === 'INVITATION'
      ? invitationEmail(issued.user.email, issued.user.name, link)
      : passwordResetEmail(issued.user.email, issued.user.name, link);
  await mailer.send(message);
  logger.info({ userId, purpose }, 'password link sent');
}

/** Removes expired sessions, old tokens and stale rate-limit windows. */
export async function purgeExpired({ database }: Pick<JobDependencies, 'database'>): Promise<void> {
  const db = database.db;
  await db.delete(sessions).where(lt(sessions.expiresAt, sql`now()`));
  await db
    .delete(passwordTokens)
    .where(
      or(
        lt(passwordTokens.expiresAt, sql`now() - interval '30 days'`),
        lt(passwordTokens.usedAt, sql`now() - interval '30 days'`),
      ),
    );
  await db.delete(rateLimits).where(lt(rateLimits.windowStartedAt, sql`now() - interval '1 day'`));
  // Abandoned two-step sign-ins (D-35) leave short-lived Better Auth rows behind.
  await db.delete(verifications).where(lt(verifications.expiresAt, sql`now()`));
  await purgeEmailCodes(db);
}
