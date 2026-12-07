import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { PgBoss } from 'pg-boss';
import { pino, type Logger } from 'pino';
import { z } from 'zod';
import { QUEUE_OPTIONS } from '../jobs/queues.ts';
import { loggerOptions } from '../lib/logger.ts';
import { connectionOptions } from './tls.ts';

/** Same relative location from src/db and dist/db. */
const MIGRATIONS_FOLDER = fileURLToPath(new URL('../../drizzle', import.meta.url));
export const JOB_SCHEMA = 'pgboss';

const ROLE_NAME = /^[a-z_][a-z0-9_]{0,62}$/;

/** Tables whose rows must never change once written (Security.md §6, §9). */
const APPEND_ONLY_TABLES = ['audit_events', 'response_grades', 'attempt_grants'];

export interface MigrationOptions {
  migratorUrl: string;
  /** Role that receives DML-only privileges. Omit when the platform uses a single role. */
  runtimeRole?: string | undefined;
  logger: Pick<Logger, 'info'>;
}

/**
 * Applies schema migrations with the migrator role, installs/upgrades the job-queue
 * schema, and grants the runtime role DML (never DDL) privileges.
 */
export async function runMigrations({ migratorUrl, runtimeRole, logger }: MigrationOptions) {
  if (runtimeRole !== undefined && !ROLE_NAME.test(runtimeRole)) {
    throw new Error('DATABASE_RUNTIME_ROLE is not a valid role name');
  }
  const role = runtimeRole === undefined ? undefined : `"${runtimeRole}"`;
  const pool = new pg.Pool({ ...connectionOptions(migratorUrl), max: 1 });
  try {
    if (role) {
      await pool.query(`
        GRANT USAGE ON SCHEMA public TO ${role};
        ALTER DEFAULT PRIVILEGES IN SCHEMA public
          GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${role};
        ALTER DEFAULT PRIVILEGES IN SCHEMA public
          GRANT USAGE, SELECT ON SEQUENCES TO ${role};
      `);
    }

    await migrate(drizzle({ client: pool }), { migrationsFolder: MIGRATIONS_FOLDER });
    logger.info('schema migrations applied');

    const boss = new PgBoss({
      ...connectionOptions(migratorUrl),
      schema: JOB_SCHEMA,
      migrate: true,
      createSchema: true,
      supervise: false,
      schedule: false,
    });
    await boss.start();
    for (const [name, options] of Object.entries(QUEUE_OPTIONS)) {
      if ((await boss.getQueue(name)) === null) await boss.createQueue(name, options);
      else await boss.updateQueue(name, options);
    }
    await boss.stop({ graceful: false });
    logger.info('job queue schema and queues ready');

    if (role) {
      const { rows } = await pool.query<{ db: string }>('select current_database() as db');
      const database = rows[0]?.db;
      if (database === undefined) throw new Error('could not determine current database');
      await pool.query(`
        GRANT CONNECT ON DATABASE "${database}" TO ${role};
        GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${role};
        GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${role};
        GRANT USAGE ON SCHEMA ${JOB_SCHEMA} TO ${role};
        GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ${JOB_SCHEMA} TO ${role};
        GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA ${JOB_SCHEMA} TO ${role};
        GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA ${JOB_SCHEMA} TO ${role};
        ALTER DEFAULT PRIVILEGES IN SCHEMA ${JOB_SCHEMA}
          GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${role};
      `);
      for (const table of APPEND_ONLY_TABLES) {
        await pool.query(`REVOKE UPDATE, DELETE, TRUNCATE ON public.${table} FROM ${role}`);
      }
      logger.info({ role: runtimeRole }, 'runtime privileges granted');
    }
  } finally {
    await pool.end();
  }
}

if (import.meta.main) {
  const env = z
    .object({
      DATABASE_MIGRATOR_URL: z.url({ protocol: /^postgres(ql)?$/ }),
      DATABASE_RUNTIME_ROLE: z.string().optional(),
      LOG_LEVEL: z.string().default('info'),
    })
    .parse(process.env);
  const logger = pino(loggerOptions(env.LOG_LEVEL, 'migrate'));
  runMigrations({
    migratorUrl: env.DATABASE_MIGRATOR_URL,
    runtimeRole: env.DATABASE_RUNTIME_ROLE,
    logger,
  }).catch((err: unknown) => {
    logger.fatal({ err }, 'migration failed');
    process.exitCode = 1;
  });
}
