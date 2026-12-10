import { Db, maybeOne, one, q } from "@/lib/db";
import { D, Decimal, money, qty, sum } from "@/lib/num";
import { Actor, requirePerm, requireUnit, unitScope } from "@/lib/permissions";
import { AppError, NotFoundError, ValidationError } from "@/lib/errors";
import { nextDocNo } from "@/lib/numbering";
import { audit } from "@/lib/audit";
import { postJournal } from "./ledger";
import { stockIn } from "./inventory";
import { loadOrderForActor, orderEvent } from "./orders";

// ───────────── Invoices ─────────────

/**
 * Invoice whole posted challans of an order. Each challan line can be invoiced exactly once
 * (unique invoice_lines.challan_line_id), so a resubmitted request cannot double-bill.
 */
export async function createInvoice(db: Db, actor: Actor, orderId: number, opts: { challanIds?: number[]; discount?: string; invoiceDate?: string | null; dueDate?: string | null; notes?: string | null } = {}) {
  const o = await loadOrderForActor(db, actor, orderId, "invoice.create", true);
  requireUnit(actor, "invoice.create", o.unit_id);
  if (!o.customer_id) throw new AppError("গ্রাহক নির্ধারিত নয়");
  const challans = await q(db,
    `select * from challans where order_id=$1 and status='posted' and ($2::int[] is null or id = any($2))
        and exists (select 1 from challan_lines cl where cl.challan_id=challans.id and not cl.invoiced) order by id for update`,
    [orderId, opts.challanIds?.length ? opts.challanIds : null]);
  if (!challans.length) throw new AppError("ইনভয়েস করার মতো পোস্ট করা চালান নেই");
  const cids = challans.map((c) => c.id);
  const lines = await q(db,
    `select cl.*, ol.rate, ol.factor, ol.id as ol_id, p.name_bn from challan_lines cl join order_lines ol on ol.id=cl.order_line_id
       join products p on p.id=cl.product_id where cl.challan_id = any($1) and not cl.invoiced order by cl.id for update of cl`, [cids]);
  const prepared = lines.map((l) => {
    if (l.rate == null) throw new AppError("অর্ডার লাইনের দর নেই");
    return { ...l, amount: money(D(l.qty).mul(l.rate)) };
  });
  const subtotal = money(sum(prepared.map((l) => l.amount)));
  const freight = money(sum(challans.map((c) => c.freight_charge)));
  const discount = money(opts.discount || 0);
  const total = money(D(subtotal).plus(freight).minus(discount));
  if (D(total).lt(0)) throw new ValidationError("ছাড় মোটের চেয়ে বেশি");
  const no = await nextDocNo(db, "INV");
  const inv = await one(db,
    `insert into invoices(invoice_no, order_id, customer_id, unit_id, invoice_date, due_date, subtotal, freight, discount, total, status, notes, posted_at, created_by)
     values ($1,$2,$3,$4,coalesce($5::date,current_date),$6,$7,$8,$9,$10,'posted',$11,now(),$12) returning *`,
    [no, orderId, o.customer_id, o.unit_id, opts.invoiceDate || null, opts.dueDate || null, subtotal, freight, discount, total, opts.notes ?? null, actor.id]);
  for (const l of prepared) {
    await db.query(
      `insert into invoice_lines(invoice_id, challan_line_id, order_line_id, product_id, description, uom, qty, qty_base, rate, amount) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [inv.id, l.id, l.ol_id, l.product_id, l.name_bn, l.uom, l.qty, l.qty_base, l.rate, l.amount]);
    await db.query("update challan_lines set invoiced=true where id=$1", [l.id]);
    await db.query("update order_lines set invoiced_base = invoiced_base + $2 where id=$1", [l.ol_id, l.qty_base]);
  }
  for (const c of challans) await db.query("insert into invoice_challans(invoice_id, challan_id) values ($1,$2)", [inv.id, c.id]);
  await postJournal(db, {
    date: inv.invoice_date, sourceType: "invoice", sourceId: inv.id, memo: `ইনভয়েস ${no}`, userId: actor.id,
    lines: [
      { key: "ar", unitId: o.unit_id, debit: total, customerId: o.customer_id },
      { key: "sales_discount", unitId: o.unit_id, debit: discount },
      { key: "sales", unitId: o.unit_id, credit: subtotal, customerId: o.customer_id },
      { key: "freight_income", unitId: o.unit_id, credit: freight, tripId: challans.length === 1 ? challans[0].trip_id : null },
    ],
  });
  await orderEvent(db, orderId, actor.id, "invoice", `ইনভয়েস ${no} — মোট ${total}`);
  await audit(db, { userId: actor.id, action: "create", entity: "invoice", entityId: inv.id, unitId: o.unit_id, data: { total } });
  return inv;
}

export async function getInvoice(db: Db, actor: Actor, id: number) {
  const inv = await maybeOne(db,
    `select i.*, i.total - i.settled as outstanding, c.name as customer_name, c.phone as customer_phone, c.address as customer_address, c.code as customer_code,
            o.order_no, o.delivery_address, u.name_bn as unit_name, u.code as unit_code
       from invoices i join customers c on c.id=i.customer_id left join orders o on o.id=i.order_id join units u on u.id=i.unit_id where i.id=$1`, [id]);
  if (!inv) throw new NotFoundError("ইনভয়েস পাওয়া যায়নি");
  requireUnit(actor, "order.view", inv.unit_id);
  inv.lines = await q(db, "select il.*, um.name_bn as uom_name from invoice_lines il join uoms um on um.code=il.uom where invoice_id=$1 order by il.id", [id]);
  inv.challans = await q(db, "select c.challan_no, c.challan_date from invoice_challans ic join challans c on c.id=ic.challan_id where ic.invoice_id=$1", [id]);
  inv.allocations = await q(db,
    `select ca.*, case ca.source_type when 'receipt' then (select receipt_no from customer_receipts where id=ca.source_id)
                                      when 'credit_note' then (select return_no from sales_returns where id=ca.source_id) else 'OPENING' end as source_no
       from customer_allocations ca where invoice_id=$1 order by id`, [id]);
  return inv;
}

// ───────────── Receipts & allocation ─────────────

export interface ReceiptInput {
  customerId: number; unitId: number; amount: string; accountId: number; method?: string; reference?: string | null;
  note?: string | null; receiptDate?: string | null; idempotencyKey?: string | null;
  applyTo?: { invoiceId: number; amount: string }[];
}

/**
 * Money received from a customer. Always credited first to Customer advance; allocation to invoices
 * is a separate posting. With the same idempotency key, a resubmission returns the original receipt.
 */
export async function createReceipt(db: Db, actor: Actor, r: ReceiptInput) {
  requireUnit(actor, "receipt.create", r.unitId);
  if (r.idempotencyKey) {
    const ex = await maybeOne(db, "select * from customer_receipts where idempotency_key=$1", [r.idempotencyKey]);
    if (ex) return { receipt: ex, duplicate: true };
  }
  if (!D(r.amount).gt(0)) throw new ValidationError("টাকার পরিমাণ দিন");
  const cust = await maybeOne(db, "select id from customers where id=$1", [r.customerId]);
  if (!cust) throw new NotFoundError("গ্রাহক পাওয়া যায়নি");
  const acc = await maybeOne(db, "select * from accounts where id=$1 and is_cash_like", [r.accountId]);
  if (!acc) throw new ValidationError("নগদ/ব্যাংক হিসাব নির্বাচন করুন");
  const no = await nextDocNo(db, "MR");
  const ins = await q(db,
    `insert into customer_receipts(receipt_no, customer_id, unit_id, receipt_date, amount, account_id, method, reference, note, idempotency_key, created_by)
     values ($1,$2,$3,coalesce($4::date,current_date),$5,$6,$7,$8,$9,$10,$11)
     on conflict (idempotency_key) do nothing returning *`,
    [no, r.customerId, r.unitId, r.receiptDate || null, money(r.amount), acc.id, r.method ?? (acc.system_key === "bank" ? "bank" : acc.system_key === "mobile_bank" ? "mobile" : "cash"), r.reference ?? null, r.note ?? null, r.idempotencyKey ?? null, actor.id]);
  if (!ins.length) return { receipt: await one(db, "select * from customer_receipts where idempotency_key=$1", [r.idempotencyKey]), duplicate: true };
  const rec = ins[0];
  await postJournal(db, {
    date: rec.receipt_date, sourceType: "customer_receipt", sourceId: rec.id, memo: `টাকা গ্রহণ ${no}`, userId: actor.id,
    lines: [
      { accountId: acc.id, unitId: r.unitId, debit: rec.amount, customerId: r.customerId },
      { key: "customer_advance", unitId: r.unitId, credit: rec.amount, customerId: r.customerId },
    ],
  });
  await audit(db, { userId: actor.id, action: "create", entity: "customer_receipt", entityId: rec.id, unitId: r.unitId, data: r });
  for (const a of r.applyTo ?? []) {
    if (D(a.amount).gt(0)) await allocateToInvoice(db, actor, { sourceType: "receipt", sourceId: rec.id, invoiceId: a.invoiceId, amount: a.amount });
  }
  return { receipt: await one(db, "select * from customer_receipts where id=$1", [rec.id]), duplicate: false };
}

/** Apply part of a receipt / credit note (customer's advance) against an invoice. */
export async function allocateToInvoice(db: Db, actor: Actor, a: { sourceType: "receipt" | "credit_note"; sourceId: number; invoiceId: number; amount: string }) {
  requirePerm(actor, "receipt.allocate");
  const amt = D(money(a.amount));
  if (!amt.gt(0)) throw new ValidationError("সমন্বয়ের পরিমাণ দিন");
  const src = a.sourceType === "receipt"
    ? await maybeOne(db, "select id, customer_id, unit_id, amount as total, applied, receipt_no as no from customer_receipts where id=$1 for update", [a.sourceId])
    : await maybeOne(db, "select id, customer_id, unit_id, credit_amount as total, applied, return_no as no from sales_returns where id=$1 and status='posted' for update", [a.sourceId]);
  if (!src) throw new NotFoundError("জমা/ক্রেডিট পাওয়া যায়নি");
  const inv = await maybeOne(db, "select * from invoices where id=$1 for update", [a.invoiceId]);
  if (!inv) throw new NotFoundError("ইনভয়েস পাওয়া যায়নি");
  requireUnit(actor, "receipt.allocate", src.unit_id);
  requireUnit(actor, "receipt.allocate", inv.unit_id);
  if (src.customer_id !== inv.customer_id) throw new ValidationError("ভিন্ন গ্রাহকের ইনভয়েসে সমন্বয় করা যায় না");
  if (inv.status !== "posted") throw new AppError("ইনভয়েস পোস্ট করা নয়");
  const unapplied = D(src.total).minus(src.applied), outstanding = D(inv.total).minus(inv.settled);
  if (amt.gt(unapplied)) throw new ValidationError(`অসমন্বিত জমা মাত্র ${unapplied.toFixed(2)}`);
  if (amt.gt(outstanding)) throw new ValidationError(`ইনভয়েসের বকেয়া মাত্র ${outstanding.toFixed(2)}`);
  const al = await one(db,
    "insert into customer_allocations(source_type, source_id, invoice_id, customer_id, amount, created_by) values ($1,$2,$3,$4,$5,$6) returning *",
    [a.sourceType, a.sourceId, a.invoiceId, inv.customer_id, money(amt), actor.id]);
  await db.query(`update ${a.sourceType === "receipt" ? "customer_receipts" : "sales_returns"} set applied = applied + $2 where id=$1`, [a.sourceId, money(amt)]);
  await db.query("update invoices set settled = settled + $2 where id=$1", [a.invoiceId, money(amt)]);
  const sameUnit = src.unit_id === inv.unit_id;
  await postJournal(db, {
    date: al.alloc_date, sourceType: "customer_allocation", sourceId: al.id, memo: `${src.no} → ${inv.invoice_no} সমন্বয়`, userId: actor.id,
    lines: sameUnit
      ? [
          { key: "customer_advance", unitId: inv.unit_id, debit: money(amt), customerId: inv.customer_id },
          { key: "ar", unitId: inv.unit_id, credit: money(amt), customerId: inv.customer_id },
        ]
      : [
          { key: "customer_advance", unitId: src.unit_id, debit: money(amt), customerId: inv.customer_id },
          { key: "inter_unit", unitId: src.unit_id, credit: money(amt) },
          { key: "inter_unit", unitId: inv.unit_id, debit: money(amt) },
          { key: "ar", unitId: inv.unit_id, credit: money(amt), customerId: inv.customer_id },
        ],
  });
  await audit(db, { userId: actor.id, action: "allocate", entity: "invoice", entityId: inv.id, unitId: inv.unit_id, data: a });
  return al;
}

export async function getReceipt(db: Db, actor: Actor, id: number) {
  const r = await maybeOne(db,
    `select r.*, r.amount - r.applied as unapplied, c.name as customer_name, c.phone as customer_phone, c.code as customer_code,
            a.name_bn as account_name, u.name_bn as unit_name, us.full_name as received_by
       from customer_receipts r join customers c on c.id=r.customer_id join accounts a on a.id=r.account_id join units u on u.id=r.unit_id
       left join users us on us.id=r.created_by where r.id=$1`, [id]);
  if (!r) throw new NotFoundError();
  requireUnit(actor, "order.view", r.unit_id);
  r.allocations = await q(db, "select ca.*, i.invoice_no from customer_allocations ca join invoices i on i.id=ca.invoice_id where source_type='receipt' and source_id=$1", [id]);
  return r;
}

export async function listInvoices(db: Db, actor: Actor, f: { customerId?: number; openOnly?: boolean } = {}) {
  requirePerm(actor, "order.view");
  return q(db,
    `select i.*, i.total - i.settled as outstanding, c.name as customer_name, u.code as unit_code from invoices i join customers c on c.id=i.customer_id join units u on u.id=i.unit_id
      where ($1::smallint[] is null or i.unit_id = any($1)) and ($2::int is null or i.customer_id=$2) and (not $3 or i.total > i.settled)
      order by i.invoice_date desc, i.id desc limit 300`, [unitScope(actor), f.customerId ?? null, !!f.openOnly]);
}

export async function listReceipts(db: Db, actor: Actor) {
  requirePerm(actor, "order.view");
  return q(db,
    `select r.*, r.amount - r.applied as unapplied, c.name as customer_name, u.code as unit_code from customer_receipts r join customers c on c.id=r.customer_id join units u on u.id=r.unit_id
      where ($1::smallint[] is null or r.unit_id = any($1)) order by r.receipt_date desc, r.id desc limit 300`, [unitScope(actor)]);
}

// ───────────── Sales returns (credit note) ─────────────

/**
 * Goods returned by the customer. Stock comes back at the original dispatch cost.
 * Credit (returned qty × order rate) is limited to what was invoiced, and becomes customer credit that can be applied to invoices.
 */
export async function createSalesReturn(db: Db, actor: Actor, orderId: number, input: { lines: { orderLineId: number; qty: string }[]; reason: string; returnDate?: string | null }) {
  const o = await loadOrderForActor(db, actor, orderId, "sales_return.create", true);
  requireUnit(actor, "sales_return.create", o.unit_id);
  if (!input.reason?.trim()) throw new ValidationError("ফেরতের কারণ লিখুন");
  const lines = input.lines.filter((l) => l.qty && D(l.qty).gt(0));
  if (!lines.length) throw new ValidationError("ফেরতের পরিমাণ দিন");
  const no = await nextDocNo(db, "SR");
  const first = await one(db, "select warehouse_id from order_lines where id=$1", [lines[0].orderLineId]);
  const sr = await one(db,
    `insert into sales_returns(return_no, order_id, customer_id, unit_id, warehouse_id, return_date, reason, status, posted_at, created_by)
     values ($1,$2,$3,$4,$5,coalesce($6::date,current_date),$7,'posted',now(),$8) returning *`,
    [no, orderId, o.customer_id, o.unit_id, first.warehouse_id, input.returnDate || null, input.reason, actor.id]);
  let credit = D(0), costTotal = D(0);
  for (const l of lines) {
    const ol = await maybeOne(db, "select * from order_lines where id=$1 and order_id=$2 for update", [l.orderLineId, orderId]);
    if (!ol) throw new ValidationError("অর্ডার লাইন পাওয়া যায়নি");
    const qb = D(l.qty).mul(ol.factor);
    if (qb.gt(D(ol.delivered_base).minus(ol.returned_base))) throw new ValidationError("পাঠানো পরিমাণের চেয়ে বেশি ফেরত নেওয়া যায় না");
    // average cost at which this line was dispatched
    const c = await one(db, "select coalesce(sum(qty_base*unit_cost)/nullif(sum(qty_base),0),0) as cost from challan_lines cl join challans ch on ch.id=cl.challan_id where cl.order_line_id=$1 and ch.status='posted'", [ol.id]);
    const creditableBase = Decimal.min(qb, Decimal.max(D(ol.invoiced_base).minus(ol.returned_base), 0));
    const amount = money(creditableBase.div(ol.factor).mul(ol.rate ?? 0));
    const rl = await one(db, "insert into sales_return_lines(return_id, order_line_id, product_id, qty_base, rate, amount) values ($1,$2,$3,$4,$5,$6) returning id",
      [sr.id, ol.id, ol.product_id, qty(qb), ol.rate ?? 0, amount]);
    const inn = await stockIn(db, { warehouseId: ol.warehouse_id, productId: ol.product_id, qtyBase: qty(qb), unitCost: c.cost, type: "sales_return", docType: "sales_return", docId: sr.id, docLineId: rl.id, date: sr.return_date, userId: actor.id });
    costTotal = costTotal.plus(inn.value);
    credit = credit.plus(amount);
    await db.query("update order_lines set returned_base = returned_base + $2 where id=$1", [ol.id, qty(qb)]);
  }
  await db.query("update sales_returns set credit_amount=$2 where id=$1", [sr.id, money(credit)]);
  if (costTotal.gt(0) || credit.gt(0)) {
    await postJournal(db, {
      date: sr.return_date, sourceType: "sales_return", sourceId: sr.id, memo: `বিক্রয় ফেরত ${no}`, userId: actor.id,
      lines: [
        { key: "inventory", unitId: o.unit_id, debit: money(costTotal) },
        { key: "cogs", unitId: o.unit_id, credit: money(costTotal) },
        { key: "sales_returns", unitId: o.unit_id, debit: money(credit), customerId: o.customer_id },
        { key: "customer_advance", unitId: o.unit_id, credit: money(credit), customerId: o.customer_id },
      ],
    });
  }
  await orderEvent(db, orderId, actor.id, "return", `ফেরত ${no}: ক্রেডিট ${money(credit)} — ${input.reason}`);
  await audit(db, { userId: actor.id, action: "create", entity: "sales_return", entityId: sr.id, unitId: o.unit_id, data: input });
  return { ...sr, credit_amount: money(credit) };
}
