import { pino } from 'pino';
import { buildApp } from './app.ts';
import { loadConfig } from './config/env.ts';
import { createDatabase } from './db/client.ts';
import { startJobQueue } from './jobs/queue.ts';
import { loggerOptions } from './lib/logger.ts';

const config = loadConfig();
const logger = pino(loggerOptions(config.LOG_LEVEL, 'api'));
const database = createDatabase({
  url: config.DATABASE_URL,
  poolMax: config.DATABASE_POOL_MAX,
  applicationName: 'elearning-api',
  logger,
});
const jobs = await startJobQueue(config.DATABASE_URL, (err) => {
  logger.error({ err }, 'job queue error');
});
const app = await buildApp({ config, database, jobs });

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info({ signal }, 'shutting down');
  await app.close();
}
process.once('SIGTERM', () => void shutdown('SIGTERM'));
process.once('SIGINT', () => void shutdown('SIGINT'));

try {
  await app.listen({ host: config.HOST, port: config.PORT });
} catch (err) {
  app.log.fatal({ err }, 'failed to start');
  await app.close();
  process.exitCode = 1;
}
