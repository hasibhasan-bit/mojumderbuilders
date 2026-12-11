import crypto from "node:crypto";
import { Db, maybeOne, one, q } from "@/lib/db";
import { D, money, qty, rate as fmtRate, sum } from "@/lib/num";
import { Actor, can, canUnit, requirePerm, requireUnit, unitScope } from "@/lib/permissions";
import { AppError, ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { normalizePhone } from "@/lib/phone";
import { parseNumberInput, toAsciiDigits } from "@/lib/bn";
import { nextDocNo } from "@/lib/numbering";
import { rateLimit } from "@/lib/ratelimit";
import { audit } from "@/lib/audit";
import { toBase } from "./catalog";
import { allocate, release } from "./inventory";
import { createCustomer, customerBalances, findCustomersByPhone } from "./customers";

export const ORDER_STATUS_BN: Record<string, string> = {
  request: "নতুন অনুরোধ", quoted: "কোটেশন দেওয়া হয়েছে", accepted: "গ্রাহক সম্মত", confirmed: "নিশ্চিত",
  completed: "সম্পন্ন", cancelled: "বাতিল",
};
export const DELIVERY_STATUS_BN: Record<string, string> = {
  not_started: "ডেলিভারি শুরু হয়নি", partial: "আংশিক ডেলিভারি", delivered: "ডেলিভারি সম্পন্ন",
};
export const SOURCE_BN: Record<string, string> = { website: "ওয়েবসাইট", phone: "ফোন", counter: "কাউন্টার", whatsapp: "WhatsApp" };

const REF_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I

/** 8 random symbols from a 32-char alphabet = 40 bits; combined with phone match + rate limits. */
function newPublicRef(): string {
  const bytes = crypto.randomBytes(8);
  let s = "";
  for (const b of bytes) s += REF_ALPHABET[b % 32];
  return "MB" + s;
}
export function formatRef(ref: string) {
  return `${ref.slice(0, 2)}-${ref.slice(2, 6)}-${ref.slice(6)}`;
}
export function normalizeRef(input: string): string {
  return toAsciiDigits(input).toUpperCase().replace(/[^A-Z0-9]/g, "");
}

async function event(db: Db, orderId: number, userId: number | null, kind: string, message: string, data?: unknown) {
  await db.query("insert into order_events(order_id, user_id, kind, message, data) values ($1,$2,$3,$4,$5)",
    [orderId, userId, kind, message, data === undefined ? null : JSON.stringify(data)]);
}

export interface LineInput { productId: number; uom: string; qty: string; rate?: string | null }

async function insertLines(db: Db, orderId: number, lines: LineInput[], startNo = 1) {
  let n = startNo;
  for (const l of lines) {
    const { factor, qtyBase } = await toBase(db, l.productId, l.uom, l.qty, "sale");
    const amount = l.rate != null ? money(D(l.qty).mul(l.rate)) : null;
    await db.query(
      `insert into order_lines(order_id, line_no, product_id, uom, qty, factor, qty_base, rate, amount) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [orderId, n++, l.productId, l.uom, qty(l.qty), factor, qtyBase, l.rate != null ? fmtRate(l.rate) : null, amount]);
  }
}

// ───────────────────────── Public website ─────────────────────────

export interface PublicOrderInput {
  name: string; phone: string; address: string; preferredDate?: string | null; note?: string | null;
  /** true when the mobile number is also the customer's WhatsApp number */
  phoneIsWhatsapp?: boolean;
  /** separate WhatsApp number, used only when phoneIsWhatsapp is false */
  whatsappPhone?: string | null;
  /** website customer account placing the order (logged in, or signing up with this order) */
  accountId?: number | null;
  lines: { productId: number; uom: string; qty: string }[];
  website?: string; // honeypot
}

export async function createPublicOrder(db: Db, input: PublicOrderInput, ip: string) {
  await rateLimit(db, `order:ip:${ip}`, 10, 3600);
  if (input.website) throw new ValidationError("অনুরোধ গ্রহণ করা যায়নি"); // bot honeypot
  const phone = normalizePhone(input.phone);
  const errors: Record<string, string> = {};
  if (!input.name?.trim() || input.name.trim().length < 2) errors.name = "নাম লিখুন";
  if (!phone) errors.phone = "সঠিক মোবাইল নম্বর দিন (যেমন ০১৭১২৩৪৫৬৭৮)";
  if (!input.address?.trim() || input.address.trim().length < 4) errors.address = "ডেলিভারির ঠিকানা লিখুন";
  let whatsappPhone: string | null = null;
  if (input.phoneIsWhatsapp) whatsappPhone = phone;
  else {
    whatsappPhone = normalizePhone(input.whatsappPhone ?? "");
    if (!whatsappPhone) errors.whatsappPhone = "সঠিক হোয়াটসঅ্যাপ নম্বর দিন (যেমন ০১৭১২৩৪৫৬৭৮)";
  }
  const lines = (input.lines ?? [])
    .map((l) => ({ productId: Number(l.productId), uom: String(l.uom), qty: parseNumberInput(l.qty) ?? "" }))
    .filter((l) => l.productId && l.qty && D(l.qty).gt(0));
  if (!lines.length) errors.lines = "অন্তত একটি পণ্য ও পরিমাণ দিন";
  if (lines.length > 20) errors.lines = "একবারে সর্বোচ্চ ২০টি আইটেম";
  if (input.preferredDate && !/^\d{4}-\d{2}-\d{2}$/.test(input.preferredDate)) errors.preferredDate = "তারিখ সঠিক নয়";
  if (Object.keys(errors).length) throw new ValidationError("ফরমে কিছু তথ্য ঠিক নেই", errors);
  await rateLimit(db, `order:phone:${phone}`, 5, 3600);

  for (const l of lines) {
    const p = await maybeOne(db, "select id from products where id=$1 and is_public and active", [l.productId]);
    if (!p) throw new ValidationError("একটি পণ্য পাওয়া যায়নি");
    if (D(l.qty).gt(10_000_000)) throw new ValidationError("পরিমাণ অনেক বেশি");
  }

  const orderNo = await nextDocNo(db, "SO");
  let ref = newPublicRef();
  for (let i = 0; i < 5 && (await maybeOne(db, "select 1 from orders where public_ref=$1", [ref])); i++) ref = newPublicRef();
  const o = await one(db,
    `insert into orders(order_no, public_ref, source, contact_name, contact_phone, delivery_address, preferred_date, customer_note, whatsapp_phone, account_id)
     values ($1,$2,'website',$3,$4,$5,$6,$7,$8,$9) returning id`,
    [orderNo, ref, input.name.trim().slice(0, 120), phone, input.address.trim().slice(0, 500), input.preferredDate || null, input.note?.trim().slice(0, 1000) || null,
     whatsappPhone, input.accountId ?? null]);
  await insertLines(db, o.id, lines);
  await event(db, o.id, null, "created", "ওয়েবসাইট থেকে অর্ডার রিকোয়েস্ট এসেছে", { ip });
  await audit(db, { action: "create", entity: "order", entityId: o.id, data: { source: "website" }, ip });
  return { orderId: o.id as number, orderNo, publicRef: ref, displayRef: formatRef(ref) };
}

/** Limited public status lookup. Requires both reference and phone; rate limited by IP and by reference. */
export async function trackOrder(db: Db, refInput: string, phoneInput: string, ip: string) {
  await rateLimit(db, `track:ip:${ip}`, 20, 600);
  const ref = normalizeRef(refInput ?? "");
  const phone = normalizePhone(phoneInput);
  if (ref.length >= 4) await rateLimit(db, `track:ref:${ref}`, 10, 3600);
  if (!/^MB[A-Z0-9]{8}$/.test(ref) || !phone) return null;
  const o = await maybeOne(db,
    `select id, public_ref, status, delivery_status, created_at, preferred_date,
            (select total from quotations where id = coalesce(o.accepted_quotation_id,
                (select id from quotations where order_id=o.id and status in ('sent','accepted') order by version desc limit 1))) as quote_total
       from orders o where public_ref=$1 and contact_phone=$2`, [ref, phone]);
  if (!o) return null;
  const lines = await q(db,
    `select p.name_bn, ol.qty, u.name_bn as uom, case when ol.factor > 0 then ol.delivered_base / ol.factor end as delivered
       from order_lines ol join products p on p.id=ol.product_id join uoms u on u.code=ol.uom where ol.order_id=$1 order by ol.line_no`, [o.id]);
  return {
    ref: formatRef(o.public_ref), status: o.status, statusLabel: ORDER_STATUS_BN[o.status],
    deliveryStatus: o.delivery_status, deliveryLabel: DELIVERY_STATUS_BN[o.delivery_status],
    createdAt: o.created_at, preferredDate: o.preferred_date, quoteTotal: o.quote_total, lines,
  };
}

// ───────────────────────── Staff side ─────────────────────────

export interface StaffOrderInput {
  source: "phone" | "counter" | "whatsapp" | "website";
  unitId: number; customerId?: number | null;
  contactName?: string; contactPhone?: string; deliveryAddress?: string | null; preferredDate?: string | null;
  note?: string | null; assignedTo?: number | null; nextFollowupAt?: string | null;
  lines: LineInput[];
}

export async function createStaffOrder(db: Db, actor: Actor, input: StaffOrderInput) {
  requireUnit(actor, "order.edit", input.unitId);
  let name = input.contactName?.trim(), phone = normalizePhone(input.contactPhone);
  if (input.customerId) {
    const c = await maybeOne(db, "select * from customers where id=$1", [input.customerId]);
    if (!c) throw new NotFoundError("গ্রাহক পাওয়া যায়নি");
    name = name || c.name; phone = phone || c.phone;
  }
  if (!name || !phone) throw new ValidationError("গ্রাহকের নাম ও সঠিক মোবাইল নম্বর দরকার");
  if (!input.lines?.length) throw new ValidationError("অন্তত একটি আইটেম দিন");
  const orderNo = await nextDocNo(db, "SO");
  const o = await one(db,
    `insert into orders(order_no, public_ref, source, unit_id, customer_id, contact_name, contact_phone, delivery_address, preferred_date,
                        customer_note, assigned_to, next_followup_at, last_contact_at, created_by)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12, now(), $13) returning id`,
    [orderNo, newPublicRef(), input.source, input.unitId, input.customerId ?? null, name, phone, input.deliveryAddress ?? null,
     input.preferredDate || null, input.note ?? null, input.assignedTo ?? actor.id, input.nextFollowupAt || null, actor.id]);
  await insertLines(db, o.id, input.lines);
  await event(db, o.id, actor.id, "created", `${SOURCE_BN[input.source]} অর্ডার এন্ট্রি`);
  await audit(db, { userId: actor.id, action: "create", entity: "order", entityId: o.id, unitId: input.unitId, data: input });
  return { orderId: o.id as number, orderNo };
}

/** Load an order and enforce unit scope. Unassigned website requests are visible to users who may assign units. */
export async function loadOrderForActor(db: Db, actor: Actor, orderId: number, perm: Parameters<typeof requirePerm>[1] = "order.view", lock = false) {
  requirePerm(actor, perm);
  const o = await maybeOne(db, `select * from orders where id=$1 ${lock ? "for update" : ""}`, [orderId]);
  if (!o) throw new NotFoundError("অর্ডার পাওয়া যায়নি");
  if (o.unit_id == null) {
    if (!can(actor, "order.assign_unit")) throw new ForbiddenError();
  } else if (!canUnit(actor, o.unit_id)) {
    throw new ForbiddenError("এই ইউনিটের অর্ডার দেখার অনুমতি নেই");
  }
  return o;
}

export async function getOrderDetail(db: Db, actor: Actor, orderId: number) {
  const o = await loadOrderForActor(db, actor, orderId);
  const lines = await q(db,
    `select ol.*, p.name_bn as product_name, p.sku, u.name_bn as uom_name, p.base_uom, bu.name_bn as base_uom_name,
            ol.qty_base - ol.delivered_base as remaining_base
       from order_lines ol join products p on p.id=ol.product_id join uoms u on u.code=ol.uom join uoms bu on bu.code=p.base_uom
      where ol.order_id=$1 order by ol.line_no`, [orderId]);
  const quotations = await q(db, "select * from quotations where order_id=$1 order by version desc", [orderId]);
  const challans = await q(db,
    `select c.*, v.reg_no, d.name as driver_name, t.trip_no, (select sum(qty_base) from challan_lines where challan_id=c.id) as total_base
       from challans c left join vehicles v on v.id=c.vehicle_id left join drivers d on d.id=c.driver_id left join trips t on t.id=c.trip_id
      where c.order_id=$1 order by c.id`, [orderId]);
  const invoices = await q(db, "select *, total - settled as outstanding from invoices where order_id=$1 order by id", [orderId]);
  const returns = await q(db, "select * from sales_returns where order_id=$1 order by id", [orderId]);
  const events = await q(db, "select e.*, u.full_name from order_events e left join users u on u.id=e.user_id where order_id=$1 order by e.at desc, e.id desc", [orderId]);
  const unit = o.unit_id ? await maybeOne(db, "select * from units where id=$1", [o.unit_id]) : null;
  const customer = o.customer_id ? await maybeOne(db, "select * from customers where id=$1", [o.customer_id]) : null;
  const balances = customer ? await customerBalances(db, actor, customer.id) : null;
  const assignee = o.assigned_to ? await maybeOne(db, "select id, full_name from users where id=$1", [o.assigned_to]) : null;
  const matches = !customer ? await findCustomersByPhone(db, o.contact_phone) : [];
  return { order: o, lines, quotations, challans, invoices, returns, events, unit, customer, balances, assignee, customerMatches: matches };
}

export interface OrderFilter {
  unitId?: number; assignedTo?: number; status?: string; deliveryStatus?: string; source?: string;
  from?: string; to?: string; followupDue?: boolean; search?: string; limit?: number;
}

export async function listOrders(db: Db, actor: Actor, f: OrderFilter = {}) {
  requirePerm(actor, "order.view");
  const scope = unitScope(actor);
  const canUnassigned = can(actor, "order.assign_unit");
  const phone = f.search ? normalizePhone(f.search) : null;
  return q(db,
    `select o.*, u.code as unit_code, us.full_name as assignee_name,
            (select coalesce(sum(amount),0) from order_lines where order_id=o.id) as total_amount,
            (o.next_followup_at is not null and o.next_followup_at <= now() and o.status not in ('completed','cancelled')) as followup_due
       from orders o left join units u on u.id=o.unit_id left join users us on us.id=o.assigned_to
      where ( ($1::smallint[] is null or o.unit_id = any($1)) and (o.unit_id is not null or $2) )
        and ($3::smallint is null or o.unit_id = $3)
        and ($4::int is null or o.assigned_to = $4)
        and ($5::text is null or o.status::text = $5)
        and ($6::text is null or o.delivery_status::text = $6)
        and ($7::text is null or o.source::text = $7)
        and ($8::date is null or o.created_at >= $8::date)
        and ($9::date is null or o.created_at < $9::date + 1)
        and (not $10 or (o.next_followup_at <= now() and o.status not in ('completed','cancelled')))
        and ($11::text is null or o.order_no ilike '%'||$11||'%' or o.contact_name ilike '%'||$11||'%' or o.contact_phone = $12 or o.public_ref = upper(replace($11,'-','')))
      order by o.created_at desc limit $13`,
    [scope, canUnassigned || actor.allUnits, f.unitId ?? null, f.assignedTo ?? null, f.status || null, f.deliveryStatus || null, f.source || null,
     f.from || null, f.to || null, !!f.followupDue, f.search?.trim() || null, phone ?? "-", f.limit ?? 200]);
}

export interface OrderUpdate {
  unitId?: number | null; assignedTo?: number | null; nextFollowupAt?: string | null; contactNote?: string | null;
  deliveryAddress?: string | null; preferredDate?: string | null; internalNote?: string | null; customerId?: number | null;
  /** recorded by staff after talking to the customer: 'own' = customer's vehicle, 'company' = Mojumder Builders vehicle */
  transportMode?: string | null;
}

export async function updateOrder(db: Db, actor: Actor, orderId: number, u: OrderUpdate) {
  const o = await loadOrderForActor(db, actor, orderId, "order.edit", true);
  const changes: Record<string, unknown> = {};
  if (u.unitId !== undefined && u.unitId !== o.unit_id) {
    requirePerm(actor, "order.assign_unit");
    if (!canUnit(actor, u.unitId)) throw new ForbiddenError("এই ইউনিটে অর্ডার দেওয়ার অনুমতি নেই");
    if (["confirmed", "completed"].includes(o.status)) throw new AppError("নিশ্চিত অর্ডারের ইউনিট বদলানো যায় না");
    changes.unit_id = u.unitId;
  }
  if (u.assignedTo !== undefined) changes.assigned_to = u.assignedTo;
  if (u.nextFollowupAt !== undefined) changes.next_followup_at = u.nextFollowupAt || null;
  if (u.deliveryAddress !== undefined) changes.delivery_address = u.deliveryAddress;
  if (u.preferredDate !== undefined) changes.preferred_date = u.preferredDate || null;
  if (u.internalNote !== undefined) changes.internal_note = u.internalNote;
  if (u.customerId !== undefined) changes.customer_id = u.customerId;
  if (u.transportMode !== undefined && (u.transportMode || null) !== o.transport_mode) {
    if (u.transportMode && !["own", "company"].includes(u.transportMode)) throw new ValidationError("গাড়ির ধরন সঠিক নয়");
    changes.transport_mode = u.transportMode || null;
  }
  if (u.contactNote) changes.last_contact_at = new Date().toISOString();
  const keys = Object.keys(changes);
  if (keys.length) {
    const set = keys.map((k, i) => `${k}=$${i + 2}`).join(", ");
    await db.query(`update orders set ${set}, updated_at=now() where id=$1`, [orderId, ...keys.map((k) => changes[k])]);
    const before = Object.fromEntries(keys.map((k) => [k, o[k]]));
    await event(db, orderId, actor.id, "edit", "অর্ডার তথ্য পরিবর্তন", { before, after: changes });
    await audit(db, { userId: actor.id, action: "update", entity: "order", entityId: orderId, unitId: o.unit_id, data: { before, after: changes } });
  }
  if (u.contactNote) await event(db, orderId, actor.id, "contact", u.contactNote);
}

export async function replaceOrderLines(db: Db, actor: Actor, orderId: number, lines: LineInput[]) {
  const o = await loadOrderForActor(db, actor, orderId, "order.edit", true);
  const hasQuote = await q(db, "select 1 from quotations where order_id=$1 limit 1", [orderId]);
  if (o.status !== "request" || hasQuote.length) throw new AppError("কোটেশন দেওয়ার পর আইটেমের পরিমাণ/দর নতুন কোটেশনে বদলান");
  if (!lines.length) throw new ValidationError("অন্তত একটি আইটেম দিন");
  const before = await q(db, "select product_id, uom, qty, rate from order_lines where order_id=$1 order by line_no", [orderId]);
  await db.query("delete from order_lines where order_id=$1", [orderId]);
  await insertLines(db, orderId, lines);
  await db.query("update orders set updated_at=now() where id=$1", [orderId]);
  await event(db, orderId, actor.id, "edit", "আইটেম তালিকা পরিবর্তন", { before, after: lines });
}

// ───────────── Quotation → acceptance → confirmation ─────────────

export interface QuoteInput {
  lines: { orderLineId: number; qty?: string; rate: string }[];
  transportCharge?: string; discount?: string; validUntil?: string | null; deliveryEstimate?: string | null; notes?: string | null;
}

export async function createQuotation(db: Db, actor: Actor, orderId: number, input: QuoteInput) {
  const o = await loadOrderForActor(db, actor, orderId, "order.quote", true);
  if (!o.unit_id) throw new ValidationError("কোটেশনের আগে ইউনিট নির্ধারণ করুন");
  requireUnit(actor, "order.quote", o.unit_id);
  if (!["request", "quoted", "accepted"].includes(o.status)) throw new AppError("এই অবস্থায় কোটেশন দেওয়া যায় না");
  const lines = await q(db, "select * from order_lines where order_id=$1 order by line_no", [orderId]);
  const byId = new Map(input.lines.map((l) => [Number(l.orderLineId), l]));
  const qlines = [];
  for (const ol of lines) {
    const li = byId.get(ol.id);
    if (!li || li.rate === undefined || li.rate === null || li.rate === "") throw new ValidationError("সব আইটেমের দর দিন");
    if (D(li.rate).lt(0)) throw new ValidationError("দর ঋণাত্মক হতে পারে না");
    const qn = li.qty ? D(li.qty) : D(ol.qty);
    if (qn.lte(0)) throw new ValidationError("পরিমাণ শূন্যের বেশি হতে হবে");
    qlines.push({ ol, qty: qty(qn), qtyBase: qty(qn.mul(ol.factor)), rate: fmtRate(li.rate), amount: money(qn.mul(li.rate)) });
  }
  const subtotal = money(sum(qlines.map((l) => l.amount)));
  const transport = money(input.transportCharge || 0), discount = money(input.discount || 0);
  const total = money(D(subtotal).plus(transport).minus(discount));
  if (D(total).lt(0)) throw new ValidationError("ছাড় মোটের চেয়ে বেশি");
  await db.query("update quotations set status='superseded' where order_id=$1 and status in ('sent','draft')", [orderId]);
  const ver = (await one(db, "select coalesce(max(version),0)+1 as v from quotations where order_id=$1", [orderId])).v;
  const quoteNo = await nextDocNo(db, "QT");
  const qt = await one(db,
    `insert into quotations(quote_no, order_id, version, status, valid_until, transport_charge, discount, subtotal, total, delivery_estimate, notes, created_by)
     values ($1,$2,$3,'sent',$4,$5,$6,$7,$8,$9,$10,$11) returning *`,
    [quoteNo, orderId, ver, input.validUntil || null, transport, discount, subtotal, total, input.deliveryEstimate ?? null, input.notes ?? null, actor.id]);
  for (const l of qlines) {
    await db.query(
      `insert into quotation_lines(quotation_id, order_line_id, product_id, uom, qty, factor, qty_base, rate, amount) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [qt.id, l.ol.id, l.ol.product_id, l.ol.uom, l.qty, l.ol.factor, l.qtyBase, l.rate, l.amount]);
  }
  await db.query("update orders set status='quoted', last_contact_at=now(), updated_at=now() where id=$1", [orderId]);
  await event(db, orderId, actor.id, "quote", `কোটেশন ${quoteNo} (সংস্করণ ${ver}) — মোট ${total}`, { quotationId: qt.id });
  await audit(db, { userId: actor.id, action: "quote", entity: "order", entityId: orderId, unitId: o.unit_id, data: { quoteNo, total } });
  return qt;
}

/** Record that the customer agreed to a quotation. Order lines take the quoted qty/rate. */
export async function recordQuoteAcceptance(db: Db, actor: Actor, quotationId: number, via: string, note?: string) {
  const qt = await maybeOne(db, "select * from quotations where id=$1 for update", [quotationId]);
  if (!qt) throw new NotFoundError("কোটেশন পাওয়া যায়নি");
  const o = await loadOrderForActor(db, actor, qt.order_id, "order.quote", true);
  if (qt.status === "accepted") return { alreadyAccepted: true };
  if (qt.status !== "sent") throw new AppError("এই কোটেশন আর বৈধ নয়");
  if (qt.valid_until && qt.valid_until < (await one(db, "select current_date::text as d")).d) throw new AppError("কোটেশনের মেয়াদ শেষ; নতুন কোটেশন দিন");
  const qlines = await q(db, "select * from quotation_lines where quotation_id=$1", [quotationId]);
  for (const l of qlines) {
    await db.query("update order_lines set qty=$2, qty_base=$3, rate=$4, amount=$5 where id=$1", [l.order_line_id, l.qty, l.qty_base, l.rate, l.amount]);
  }
  await db.query("update quotations set status='accepted', accepted_at=now(), accepted_via=$2, accepted_recorded_by=$3 where id=$1", [quotationId, via, actor.id]);
  await db.query("update orders set status='accepted', accepted_quotation_id=$2, last_contact_at=now(), updated_at=now() where id=$1", [o.id, quotationId]);
  await event(db, o.id, actor.id, "accepted", `গ্রাহক কোটেশন ${qt.quote_no}-এ সম্মত (${via})${note ? ": " + note : ""}`);
  await audit(db, { userId: actor.id, action: "quote_accepted", entity: "order", entityId: o.id, unitId: o.unit_id, data: { quotationId, via } });
  return { alreadyAccepted: false };
}

/**
 * Confirm order and allocate stock. Idempotent: confirming an already confirmed order changes nothing.
 * Concurrency: order row lock + conditional allocation update (see inventory.allocate).
 */
export async function confirmOrder(db: Db, actor: Actor, orderId: number, opts: { warehouseId?: number } = {}) {
  const o = await loadOrderForActor(db, actor, orderId, "order.confirm", true);
  requireUnit(actor, "order.confirm", o.unit_id);
  if (o.status === "confirmed" || o.status === "completed") return { alreadyConfirmed: true, creditWarning: null };
  if (o.status !== "accepted") throw new AppError("গ্রাহকের সম্মতি রেকর্ড করার পর অর্ডার নিশ্চিত করা যায়");

  // ensure a customer record exists (website/phone requests may only have contact details)
  let customerId = o.customer_id;
  if (!customerId) {
    const matches = await findCustomersByPhone(db, o.contact_phone);
    customerId = matches[0]?.id ?? (await createCustomer(db, null, { name: o.contact_name, phone: o.contact_phone, address: o.delivery_address, home_unit_id: o.unit_id })).id;
  }

  const wh = opts.warehouseId
    ? await maybeOne(db, "select * from warehouses where id=$1 and unit_id=$2 and active", [opts.warehouseId, o.unit_id])
    : await maybeOne(db, "select * from warehouses where unit_id=$1 and active order by id limit 1", [o.unit_id]);
  if (!wh) throw new ValidationError("এই ইউনিটের গুদাম পাওয়া যায়নি");

  const lines = await q(db, "select ol.*, p.name_bn from order_lines ol join products p on p.id=ol.product_id where order_id=$1 order by line_no for update of ol", [orderId]);
  for (const l of lines) {
    if (l.rate == null) throw new ValidationError("সব আইটেমের দর নির্ধারিত হয়নি");
    const need = D(l.qty_base).minus(l.delivered_base).minus(l.allocated_base);
    if (need.lte(0)) continue;
    const ok = await allocate(db, wh.id, l.product_id, qty(need));
    if (!ok) {
      const av = await maybeOne(db, "select on_hand - allocated as available from stock_balances where warehouse_id=$1 and product_id=$2", [wh.id, l.product_id]);
      throw new AppError(`"${l.name_bn}" পর্যাপ্ত স্টক নেই — উপলভ্য ${av?.available ?? 0}, প্রয়োজন ${need.toString()}`, "insufficient_stock", 409);
    }
    await db.query("update order_lines set allocated_base = allocated_base + $2, warehouse_id=$3 where id=$1", [l.id, qty(need), wh.id]);
  }
  await db.query("update orders set status='confirmed', customer_id=$2, confirmed_at=now(), confirmed_by=$3, updated_at=now() where id=$1", [orderId, customerId, actor.id]);

  // credit limit warning (not a block in v1)
  let creditWarning: string | null = null;
  const c = await one(db, "select credit_limit from customers where id=$1", [customerId]);
  if (D(c.credit_limit).gt(0)) {
    const bal = await customerBalances(db, { ...actor, allUnits: true, unitIds: [] }, customerId);
    const exposure = D(bal.receivable).minus(bal.advance).plus(sum(lines.map((l) => l.amount ?? 0)));
    if (exposure.gt(c.credit_limit)) creditWarning = `ক্রেডিট সীমা (${c.credit_limit}) অতিক্রম করবে: সম্ভাব্য বকেয়া ${money(exposure)}`;
  }
  await event(db, orderId, actor.id, "confirmed", `অর্ডার নিশ্চিত; ${wh.name}-এ স্টক বরাদ্দ`, { warehouseId: wh.id, creditWarning });
  await audit(db, { userId: actor.id, action: "confirm", entity: "order", entityId: orderId, unitId: o.unit_id });
  return { alreadyConfirmed: false, creditWarning };
}

/** Cancel (no deliveries) or close remaining (after partial delivery). Releases unused allocation. */
export async function cancelOrder(db: Db, actor: Actor, orderId: number, reason: string) {
  const o = await loadOrderForActor(db, actor, orderId, "order.cancel", true);
  if (o.unit_id) requireUnit(actor, "order.cancel", o.unit_id);
  if (["cancelled", "completed"].includes(o.status)) return { already: true };
  if (!reason?.trim()) throw new ValidationError("বাতিলের কারণ লিখুন");
  const drafts = await q(db, "select id from challans where order_id=$1 and status='draft'", [orderId]);
  if (drafts.length) throw new AppError("খসড়া চালান আগে বাতিল করুন");
  const lines = await q(db, "select * from order_lines where order_id=$1 for update", [orderId]);
  let delivered = false;
  for (const l of lines) {
    if (D(l.allocated_base).gt(0)) {
      await release(db, l.warehouse_id, l.product_id, l.allocated_base);
      await db.query("update order_lines set allocated_base=0 where id=$1", [l.id]);
    }
    if (D(l.delivered_base).gt(0)) delivered = true;
  }
  const status = delivered ? "completed" : "cancelled";
  await db.query("update orders set status=$2, cancelled_at=now(), cancel_reason=$3, updated_at=now() where id=$1", [orderId, status, reason]);
  await event(db, orderId, actor.id, "cancel", delivered ? `অবশিষ্ট অংশ বন্ধ: ${reason}` : `অর্ডার বাতিল: ${reason}`);
  await audit(db, { userId: actor.id, action: "cancel", entity: "order", entityId: orderId, unitId: o.unit_id, data: { reason } });
  return { already: false, status };
}

export async function refreshOrderDeliveryStatus(db: Db, orderId: number) {
  const r = await one(db, "select coalesce(sum(qty_base),0) as ordered, coalesce(sum(delivered_base),0) as delivered from order_lines where order_id=$1", [orderId]);
  const ds = D(r.delivered).eq(0) ? "not_started" : D(r.delivered).gte(r.ordered) ? "delivered" : "partial";
  await db.query(
    `update orders set delivery_status=$2::delivery_status, status = case when $2::text='delivered' and status='confirmed' then 'completed'::order_status else status end, updated_at=now() where id=$1`,
    [orderId, ds]);
  return ds;
}

export async function addOrderNote(db: Db, actor: Actor, orderId: number, note: string) {
  await loadOrderForActor(db, actor, orderId, "order.view");
  if (!note?.trim()) throw new ValidationError("নোট লিখুন");
  await event(db, orderId, actor.id, "note", note.trim());
}

export { event as orderEvent };
export { ConflictError };
