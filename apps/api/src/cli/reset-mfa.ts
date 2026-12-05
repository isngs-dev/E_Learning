import { parseArgs } from 'node:util';
import { EmailSchema } from '@elearning/contracts';
import { pino } from 'pino';
import { z } from 'zod';
import { createDatabase } from '../db/client.ts';
import { loggerOptions } from '../lib/logger.ts';
import { resetSecondFactor } from '../modules/identity/mfa-reset.ts';

/**
 * Removes a user's authenticator app and recovery codes, and signs them out everywhere
 * (runbook: MFA reset). Confirm the person's identity out of band before running it.
 *
 *   node apps/api/dist/cli/reset-mfa.js --email admin@example.com
 */
const { values } = parseArgs({ options: { email: { type: 'string' } }, strict: true });
const email = EmailSchema.parse(values.email);
const env = z
  .object({ DATABASE_URL: z.string().min(1), LOG_LEVEL: z.string().default('info') })
  .parse(process.env);
const logger = pino(loggerOptions(env.LOG_LEVEL, 'reset-mfa'));
const database = createDatabase({
  url: env.DATABASE_URL,
  poolMax: 1,
  applicationName: 'elearning-cli',
  logger,
});

try {
  const outcome = await resetSecondFactor(database, email);
  if (outcome === 'not-found') {
    logger.error({ email }, 'no user with this email address');
    process.exitCode = 1;
  } else {
    logger.info({ email }, 'two-step sign-in reset; the user sets it up again at next sign-in');
  }
} catch (err) {
  logger.fatal({ err }, 'could not reset two-step sign-in');
  process.exitCode = 1;
} finally {
  await database.close();
}
