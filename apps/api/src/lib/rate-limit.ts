import { sql } from 'drizzle-orm';
import type { Db } from '../db/client.ts';

export interface RateLimitRule {
  /** Maximum requests per window. */
  limit: number;
  windowSeconds: number;
}

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

/**
 * Fixed-window counter stored in PostgreSQL so every API instance shares it.
 * One atomic upsert per call; no read-then-write race.
 */
export async function consumeRateLimit(
  db: Db,
  key: string,
  { limit, windowSeconds }: RateLimitRule,
): Promise<RateLimitResult> {
  const window = `${windowSeconds} seconds`;
  const result = await db.execute<{ count: number; retry_after: number }>(sql`
    insert into rate_limits (key, count, window_started_at)
    values (${key}, 1, now())
    on conflict (key) do update set
      count = case when rate_limits.window_started_at <= now() - ${window}::interval
                   then 1 else rate_limits.count + 1 end,
      window_started_at = case when rate_limits.window_started_at <= now() - ${window}::interval
                   then now() else rate_limits.window_started_at end
    returning count,
      ceil(extract(epoch from (window_started_at + ${window}::interval - now())))::int as retry_after
  `);
  const row = result.rows[0];
  const count = row?.count ?? 0;
  return {
    allowed: count <= limit,
    retryAfterSeconds: Math.max(1, row?.retry_after ?? windowSeconds),
  };
}
