import { Client } from "pg";
import { loadEnv } from "./env";
import { migrate } from "./migrate";

/** Drop everything in the target database and re-run migrations. Refuses to run on anything that looks like production. */
export async function resetDb(url: string, log = true) {
  if (/prod/i.test(url) || process.env.NODE_ENV === "production") throw new Error("refusing to reset a production database");
  const c = new Client({ connectionString: url });
  await c.connect();
  await c.query("drop schema public cascade; create schema public;");
  await c.end();
  await migrate(url, log);
}

if (require.main === module) {
  loadEnv();
  resetDb(process.env.DATABASE_URL!).catch((e) => { console.error(e); process.exit(1); });
}
