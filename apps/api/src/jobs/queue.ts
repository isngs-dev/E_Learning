import { PgBoss } from 'pg-boss';
import type { SqlExecutor } from '../db/client.ts';
import { JOB_SCHEMA } from '../db/migrate.ts';
import { connectionOptions } from '../db/tls.ts';

/** Enqueues background jobs. Pass `tx` to enqueue atomically with a database transaction. */
export interface JobQueue {
  send(name: string, data: object, tx?: SqlExecutor): Promise<void>;
  stop(): Promise<void>;
}

/** Producer-only connection: no polling, supervision or scheduling in API processes. */
export async function startJobQueue(
  connectionString: string,
  onError: (err: Error) => void,
): Promise<JobQueue> {
  const boss = new PgBoss({
    ...connectionOptions(connectionString),
    schema: JOB_SCHEMA,
    application_name: 'elearning-api-jobs',
    max: 2,
    migrate: false,
    createSchema: false,
    supervise: false,
    schedule: false,
  });
  boss.on('error', onError);
  await boss.start();
  return {
    async send(name, data, tx) {
      await boss.send(name, data, tx === undefined ? {} : { db: tx });
    },
    stop: () => boss.stop({ graceful: true, timeout: 10_000 }),
  };
}
