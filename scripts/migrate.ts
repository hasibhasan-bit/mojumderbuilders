import fs from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { loadEnv } from "./env";

export async function migrate(url: string, log = true) {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await client.query("select pg_advisory_lock(727001)");
    await client.query(`create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())`);
    const done = new Set((await client.query("select name from schema_migrations")).rows.map((r) => r.name));
    const dir = path.join(__dirname, "..", "db", "migrations");
    const files = fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
    for (const f of files) {
      if (done.has(f)) continue;
      const sql = fs.readFileSync(path.join(dir, f), "utf8");
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query("insert into schema_migrations(name) values ($1)", [f]);
        await client.query("COMMIT");
        if (log) console.log(`applied ${f}`);
      } catch (e) {
        await client.query("ROLLBACK");
        throw new Error(`migration ${f} failed: ${(e as Error).message}`);
      }
    }
    if (log) console.log("migrations up to date");
  } finally {
    await client.query("select pg_advisory_unlock(727001)").catch(() => {});
    await client.end();
  }
}

if (require.main === module) {
  loadEnv();
  // Migrations hold a session advisory lock, so they need a direct (unpooled) connection when one is given.
  migrate(process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL!).catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
