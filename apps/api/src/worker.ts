import { PgBoss } from 'pg-boss';
import { pino } from 'pino';
import { loadConfig } from './config/env.ts';
import { JOB_SCHEMA } from './db/migrate.ts';
import { loggerOptions } from './lib/logger.ts';

/**
 * Background job worker. Runs as a separate process from the same image as the API.
 * Uses the runtime role: the job schema is installed by `db:migrate`, never here.
 * Job handlers are registered by the sprints that introduce them.
 */
const config = loadConfig();
const logger = pino(loggerOptions(config.LOG_LEVEL, 'worker'));

const boss = new PgBoss({
  connectionString: config.DATABASE_URL,
  schema: JOB_SCHEMA,
  application_name: 'elearning-worker',
  migrate: false,
  createSchema: false,
});
boss.on('error', (err) => {
  logger.error({ err }, 'job queue error');
});

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'worker shutting down');
  await boss.stop({ graceful: true, timeout: 30_000 });
  logger.info('worker stopped');
}
process.once('SIGTERM', () => void shutdown('SIGTERM'));
process.once('SIGINT', () => void shutdown('SIGINT'));

try {
  await boss.start();
  logger.info('worker started');
} catch (err) {
  logger.fatal({ err }, 'worker failed to start');
  process.exitCode = 1;
}
