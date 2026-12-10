import { Db, maybeOne, one, q } from "@/lib/db";
import { hashPassword } from "@/lib/password";
import { Actor, Role, requirePerm } from "@/lib/permissions";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { audit } from "@/lib/audit";

const ROLES: Role[] = ["owner", "unit_manager", "accounts", "sales", "store", "delivery"];

export async function createUser(db: Db, actor: Actor | null, u: { username: string; fullName: string; password: string; role: Role; unitIds: number[]; phone?: string | null }) {
  if (actor) requirePerm(actor, "user.manage");
  const username = u.username.trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,32}$/.test(username)) throw new ValidationError("ইউজারনেম ৩–৩২ অক্ষর (a-z, 0-9, . _ -)");
  if (!u.password || u.password.length < 10) throw new ValidationError("পাসওয়ার্ড অন্তত ১০ অক্ষর");
  if (!ROLES.includes(u.role)) throw new ValidationError("ভূমিকা সঠিক নয়");
  if (u.role !== "owner" && !u.unitIds.length) throw new ValidationError("অন্তত একটি ইউনিট দিন");
  if (await maybeOne(db, "select 1 from users where username=$1", [username])) throw new ValidationError("এই ইউজারনেম আগে থেকেই আছে");
  const row = await one(db, "insert into users(username, full_name, phone, password_hash, role) values ($1,$2,$3,$4,$5) returning id",
    [username, u.fullName, u.phone ?? null, hashPassword(u.password), u.role]);
  for (const unit of u.unitIds) await db.query("insert into user_units(user_id, unit_id) values ($1,$2) on conflict do nothing", [row.id, unit]);
  await audit(db, { userId: actor?.id ?? null, action: "create", entity: "user", entityId: row.id, data: { username, role: u.role, unitIds: u.unitIds } });
  return row.id as number;
}

export async function updateUser(db: Db, actor: Actor, id: number, u: { role?: Role; unitIds?: number[]; active?: boolean; password?: string | null; fullName?: string }) {
  requirePerm(actor, "user.manage");
  const before = await maybeOne(db, "select id, role, active, full_name from users where id=$1", [id]);
  if (!before) throw new NotFoundError();
  if (id === actor.id && (u.active === false || (u.role && u.role !== "owner"))) throw new ValidationError("নিজের অ্যাকাউন্ট নিষ্ক্রিয় বা ভূমিকা কমানো যাবে না");
  if (u.role) await db.query("update users set role=$2 where id=$1", [id, u.role]);
  if (u.fullName) await db.query("update users set full_name=$2 where id=$1", [id, u.fullName]);
  if (u.active !== undefined) {
    await db.query("update users set active=$2 where id=$1", [id, u.active]);
    if (!u.active) await db.query("delete from sessions where user_id=$1", [id]);
  }
  if (u.password) {
    if (u.password.length < 10) throw new ValidationError("পাসওয়ার্ড অন্তত ১০ অক্ষর");
    await db.query("update users set password_hash=$2 where id=$1", [id, hashPassword(u.password)]);
    await db.query("delete from sessions where user_id=$1", [id]);
  }
  if (u.unitIds) {
    await db.query("delete from user_units where user_id=$1", [id]);
    for (const unit of u.unitIds) await db.query("insert into user_units(user_id, unit_id) values ($1,$2)", [id, unit]);
  }
  await audit(db, { userId: actor.id, action: "update", entity: "user", entityId: id, data: { before, change: { ...u, password: u.password ? "***" : undefined } } });
}

export async function listUsers(db: Db, actor: Actor) {
  requirePerm(actor, "user.manage");
  return q(db, `select u.id, u.username, u.full_name, u.role, u.active, u.phone,
                  coalesce((select array_agg(un.code order by un.id) from user_units uu join units un on un.id=uu.unit_id where uu.user_id=u.id), '{}') as units
                from users u order by u.active desc, u.role, u.username`);
}
