import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { PgBoss } from 'pg-boss';
import { afterAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { loadConfig } from '../src/config/env.ts';
import { createDatabase } from '../src/db/client.ts';
import { JOB_SCHEMA } from '../src/db/migrate.ts';
import type { JobQueue } from '../src/jobs/queue.ts';
import { testEnv, testStorageEnv } from './env.ts';

const silentLogger = { error: () => undefined };
const noJobs: JobQueue = { send: () => Promise.resolve(), stop: () => Promise.resolve() };

describe('runtime database role', () => {
  const pool = new pg.Pool({ connectionString: testEnv.TEST_DATABASE_URL, max: 1 });
  afterAll(() => pool.end());

  it('connects to the test database', async () => {
    const { rows } = await pool.query<{ db: string; usr: string }>(
      'select current_database() as db, current_user as usr',
    );
    expect(rows[0]).toEqual({ db: 'elearning_test', usr: testEnv.DATABASE_RUNTIME_ROLE });
  });

  it('cannot run DDL (least privilege)', async () => {
    await expect(pool.query('create table should_not_exist (id int)')).rejects.toThrow(
      /permission denied/,
    );
  });

  it('can use the citext extension installed by migrations', async () => {
    const { rows } = await pool.query<{ equal: boolean }>(
      "select 'Learner@Example.com'::citext = 'learner@example.com'::citext as equal",
    );
    expect(rows[0]?.equal).toBe(true);
  });
});

describe('job queue', () => {
  it('starts and stops on the runtime role without installing schema', async () => {
    const boss = new PgBoss({
      connectionString: testEnv.TEST_DATABASE_URL,
      schema: JOB_SCHEMA,
      migrate: false,
      createSchema: false,
      supervise: false,
      schedule: false,
    });
    const errors: unknown[] = [];
    boss.on('error', (err) => errors.push(err));
    await boss.start();
    await boss.stop({ graceful: false });
    expect(errors).toEqual([]);
  });
});

describe('readiness against a real database', () => {
  const config = loadConfig({
    DATABASE_URL: testEnv.TEST_DATABASE_URL,
    LOG_LEVEL: 'silent',
    NODE_ENV: 'test',
    PUBLIC_ORIGIN: 'http://localhost:3100',
    AUTH_SECRET: randomBytes(32).toString('base64url'),
    ADMIN_MFA_REQUIRED: 'false',
    ...testStorageEnv,
  });

  it('returns 200 when the database is reachable', async () => {
    const database = createDatabase({
      url: testEnv.TEST_DATABASE_URL,
      poolMax: 2,
      applicationName: 'test',
      logger: silentLogger,
    });
    const app = await buildApp({ config, database, jobs: noJobs });
    const res = await app.inject({ method: 'GET', url: '/health/ready' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok', checks: { database: 'ok' } });
    await app.close();
  });

  it('returns 503 when the database is unreachable', async () => {
    const unreachable = new URL(testEnv.TEST_DATABASE_URL);
    unreachable.port = '1';
    const database = createDatabase({
      url: unreachable.toString(),
      poolMax: 1,
      applicationName: 'test',
      logger: silentLogger,
    });
    const app = await buildApp({ config, database, jobs: noJobs });
    const res = await app.inject({ method: 'GET', url: '/health/ready' });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ status: 'unavailable', checks: { database: 'unavailable' } });
    await app.close();
  });
});
