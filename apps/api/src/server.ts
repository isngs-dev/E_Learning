import cluster from 'node:cluster';
import { pino } from 'pino';
import { buildApp } from './app.ts';
import { loadConfig } from './config/env.ts';
import { createDatabase } from './db/client.ts';
import { startJobQueue } from './jobs/queue.ts';
import { loggerOptions } from './lib/logger.ts';

const config = loadConfig();
const logger = pino(loggerOptions(config.LOG_LEVEL, 'api'));

if (cluster.isPrimary && config.WEB_CONCURRENCY > 1) {
  supervise(config.WEB_CONCURRENCY);
} else {
  await serve();
}

/**
 * Runs `count` API processes sharing the port (WEB_CONCURRENCY). One that dies after it
 * started listening is replaced; one that fails to start stops the whole instance, so the
 * platform restarts it as it would a single process.
 */
function supervise(count: number): void {
  let stopping = false;
  const listening = new Set<number>();
  cluster.on('listening', (worker) => listening.add(worker.id));
  cluster.on('exit', (worker, code, signal) => {
    const started = listening.delete(worker.id);
    if (stopping) return;
    logger.error({ pid: worker.process.pid, code, signal }, 'API process exited');
    if (started) {
      cluster.fork();
    } else {
      stopping = true;
      process.exitCode = 1;
      for (const other of Object.values(cluster.workers ?? {})) other?.kill();
    }
  });
  const stop = (signal: NodeJS.Signals) => {
    stopping = true;
    for (const worker of Object.values(cluster.workers ?? {})) worker?.process.kill(signal);
  };
  process.once('SIGTERM', () => {
    stop('SIGTERM');
  });
  process.once('SIGINT', () => {
    stop('SIGINT');
  });
  for (let i = 0; i < count; i += 1) cluster.fork();
  logger.info({ processes: count }, 'API processes starting');
}

async function serve(): Promise<void> {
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
}
