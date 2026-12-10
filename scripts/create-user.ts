/**
 * Create a real login (no demo data). Password comes from the MB_PASSWORD env var, or a random one is generated and printed once.
 *   MB_PASSWORD='…' npm run user:create -- --username hasib --name "Hasib" --role owner
 *   npm run user:create -- --username karim --name "Karim" --role sales --units 3,4
 */
import crypto from "node:crypto";
import { loadEnv } from "./env";
loadEnv();
import { closePool, tx } from "../src/lib/db";
import { createUser } from "../src/services/users";

function arg(name: string) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const username = arg("username"), name = arg("name"), role = arg("role") as any;
  const units = (arg("units") ?? "").split(",").filter(Boolean).map(Number);
  if (!username || !name || !role) throw new Error("usage: --username <u> --name <full name> --role <owner|unit_manager|accounts|sales|store|delivery> [--units 1,2]");
  const password = process.env.MB_PASSWORD ?? crypto.randomBytes(12).toString("base64url");
  const id = await tx((c) => createUser(c, null, { username, fullName: name, password, role, unitIds: units }));
  console.log(`created user #${id} ${username} (${role})`);
  if (!process.env.MB_PASSWORD) console.log(`one-time password: ${password}  ← change it after first login (Users page)`);
}
main().then(closePool).catch(async (e) => { console.error(e.message); await closePool(); process.exit(1); });
