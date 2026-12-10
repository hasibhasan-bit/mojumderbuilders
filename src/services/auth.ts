import crypto from "node:crypto";
import { Db, maybeOne, q } from "@/lib/db";
import { verifyPassword, hashPassword } from "@/lib/password";
import { Actor, Role } from "@/lib/permissions";
import { rateLimit } from "@/lib/ratelimit";
import { audit } from "@/lib/audit";
import { AppError } from "@/lib/errors";

const SESSION_DAYS = 7;
const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest("hex");

export async function loadActor(db: Db, userId: number): Promise<Actor | null> {
  const u = await maybeOne<{ id: number; username: string; full_name: string; role: Role; active: boolean }>(
    db, "select id, username, full_name, role, active from users where id=$1", [userId]);
  if (!u || !u.active) return null;
  const allUnits = u.role === "owner";
  const unitIds = allUnits
    ? (await q<{ id: number }>(db, "select id from units order by id")).map((r) => r.id)
    : (await q<{ unit_id: number }>(db, "select unit_id from user_units where user_id=$1 order by unit_id", [u.id])).map((r) => r.unit_id);
  return { id: u.id, username: u.username, fullName: u.full_name, role: u.role, unitIds, allUnits };
}

export async function login(db: Db, username: string, password: string, ip: string, userAgent?: string) {
  const uname = username.trim().toLowerCase();
  await rateLimit(db, `login:ip:${ip}`, 20, 15 * 60);
  await rateLimit(db, `login:user:${uname}`, 8, 15 * 60);
  const u = await maybeOne<{ id: number; password_hash: string; active: boolean }>(db, "select id, password_hash, active from users where username=$1", [uname]);
  // constant-ish work even if the user does not exist
  const ok = u ? verifyPassword(password, u.password_hash) : (verifyPassword(password, DUMMY_HASH), false);
  if (!u || !ok || !u.active) {
    await audit(db, { action: "login_failed", entity: "user", entityId: uname, ip });
    throw new AppError("ইউজারনেম বা পাসওয়ার্ড সঠিক নয়", "auth", 401);
  }
  const token = crypto.randomBytes(32).toString("base64url");
  await db.query(
    `insert into sessions(id, user_id, expires_at, ip, user_agent) values ($1,$2, now() + make_interval(days => $3), $4, $5)`,
    [sha256(token), u.id, SESSION_DAYS, ip, userAgent?.slice(0, 300) ?? null],
  );
  await audit(db, { userId: u.id, action: "login", entity: "user", entityId: u.id, ip });
  return { token, maxAge: SESSION_DAYS * 86400 };
}

const DUMMY_HASH = hashPassword("dummy-password-for-timing");

export async function actorFromToken(db: Db, token: string | undefined | null): Promise<Actor | null> {
  if (!token) return null;
  const s = await maybeOne<{ user_id: number }>(db, "select user_id from sessions where id=$1 and expires_at > now()", [sha256(token)]);
  if (!s) return null;
  return loadActor(db, s.user_id);
}

export async function logout(db: Db, token: string) {
  await db.query("delete from sessions where id=$1", [sha256(token)]);
}
