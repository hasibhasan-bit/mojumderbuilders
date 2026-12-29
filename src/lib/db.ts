import { Pool, PoolClient, QueryResultRow, types } from "pg";

// date → "YYYY-MM-DD" string (no TZ shifting); bigint → number (ids and counts are far below 2^53)
types.setTypeParser(1082, (v: string) => v);
types.setTypeParser(20, (v: string) => Number(v));

declare global {
  // eslint-disable-next-line no-var
  var __mbPool: Pool | undefined;
}

export function getPool(): Pool {
  if (!globalThis.__mbPool) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    // Poolers (Neon "-pooler" hosts, PgBouncer) refuse the startup "options" parameter. There the
    // database itself carries timezone=Asia/Dhaka (migration 008), so the setting is skipped.
    const pooled = /-pooler\./.test(url) || process.env.DB_POOLED === "true";
    globalThis.__mbPool = new Pool({
      connectionString: url,
      max: Number(process.env.DB_POOL_MAX ?? 10),
      ...(pooled ? {} : { options: "-c timezone=Asia/Dhaka" }),
    });
  }
  return globalThis.__mbPool;
}

export type Db = Pick<PoolClient, "query">;

export async function q<T extends QueryResultRow = any>(db: Db, sql: string, params: unknown[] = []): Promise<T[]> {
  const r = await db.query<T>(sql, params as any[]);
  return r.rows;
}

export async function one<T extends QueryResultRow = any>(db: Db, sql: string, params: unknown[] = []): Promise<T> {
  const rows = await q<T>(db, sql, params);
  if (rows.length !== 1) throw new Error(`expected 1 row, got ${rows.length}`);
  return rows[0];
}

export async function maybeOne<T extends QueryResultRow = any>(db: Db, sql: string, params: unknown[] = []): Promise<T | null> {
  const rows = await q<T>(db, sql, params);
  return rows[0] ?? null;
}

/** Run fn inside a READ COMMITTED transaction; row locks provide the needed serialisation. */
export async function tx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

export async function closePool() {
  if (globalThis.__mbPool) {
    await globalThis.__mbPool.end();
    globalThis.__mbPool = undefined;
  }
}
