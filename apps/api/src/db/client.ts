import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import type { Logger } from 'pino';
import * as schema from './schema/index.ts';
import { connectionOptions } from './tls.ts';

export interface DatabaseOptions {
  url: string;
  poolMax: number;
  applicationName: string;
  logger: Pick<Logger, 'error'>;
}

export type Db = NodePgDatabase<typeof schema>;

/** Runs raw SQL on the same connection; used to enqueue jobs inside a transaction. */
export interface SqlExecutor {
  executeSql(text: string, values?: unknown[]): Promise<{ rows: unknown[] }>;
}

export interface Transaction {
  db: Db;
  sql: SqlExecutor;
}

export type Database = ReturnType<typeof createDatabase>;

const PING_TIMEOUT_MS = 2_000;

export function createDatabase({ url, poolMax, applicationName, logger }: DatabaseOptions) {
  const pool = new pg.Pool({
    ...connectionOptions(url),
    max: poolMax,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
    application_name: applicationName,
  });
  // An idle client losing its connection must not crash the process.
  pool.on('error', (err) => {
    logger.error({ err }, 'idle database client error');
  });

  const db: Db = drizzle({ client: pool, schema, casing: 'snake_case' });

  async function ping(): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<false>((resolve) => {
      timer = setTimeout(() => {
        resolve(false);
      }, PING_TIMEOUT_MS);
    });
    try {
      return await Promise.race([pool.query('select 1').then(() => true), timeout]);
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Runs `work` in one transaction. Drizzle queries and raw SQL (e.g. job enqueueing)
   * share the connection, so they commit or roll back together.
   */
  async function transaction<T>(work: (tx: Transaction) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work({
        db: drizzle({ client, schema, casing: 'snake_case' }),
        sql: { executeSql: (text, values) => client.query(text, values) },
      });
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  return { db, pool, ping, transaction, close: () => pool.end() };
}
