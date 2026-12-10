import { Db, one } from "./db";
import { RateLimitError } from "./errors";

/**
 * Fixed-window rate limiter stored in Postgres (works across app instances).
 * Throws RateLimitError when `limit` hits within `windowSec` is exceeded.
 */
export async function rateLimit(db: Db, key: string, limit: number, windowSec: number): Promise<void> {
  const r = await one<{ count: number }>(
    db,
    `insert into rate_limits(key, window_start, count) values ($1, now(), 1)
     on conflict (key) do update set
       count = case when rate_limits.window_start < now() - make_interval(secs => $2) then 1 else rate_limits.count + 1 end,
       window_start = case when rate_limits.window_start < now() - make_interval(secs => $2) then now() else rate_limits.window_start end
     returning count`,
    [key, windowSec],
  );
  if (r.count > limit) throw new RateLimitError();
}
