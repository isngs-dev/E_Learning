import { eq } from 'drizzle-orm';
import type { Database } from '../../db/client.ts';
import { sessions, twoFactors, users } from '../../db/schema/index.ts';
import { recordAudit } from '../audit/record.ts';

export type MfaResetOutcome = 'reset' | 'not-found';

/**
 * Operator recovery for an Admin who lost both the authenticator and the recovery codes
 * (D-35). Removes the factor and signs the user out everywhere; the next sign-in asks
 * them to set up a new authenticator. Audited with no actor: it runs outside the app.
 */
export async function resetSecondFactor(
  database: Database,
  email: string,
): Promise<MfaResetOutcome> {
  return database.transaction(async ({ db }) => {
    const [user] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .for('update');
    if (user === undefined) return 'not-found';
    await db.delete(twoFactors).where(eq(twoFactors.userId, user.id));
    await db.update(users).set({ twoFactorEnabled: false }).where(eq(users.id, user.id));
    await db.delete(sessions).where(eq(sessions.userId, user.id));
    await recordAudit(
      db,
      { actorUserId: null, requestId: null, ipAddress: null },
      { action: 'auth.two_factor.reset', entityType: 'user', entityId: user.id },
    );
    return 'reset';
  });
}
