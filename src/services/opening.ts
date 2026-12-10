import { Db, maybeOne, one } from "@/lib/db";
import { D, money, qty } from "@/lib/num";
import { Actor, requireUnit } from "@/lib/permissions";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { stockIn } from "./inventory";
import { postJournal } from "./ledger";
import { audit } from "@/lib/audit";

/**
 * Opening balances. Each call is a separate source document ("opening_*", id from a sequence row in
 * opening_docs) so it posts exactly once. Imports call these after approval.
 */
async function newOpeningDoc(db: Db, kind: string, ref: string | null, userId: number) {
  const r = await db.query("insert into opening_docs(kind, ref, created_by) values ($1,$2,$3) on conflict (ref) do nothing returning id", [kind, ref, userId]);
  if (!r.rows.length) throw new ValidationError(`এই opening এন্ট্রি (${ref}) আগেই পোস্ট হয়েছে`);
  return r.rows[0].id as number;
}

export async function postOpeningStock(db: Db, actor: Actor, a: { warehouseId: number; productId: number; qtyBase: string; unitCost: string; date?: string; ref?: string | null }) {
  const wh = await maybeOne(db, "select * from warehouses where id=$1", [a.warehouseId]);
  if (!wh) throw new NotFoundError("গুদাম পাওয়া যায়নি");
  requireUnit(actor, "import.approve", wh.unit_id);
  if (!D(a.qtyBase).gt(0)) throw new ValidationError("পরিমাণ শূন্যের বেশি হতে হবে");
  if (D(a.unitCost).lt(0)) throw new ValidationError("cost ঋণাত্মক হতে পারে না");
  const docId = await newOpeningDoc(db, "stock", a.ref ?? null, actor.id);
  const r = await stockIn(db, { warehouseId: a.warehouseId, productId: a.productId, qtyBase: qty(a.qtyBase), unitCost: a.unitCost, type: "opening", docType: "opening_stock", docId, docLineId: docId, date: a.date, userId: actor.id });
  if (D(r.value).gt(0)) {
    await postJournal(db, {
      date: a.date ?? (await one(db, "select current_date::text d")).d, sourceType: "opening_stock", sourceId: docId, memo: "প্রারম্ভিক স্টক", userId: actor.id,
      lines: [{ key: "inventory", unitId: wh.unit_id, debit: r.value }, { key: "opening_equity", unitId: wh.unit_id, credit: r.value }],
    });
  }
  await audit(db, { userId: actor.id, action: "opening_stock", entity: "product", entityId: a.productId, unitId: wh.unit_id, data: a });
  return docId;
}

/** amount > 0 = customer owes us (receivable); amount < 0 = customer advance held by us. */
export async function postOpeningCustomerBalance(db: Db, actor: Actor, a: { customerId: number; unitId: number; amount: string; date?: string; ref?: string | null }) {
  requireUnit(actor, "import.approve", a.unitId);
  const amt = D(a.amount);
  if (amt.eq(0)) throw new ValidationError("শূন্য ব্যালান্স");
  const docId = await newOpeningDoc(db, "customer", a.ref ?? null, actor.id);
  const date = a.date ?? (await one(db, "select current_date::text d")).d;
  if (amt.gt(0)) {
    // receivable: represented as an opening invoice so receipts can be allocated against it
    const inv = await one(db,
      `insert into invoices(invoice_no, customer_id, unit_id, invoice_date, subtotal, total, status, notes, posted_at, created_by)
       values ($1,$2,$3,$4,$5,$5,'posted','প্রারম্ভিক বকেয়া', now(), $6) returning id`,
      [`OPEN-C-${docId}`, a.customerId, a.unitId, date, money(amt), actor.id]);
    await postJournal(db, { date, sourceType: "opening_customer", sourceId: docId, memo: `প্রারম্ভিক বকেয়া (ইনভয়েস #${inv.id})`, userId: actor.id,
      lines: [{ key: "ar", unitId: a.unitId, debit: money(amt), customerId: a.customerId }, { key: "opening_equity", unitId: a.unitId, credit: money(amt) }] });
  } else {
    // advance: represented as an opening receipt (cash account not touched) so it can be applied to invoices
    const cash = await one(db, "select id from accounts where system_key='cash'");
    await db.query(
      `insert into customer_receipts(receipt_no, customer_id, unit_id, receipt_date, amount, account_id, method, note, created_by)
       values ($1,$2,$3,$4,$5,$6,'cash','প্রারম্ভিক অগ্রিম (নগদ হিসাব স্পর্শ করে না)',$7)`,
      [`OPEN-A-${docId}`, a.customerId, a.unitId, date, money(amt.abs()), cash.id, actor.id]);
    await postJournal(db, { date, sourceType: "opening_customer", sourceId: docId, memo: "প্রারম্ভিক অগ্রিম", userId: actor.id,
      lines: [{ key: "opening_equity", unitId: a.unitId, debit: money(amt.abs()) }, { key: "customer_advance", unitId: a.unitId, credit: money(amt.abs()), customerId: a.customerId }] });
  }
  await audit(db, { userId: actor.id, action: "opening_balance", entity: "customer", entityId: a.customerId, unitId: a.unitId, data: a });
  return docId;
}

/** amount > 0 = we owe supplier (payable); amount < 0 = advance paid to supplier. */
export async function postOpeningSupplierBalance(db: Db, actor: Actor, a: { supplierId: number; unitId: number; amount: string; date?: string; ref?: string | null }) {
  requireUnit(actor, "import.approve", a.unitId);
  const amt = D(a.amount);
  if (amt.eq(0)) throw new ValidationError("শূন্য ব্যালান্স");
  const docId = await newOpeningDoc(db, "supplier", a.ref ?? null, actor.id);
  const date = a.date ?? (await one(db, "select current_date::text d")).d;
  if (amt.gt(0)) {
    await db.query(`insert into supplier_bills(bill_no, supplier_ref, supplier_id, unit_id, bill_date, total, created_by) values ($1,'OPENING',$2,$3,$4,$5,$6)`,
      [`OPEN-S-${docId}`, a.supplierId, a.unitId, date, money(amt), actor.id]);
    await postJournal(db, { date, sourceType: "opening_supplier", sourceId: docId, memo: "প্রারম্ভিক দেনা", userId: actor.id,
      lines: [{ key: "opening_equity", unitId: a.unitId, debit: money(amt) }, { key: "ap", unitId: a.unitId, credit: money(amt), supplierId: a.supplierId }] });
  } else {
    const cash = await one(db, "select id from accounts where system_key='cash'");
    await db.query(`insert into supplier_payments(payment_no, supplier_id, unit_id, payment_date, amount, account_id, method, reference, created_by) values ($1,$2,$3,$4,$5,$6,'opening','OPENING',$7)`,
      [`OPEN-P-${docId}`, a.supplierId, a.unitId, date, money(amt.abs()), cash.id, actor.id]);
    await postJournal(db, { date, sourceType: "opening_supplier", sourceId: docId, memo: "সরবরাহকারীকে প্রারম্ভিক অগ্রিম", userId: actor.id,
      lines: [{ key: "supplier_advance", unitId: a.unitId, debit: money(amt.abs()), supplierId: a.supplierId }, { key: "opening_equity", unitId: a.unitId, credit: money(amt.abs()) }] });
  }
  return docId;
}

export async function postOpeningCash(db: Db, actor: Actor, a: { accountId: number; unitId: number; amount: string; date?: string; ref?: string | null }) {
  requireUnit(actor, "import.approve", a.unitId);
  const acc = await maybeOne(db, "select * from accounts where id=$1 and is_cash_like", [a.accountId]);
  if (!acc) throw new ValidationError("নগদ/ব্যাংক হিসাব নয়");
  if (!D(a.amount).gt(0)) throw new ValidationError("পরিমাণ শূন্যের বেশি হতে হবে");
  const docId = await newOpeningDoc(db, "cash", a.ref ?? null, actor.id);
  await postJournal(db, { date: a.date ?? (await one(db, "select current_date::text d")).d, sourceType: "opening_cash", sourceId: docId, memo: `প্রারম্ভিক ${acc.name_bn}`, userId: actor.id,
    lines: [{ accountId: acc.id, unitId: a.unitId, debit: money(a.amount) }, { key: "opening_equity", unitId: a.unitId, credit: money(a.amount) }] });
  return docId;
}
