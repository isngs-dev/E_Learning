import { parseArgs } from 'node:util';
import { InviteUserRequestSchema } from '@elearning/contracts';
import { and, eq, ne } from 'drizzle-orm';
import { pino } from 'pino';
import { z } from 'zod';
import { createDatabase } from '../db/client.ts';
import { users } from '../db/schema/index.ts';
import { startJobQueue } from '../jobs/queue.ts';
import { QUEUES, type SendPasswordLinkJob } from '../jobs/queues.ts';
import { loggerOptions } from '../lib/logger.ts';
import { recordAudit } from '../modules/audit/record.ts';

/**
 * One-time bootstrap of the first Admin (S1.1). Refuses to run when any Admin who is
 * not deactivated already exists. No password is set or printed: the worker emails
 * a single-use set-password link, exactly like any other invitation.
 *
 *   node apps/api/dist/cli/create-admin.js --email admin@example.com --name "Ada Admin"
 */
const { values } = parseArgs({
  options: { email: { type: 'string' }, name: { type: 'string' } },
  strict: true,
});
const input = InviteUserRequestSchema.parse({ ...values, role: 'ADMIN' });
const env = z
  .object({ DATABASE_URL: z.string().min(1), LOG_LEVEL: z.string().default('info') })
  .parse(process.env);
const logger = pino(loggerOptions(env.LOG_LEVEL, 'create-admin'));

const database = createDatabase({
  url: env.DATABASE_URL,
  poolMax: 1,
  applicationName: 'elearning-cli',
  logger,
});
const jobs = await startJobQueue(env.DATABASE_URL, (err) => {
  logger.error({ err }, 'job queue error');
});

try {
  await database.transaction(async (tx) => {
    // Serialise concurrent bootstrap attempts.
    await tx.sql.executeSql('select pg_advisory_xact_lock(hashtext($1))', ['bootstrap-admin']);
    const existing = await tx.db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.role, 'ADMIN'), ne(users.status, 'DEACTIVATED')));
    if (existing.length > 0) {
      throw new Error('An Admin already exists. Use the Users screen to invite further Admins.');
    }
    const [admin] = await tx.db
      .insert(users)
      .values({ name: input.name, email: input.email, role: 'ADMIN', status: 'INVITED' })
      .returning({ id: users.id });
    if (admin === undefined) throw new Error('Admin could not be created');
    const job: SendPasswordLinkJob = { userId: admin.id, purpose: 'INVITATION' };
    await jobs.send(QUEUES.sendPasswordLink, job, tx.sql);
    await recordAudit(
      tx.db,
      { actorUserId: null, requestId: null, ipAddress: null },
      {
        action: 'admin.bootstrapped',
        entityType: 'user',
        entityId: admin.id,
      },
    );
  });
  logger.info(
    { email: input.email },
    'first Admin created; the worker will email a set-password link',
  );
} catch (err) {
  logger.fatal({ err }, 'could not create the first Admin');
  process.exitCode = 1;
} finally {
  await jobs.stop();
  await database.close();
}
