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

export interface CustomerAccount { id: number; phone: string; name: string; verified: boolean }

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
  const a = phone ? await maybeOne<{ id: number; password_hash: string }>(db, "select id, password_hash from customer_accounts where phone=$1", [phone]) : null;
  const ok = a ? verifyPassword(password ?? "", a.password_hash) : (verifyPassword(password ?? "", DUMMY_HASH), false);
  if (!a || !ok) throw new AppError("মোবাইল নম্বর বা পাসওয়ার্ড সঠিক নয়", "auth", 401);
  await audit(db, { action: "login", entity: "customer_account", entityId: a.id, ip });
  return startSession(db, a.id, ip, userAgent);
}

export async function accountFromToken(db: Db, token: string | undefined | null): Promise<CustomerAccount | null> {
  if (!token) return null;
  const r = await maybeOne<{ id: number; phone: string; name: string; verified_at: string | null }>(db,
    `select a.id, a.phone, a.name, a.verified_at from customer_sessions s join customer_accounts a on a.id=s.account_id
      where s.id=$1 and s.expires_at > now()`, [sha256(token)]);
  return r ? { id: r.id, phone: r.phone, name: r.name, verified: r.verified_at != null } : null;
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
    `select a.id, a.phone, a.name, a.created_at, a.verified_at, u.full_name as verified_by_name
       from customer_accounts a left join users u on u.id=a.verified_by where a.phone=$1`, [phone]);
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
