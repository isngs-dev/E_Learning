import { PgBoss } from 'pg-boss';
import { pino } from 'pino';
import { loadWorkerConfig } from './config/env.ts';
import { createDatabase } from './db/client.ts';
import { JOB_SCHEMA } from './db/migrate.ts';
import { connectionOptions } from './db/tls.ts';
import {
  type AiAnalyseJob,
  type NotifyBatchAddedJob,
  QUEUES,
  type SendEmailCodeJob,
  type SendPasswordLinkJob,
  type VerifyUploadJob,
} from './jobs/queues.ts';
import type { JobQueue } from './jobs/queue.ts';
import { loggerOptions } from './lib/logger.ts';
import { createMailer } from './lib/mailer.ts';
import { clamavScanner, skipScan } from './lib/malware-scan.ts';
import { createStorage } from './lib/storage.ts';
import { anthropicProvider } from './modules/ai/provider.ts';
import { gradeWrittenAnswers, queueCompletionAnalyses, runAnalysis } from './modules/ai/service.ts';
import { expireOverdue } from './modules/attempts/service.ts';
import { purgeAbandonedUploads, verifyUpload } from './modules/courses/uploads.ts';
import { sendEmailCode } from './modules/identity/email-codes.ts';
import { purgeExpired, sendPasswordLink } from './modules/identity/jobs.ts';
import { sendBatchAddedEmail } from './modules/notifications/service.ts';

/**
 * Background job worker. Runs as a separate process from the same image as the API.
 * Uses the runtime role: the job schema and queues are installed by `db:migrate`.
 */
const config = loadWorkerConfig();
const logger = pino(loggerOptions(config.LOG_LEVEL, 'worker'));
const database = createDatabase({
  url: config.DATABASE_URL,
  poolMax: 5,
  applicationName: 'elearning-worker',
  logger,
});
const mailer = createMailer(config);
const storage = createStorage(config);

const boss = new PgBoss({
  ...connectionOptions(config.DATABASE_URL),
  schema: JOB_SCHEMA,
  application_name: 'elearning-worker-jobs',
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
  mailer.close();
  await database.close();
  logger.info('worker stopped');
}
process.once('SIGTERM', () => void shutdown('SIGTERM'));
process.once('SIGINT', () => void shutdown('SIGINT'));

try {
  await boss.start();
  const deps = { database, mailer, publicOrigin: config.PUBLIC_ORIGIN, logger };
  await boss.work<SendPasswordLinkJob>(QUEUES.sendPasswordLink, async ([job]) => {
    if (job) await sendPasswordLink(deps, job.data);
  });
  await boss.work<SendEmailCodeJob>(QUEUES.sendEmailCode, async ([job]) => {
    if (job) await sendEmailCode(deps, job.data);
  });
  await boss.work<NotifyBatchAddedJob>(QUEUES.notifyBatchAdded, async ([job]) => {
    if (job) await sendBatchAddedEmail(deps, job.data);
  });
  await boss.work(QUEUES.purgeExpired, () => purgeExpired(deps));
  await boss.schedule(QUEUES.purgeExpired, '17 * * * *');
  const uploadDeps = { database, storage, logger };
  const scan =
    config.MALWARE_SCAN === 'clamav'
      ? clamavScanner({ host: config.CLAMAV_HOST, port: config.CLAMAV_PORT })
      : skipScan;
  if (config.MALWARE_SCAN === 'off') logger.warn('malware scanning is off (development only)');
  await boss.work<VerifyUploadJob>(QUEUES.verifyUpload, async ([job]) => {
    if (job) await verifyUpload({ ...uploadDeps, scan }, job.data);
  });
  await boss.work(QUEUES.purgeUploads, () => purgeAbandonedUploads(uploadDeps));
  await boss.schedule(QUEUES.purgeUploads, '41 * * * *');
  // Timed attempts whose learner left are submitted within about a minute of the deadline.
  await boss.work(QUEUES.expireAttempts, async () => {
    const expired = await expireOverdue(database);
    if (expired > 0) logger.info({ expired }, 'timed-out attempts submitted');
  });
  await boss.schedule(QUEUES.expireAttempts, '* * * * *');
  // AI analysis (ADR 0007). With AI_ENABLED false, queued analyses are stored as unavailable.
  const aiDeps = {
    database,
    provider: anthropicProvider(config.AI_MODEL, config.ANTHROPIC_API_KEY),
    settings: { enabled: config.AI_ENABLED, monthlyBudgetUsd: config.AI_MONTHLY_BUDGET_USD },
    logger,
  };
  await boss.work<AiAnalyseJob>(QUEUES.aiAnalyse, async ([job]) => {
    if (job) await runAnalysis(aiDeps, job.data);
  });
  // Course-completion analyses (D-05 revised), shown to the learner without review.
  const jobs: JobQueue = {
    async send(name, data, tx) {
      await boss.send(name, data, tx === undefined ? {} : { db: tx });
    },
    stop: () => Promise.resolve(),
  };
  await boss.work(QUEUES.aiCompletions, async () => {
    const queued = await queueCompletionAnalyses(database, jobs, aiDeps.settings);
    if (queued > 0) logger.info({ queued }, 'course-completion analyses queued');
  });
  await boss.schedule(QUEUES.aiCompletions, '* * * * *');
  // Written answers marked by AI, final without review (D-49); failures stay with an Admin.
  await boss.work(QUEUES.aiMarking, async () => {
    const graded = await gradeWrittenAnswers(aiDeps);
    if (graded > 0) logger.info({ graded }, 'attempts marked by AI');
  });
  await boss.schedule(QUEUES.aiMarking, '* * * * *');
  logger.info('worker started');
} catch (err) {
  logger.fatal({ err }, 'worker failed to start');
  process.exitCode = 1;
  await shutdown('startup-failure');
}
