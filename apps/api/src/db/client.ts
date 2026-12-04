import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import type { Logger } from 'pino';
import * as schema from './schema/index.ts';

export interface DatabaseOptions {
  url: string;
  poolMax: number;
  applicationName: string;
  logger: Pick<Logger, 'error'>;
}

export type Database = ReturnType<typeof createDatabase>;

const PING_TIMEOUT_MS = 2_000;

export function createDatabase({ url, poolMax, applicationName, logger }: DatabaseOptions) {
  const pool = new pg.Pool({
    connectionString: url,
    max: poolMax,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
    application_name: applicationName,
  });
  // An idle client losing its connection must not crash the process.
  pool.on('error', (err) => {
    logger.error({ err }, 'idle database client error');
  });

  const db = drizzle({ client: pool, schema, casing: 'snake_case' });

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

  return { db, pool, ping, close: () => pool.end() };
}
