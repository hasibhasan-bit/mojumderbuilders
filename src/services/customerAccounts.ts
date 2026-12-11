/**
 * Website customer accounts: sign up / log in with mobile number + password, and the customer panel.
 *
 * Who sees what:
 *  - An account always sees the orders it placed itself (orders.account_id).
 *  - After staff verify the account in the ERP (having spoken to the customer on that number),
 *    it also sees every order, delivery and invoice for its mobile number. Until then, anyone who
 *    signs up with someone else's number sees nothing of that person's history.
 */
import crypto from "node:crypto";
import { Db, getPool, maybeOne, one, q } from "@/lib/db";
import { hashPassword, verifyPassword } from "@/lib/password";
import { normalizePhone } from "@/lib/phone";
import { rateLimit } from "@/lib/ratelimit";
import { audit } from "@/lib/audit";
import { AppError, NotFoundError, ValidationError } from "@/lib/errors";
import { Actor, requirePerm } from "@/lib/permissions";
import { DELIVERY_STATUS_BN, ORDER_STATUS_BN, formatRef } from "./orders";

export const CUSTOMER_SESSION_COOKIE = "mb_customer";
const SESSION_DAYS = 30;
const MIN_PASSWORD = 6;
const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
const DUMMY_HASH = hashPassword("dummy-customer-password-for-timing");

export interface CustomerAccount {
  id: number; phone: string; name: string; verified: boolean;
  /** still using the mobile number staff set as the starting password */
  passwordIsDefault?: boolean;
}

export interface SignupInput { name: string; phone: string; password: string }

/** Field-level checks shared by the sign-up page and "open an account" on the order form. */
export function validateSignup(input: SignupInput): { name: string; phone: string; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const name = (input.name ?? "").trim();
  const phone = normalizePhone(input.phone);
  if (name.length < 2) errors.name = "নাম লিখুন";
  if (!phone) errors.phone = "সঠিক মোবাইল নম্বর দিন (যেমন ০১৭১২৩৪৫৬৭৮)";
  if ((input.password ?? "").length < MIN_PASSWORD) errors.password = `পাসওয়ার্ড অন্তত ${MIN_PASSWORD} অক্ষরের দিন`;
  if ((input.password ?? "").length > 200) errors.password = "পাসওয়ার্ড অনেক বড়";
  return { name, phone: phone ?? "", errors };
}

/** Counted outside the request transaction, so failed attempts are not rolled back with it. */
export async function limitCustomerAuth(kind: "login" | "signup", ip: string, phoneInput?: string) {
  const pool = getPool();
  await rateLimit(pool, `cust:${kind}:ip:${ip}`, kind === "login" ? 20 : 10, 15 * 60);
  const phone = normalizePhone(phoneInput);
  if (phone && kind === "login") await rateLimit(pool, `cust:login:phone:${phone}`, 8, 15 * 60);
}

export async function createAccount(db: Db, input: SignupInput, ip: string): Promise<CustomerAccount> {
  const { name, phone, errors } = validateSignup(input);
  if (Object.keys(errors).length) throw new ValidationError("ফরমে কিছু তথ্য ঠিক নেই", errors);
  const exists = await maybeOne(db, "select 1 from customer_accounts where phone=$1", [phone]);
  if (exists) throw new ValidationError("এই মোবাইল নম্বরে আগেই অ্যাকাউন্ট খোলা আছে", { phone: "এই নম্বরে অ্যাকাউন্ট আছে। লগইন করুন।" });
  const a = await one(db,
    "insert into customer_accounts(phone, name, password_hash) values ($1,$2,$3) returning id",
    [phone, name.slice(0, 120), hashPassword(input.password)]);
  await audit(db, { action: "signup", entity: "customer_account", entityId: a.id, ip });
  return { id: a.id, phone, name, verified: false };
}

export async function startSession(db: Db, accountId: number, ip: string, userAgent?: string) {
  const token = crypto.randomBytes(32).toString("base64url");
  await db.query(
    `insert into customer_sessions(id, account_id, expires_at, ip, user_agent) values ($1,$2, now() + make_interval(days => $3), $4, $5)`,
    [sha256(token), accountId, SESSION_DAYS, ip, userAgent?.slice(0, 300) ?? null]);
  await db.query("update customer_accounts set last_login_at=now() where id=$1", [accountId]);
  return { token, maxAge: SESSION_DAYS * 86400 };
}

export async function customerLogin(db: Db, phoneInput: string, password: string, ip: string, userAgent?: string) {
  const phone = normalizePhone(phoneInput);
  const a = phone ? await maybeOne<{ id: number; password_hash: string; disabled_at: string | null }>(db,
    "select id, password_hash, disabled_at from customer_accounts where phone=$1", [phone]) : null;
  const ok = a ? verifyPassword(password ?? "", a.password_hash) : (verifyPassword(password ?? "", DUMMY_HASH), false);
  if (!a || !ok) throw new AppError("মোবাইল নম্বর বা পাসওয়ার্ড সঠিক নয়", "auth", 401);
  if (a.disabled_at) throw new AppError("এই অ্যাকাউন্টের লগইন বন্ধ আছে। হটলাইনে ফোন করুন।", "auth", 403);
  await audit(db, { action: "login", entity: "customer_account", entityId: a.id, ip });
  return startSession(db, a.id, ip, userAgent);
}

export async function accountFromToken(db: Db, token: string | undefined | null): Promise<CustomerAccount | null> {
  if (!token) return null;
  const r = await maybeOne<{ id: number; phone: string; name: string; verified_at: string | null; password_is_default: boolean }>(db,
    `select a.id, a.phone, a.name, a.verified_at, a.password_is_default from customer_sessions s join customer_accounts a on a.id=s.account_id
      where s.id=$1 and s.expires_at > now() and a.disabled_at is null`, [sha256(token)]);
  return r ? { id: r.id, phone: r.phone, name: r.name, verified: r.verified_at != null, passwordIsDefault: r.password_is_default } : null;
}

export async function customerLogout(db: Db, token: string) {
  await db.query("delete from customer_sessions where id=$1", [sha256(token)]);
}

/** SQL condition for the orders an account may see; $1 = account id, $2 = phone, $3 = verified. */
const VISIBLE_ORDERS = `(o.account_id = $1 or ($3::boolean and (o.contact_phone = $2
   or o.customer_id in (select id from customers where phone = $2 or alt_phone = $2))))`;

/** Everything the customer panel shows. Never returns costs, internal notes or staff details. */
export async function getCustomerPanel(db: Db, account: CustomerAccount) {
  const args = [account.id, account.phone, account.verified];
  const orders = await q(db,
    `select o.id, o.public_ref, o.status, o.delivery_status, o.created_at, o.preferred_date, o.delivery_address,
            (select total from quotations where id = coalesce(o.accepted_quotation_id,
                (select id from quotations where order_id=o.id and status in ('sent','accepted') order by version desc limit 1))) as quote_total
       from orders o where ${VISIBLE_ORDERS} order by o.created_at desc, o.id desc limit 200`, args);
  const ids = orders.map((o) => o.id);
  const lines = ids.length ? await q(db,
    `select ol.order_id, p.name_bn, ol.qty, u.name_bn as uom, case when ol.factor > 0 then ol.delivered_base / ol.factor end as delivered
       from order_lines ol join products p on p.id=ol.product_id join uoms u on u.code=ol.uom
      where ol.order_id = any($1) order by ol.order_id, ol.line_no`, [ids]) : [];
  const deliveries = ids.length ? await q(db,
    `select c.id, c.order_id, c.challan_no, c.challan_date, v.reg_no
       from challans c left join vehicles v on v.id=c.vehicle_id
      where c.order_id = any($1) and c.status='posted' order by c.challan_date desc, c.id desc`, [ids]) : [];
  const invoices = await q(db,
    `select i.id, i.invoice_no, i.invoice_date, i.due_date, i.total, i.settled, i.total - i.settled as outstanding, i.status, o.public_ref
       from invoices i left join orders o on o.id=i.order_id
      where i.status <> 'draft' and (i.order_id = any($3::int[])
         or ($2::boolean and i.customer_id in (select id from customers where phone = $1 or alt_phone = $1)))
      order by i.invoice_date desc, i.id desc limit 200`, [account.phone, account.verified, ids]);
  const live = invoices.filter((i) => i.status !== "cancelled");

  // Goods that actually reached the customer (posted challans of the visible orders).
  const delivered = ids.length ? await q(db,
    `select c.challan_no, c.challan_date, o.public_ref, p.name_bn, cl.qty, u.name_bn as uom
       from challan_lines cl join challans c on c.id=cl.challan_id join orders o on o.id=c.order_id
       join products p on p.id=cl.product_id join uoms u on u.code=cl.uom
      where c.order_id = any($1) and c.status='posted' order by c.challan_date desc, c.id desc, cl.id`, [ids]) : [];

  // Money: payments and the running balance live on the customer record, which can hold history from
  // before the account existed — so they are shown only once staff have verified the account.
  let money: null | { receipts: any[]; totalPaid: string; receivable: string; advance: string; balance: string } = null;
  if (account.verified) {
    const customerIds = (await q<{ id: number }>(db, "select id from customers where phone=$1 or alt_phone=$1", [account.phone])).map((r) => r.id);
    const receipts = customerIds.length ? await q(db,
      `select receipt_no, receipt_date, amount, method, reference from customer_receipts
        where customer_id = any($1) order by receipt_date desc, id desc limit 500`, [customerIds]) : [];
    const b = await one(db,
      `select coalesce(sum(case when a.system_key='ar' then jl.debit - jl.credit end),0) as receivable,
              coalesce(sum(case when a.system_key='customer_advance' then jl.credit - jl.debit end),0) as advance
         from journal_lines jl join accounts a on a.id=jl.account_id where jl.customer_id = any($1)`, [customerIds]);
    money = {
      receipts,
      totalPaid: receipts.reduce((t, r) => t + Number(r.amount), 0).toFixed(2),
      receivable: Number(b.receivable).toFixed(2),
      advance: Number(b.advance).toFixed(2),
      // positive = customer owes us; negative = customer has money in advance with us
      balance: (Number(b.receivable) - Number(b.advance)).toFixed(2),
    };
  }

  return {
    account,
    orders: orders.map((o) => ({
      ...o, ref: formatRef(o.public_ref),
      statusLabel: ORDER_STATUS_BN[o.status], deliveryLabel: DELIVERY_STATUS_BN[o.delivery_status],
      lines: lines.filter((l) => l.order_id === o.id),
      deliveries: deliveries.filter((d) => d.order_id === o.id),
    })),
    invoices: invoices.map((i) => ({ ...i, ref: i.public_ref ? formatRef(i.public_ref) : null })),
    delivered: delivered.map((d) => ({ ...d, ref: formatRef(d.public_ref) })),
    money,
    totals: {
      orders: orders.length,
      openOrders: orders.filter((o) => !["completed", "cancelled"].includes(o.status)).length,
      invoices: live.length,
      outstanding: live.reduce((s, i) => s + Number(i.outstanding), 0).toFixed(2),
      billed: live.reduce((s, i) => s + Number(i.total), 0).toFixed(2),
    },
  };
}

// ───────────────────────── Staff side (ERP) ─────────────────────────

export async function accountForPhone(db: Db, phone: string) {
  return maybeOne(db,
    `select a.id, a.phone, a.name, a.created_at, a.verified_at, a.disabled_at, a.last_login_at, a.password_is_default, a.password_changed_at,
            u.full_name as verified_by_name, cb.full_name as created_by_name
       from customer_accounts a left join users u on u.id=a.verified_by left join users cb on cb.id=a.created_by
      where a.phone=$1`, [phone]);
}

/** Staff confirm (after speaking to the customer on this number) that the account belongs to them. */
export async function setAccountVerified(db: Db, actor: Actor, accountId: number, verified: boolean) {
  requirePerm(actor, "customer.edit");
  const a = await maybeOne(db, "select id, verified_at from customer_accounts where id=$1 for update", [accountId]);
  if (!a) throw new NotFoundError("অ্যাকাউন্ট পাওয়া যায়নি");
  if (verified === (a.verified_at != null)) return;
  await db.query("update customer_accounts set verified_at=$2, verified_by=$3 where id=$1",
    [accountId, verified ? new Date().toISOString() : null, verified ? actor.id : null]);
  await audit(db, { userId: actor.id, action: verified ? "verify" : "unverify", entity: "customer_account", entityId: accountId, ip: actor.ip });
}

/**
 * Staff open a website login for a customer who has none (e.g. existing ERP customers).
 * Staff know the customer, so the account starts verified. The password starts as the mobile number.
 */
export async function grantAccess(db: Db, actor: Actor, input: { phone: string; name: string }) {
  requirePerm(actor, "customer.edit");
  const phone = normalizePhone(input.phone);
  if (!phone) throw new ValidationError("সঠিক মোবাইল নম্বর নেই");
  const name = (input.name ?? "").trim();
  if (name.length < 2) throw new ValidationError("নাম দরকার");
  const existing = await maybeOne(db, "select id from customer_accounts where phone=$1 for update", [phone]);
  if (existing) throw new AppError("এই নম্বরে আগেই অ্যাকাউন্ট আছে");
  // Starting password is the customer's mobile number (owner's choice); the panel keeps asking them to change it.
  const password = phone;
  const a = await one(db,
    `insert into customer_accounts(phone, name, password_hash, password_is_default, verified_at, verified_by, created_by)
     values ($1,$2,$3, true, now(), $4, $4) returning id`, [phone, name.slice(0, 120), hashPassword(password), actor.id]);
  await audit(db, { userId: actor.id, action: "grant_access", entity: "customer_account", entityId: a.id, ip: actor.ip });
  return { accountId: a.id as number, phone, password };
}

/** Switch a website login off (ends open sessions) or back on. */
export async function setAccountEnabled(db: Db, actor: Actor, accountId: number, enabled: boolean) {
  requirePerm(actor, "customer.edit");
  const a = await maybeOne(db, "select id, disabled_at from customer_accounts where id=$1 for update", [accountId]);
  if (!a) throw new NotFoundError("অ্যাকাউন্ট পাওয়া যায়নি");
  if (enabled === (a.disabled_at == null)) return;
  await db.query("update customer_accounts set disabled_at=$2, disabled_by=$3 where id=$1",
    [accountId, enabled ? null : new Date().toISOString(), enabled ? null : actor.id]);
  if (!enabled) await db.query("delete from customer_sessions where account_id=$1", [accountId]);
  await audit(db, { userId: actor.id, action: enabled ? "enable" : "disable", entity: "customer_account", entityId: accountId, ip: actor.ip });
}

/** For a customer who forgot their password: reset it to their mobile number and end open sessions. */
export async function resetAccountPassword(db: Db, actor: Actor, accountId: number) {
  requirePerm(actor, "customer.edit");
  const a = await maybeOne(db, "select id, phone from customer_accounts where id=$1 for update", [accountId]);
  if (!a) throw new NotFoundError("অ্যাকাউন্ট পাওয়া যায়নি");
  const password = a.phone as string; // back to the mobile number; the customer changes it from the panel
  await db.query("update customer_accounts set password_hash=$2, password_is_default=true where id=$1", [accountId, hashPassword(password)]);
  await db.query("delete from customer_sessions where account_id=$1", [accountId]);
  await audit(db, { userId: actor.id, action: "reset_password", entity: "customer_account", entityId: accountId, ip: actor.ip });
  return { phone: a.phone as string, password };
}

/** Customer changes their own password from the panel. Other open sessions are ended; this one stays. */
export async function changeOwnPassword(db: Db, account: CustomerAccount, input: { current: string; next: string; confirm: string }, keepToken: string, ip: string) {
  const errors: Record<string, string> = {};
  if ((input.next ?? "").length < MIN_PASSWORD) errors.next = `নতুন পাসওয়ার্ড অন্তত ${MIN_PASSWORD} অক্ষরের দিন`;
  else if (input.next.length > 200) errors.next = "পাসওয়ার্ড অনেক বড়";
  else if (normalizePhone(input.next) === account.phone) errors.next = "মোবাইল নম্বর ছাড়া অন্য কোনো পাসওয়ার্ড দিন";
  if (input.next !== input.confirm) errors.confirm = "দুইবার একই পাসওয়ার্ড দিন";
  const a = await one<{ password_hash: string }>(db, "select password_hash from customer_accounts where id=$1 for update", [account.id]);
  if (!verifyPassword(input.current ?? "", a.password_hash)) errors.current = "বর্তমান পাসওয়ার্ড সঠিক নয়";
  if (Object.keys(errors).length) throw new ValidationError("পাসওয়ার্ড বদলানো যায়নি", errors);
  await db.query("update customer_accounts set password_hash=$2, password_is_default=false, password_changed_at=now() where id=$1",
    [account.id, hashPassword(input.next)]);
  await db.query("delete from customer_sessions where account_id=$1 and id <> $2", [account.id, sha256(keepToken)]);
  await audit(db, { action: "change_password", entity: "customer_account", entityId: account.id, ip });
}

export type AccountFilter = "all" | "active" | "disabled" | "default_password" | "unverified";
export interface AccountListRow {
  id: number; phone: string; name: string; created_at: string; last_login_at: string | null;
  verified: boolean; disabled: boolean; password_is_default: boolean; created_by_name: string | null;
  customer_id: number | null; customer_code: string | null; order_id: number | null; orders: number;
}

/** Every website (customer-role) login, for the ERP list page. Staff with customer.view only. */
export async function listAccounts(db: Db, actor: Actor, opts: { q?: string; filter?: AccountFilter } = {}) {
  requirePerm(actor, "customer.view");
  const where: string[] = [];
  const params: unknown[] = [];
  const term = (opts.q ?? "").trim();
  if (term) {
    params.push(`%${term}%`);
    where.push(`(a.name ilike $${params.length} or a.phone like $${params.length})`);
  }
  switch (opts.filter) {
    case "active": where.push("a.disabled_at is null"); break;
    case "disabled": where.push("a.disabled_at is not null"); break;
    case "default_password": where.push("a.password_is_default"); break;
    case "unverified": where.push("a.verified_at is null"); break;
  }
  const rows = await q<AccountListRow>(db,
    `select a.id, a.phone, a.name, a.created_at, a.last_login_at,
            a.verified_at is not null as verified, a.disabled_at is not null as disabled, a.password_is_default,
            u.full_name as created_by_name,
            c.id as customer_id, c.code as customer_code,
            (select o.id from orders o where o.account_id=a.id or o.contact_phone=a.phone order by o.created_at desc limit 1) as order_id,
            (select count(*)::int from orders o where o.account_id=a.id or o.contact_phone=a.phone) as orders
       from customer_accounts a
       left join users u on u.id=a.created_by
       left join lateral (select id, code from customers where phone=a.phone or alt_phone=a.phone order by id limit 1) c on true
      ${where.length ? "where " + where.join(" and ") : ""}
      order by coalesce(a.last_login_at, a.created_at) desc
      limit 500`, params);
  const counts = await one<{ total: number; active: number; disabled: number; default_password: number; unverified: number }>(db,
    `select count(*)::int as total,
            count(*) filter (where disabled_at is null)::int as active,
            count(*) filter (where disabled_at is not null)::int as disabled,
            count(*) filter (where password_is_default)::int as default_password,
            count(*) filter (where verified_at is null)::int as unverified
       from customer_accounts`);
  return { rows, counts };
}
