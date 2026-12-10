import { Db, maybeOne, one, q } from "@/lib/db";
import { D, cost, money, qty, rate as fmtRate, sum } from "@/lib/num";
import { Actor, requirePerm, requireUnit, unitScope } from "@/lib/permissions";
import { AppError, NotFoundError, ValidationError } from "@/lib/errors";
import { nextDocNo } from "@/lib/numbering";
import { normalizePhone } from "@/lib/phone";
import { audit } from "@/lib/audit";
import { toBase } from "./catalog";
import { stockIn, stockOut } from "./inventory";
import { postJournal } from "./ledger";

// ───────────── Suppliers & rates ─────────────

export async function createSupplier(db: Db, actor: Actor | null, s: { name: string; phone?: string | null; address?: string | null; notes?: string | null }) {
  if (actor) requirePerm(actor, "supplier.edit");
  if (!s.name?.trim()) throw new ValidationError("নাম দরকার");
  const phone = s.phone ? normalizePhone(s.phone) : null;
  if (s.phone && !phone) throw new ValidationError("মোবাইল নম্বর সঠিক নয়");
  const code = await nextDocNo(db, "S");
  const r = await one(db, "insert into suppliers(code, name, phone, address, notes) values ($1,$2,$3,$4,$5) returning *", [code, s.name.trim(), phone, s.address ?? null, s.notes ?? null]);
  if (actor) await audit(db, { userId: actor.id, action: "create", entity: "supplier", entityId: r.id, data: s });
  return r;
}

export async function addSupplierRate(db: Db, actor: Actor, r: { supplierId: number; productId: number; uom: string; rate: string; effectiveDate?: string | null; source?: string; notes?: string | null }) {
  requirePerm(actor, "purchase.view");
  await toBase(db, r.productId, r.uom, "1", "purchase");
  return one(db,
    "insert into supplier_rates(supplier_id, product_id, uom, rate, effective_date, source, notes, created_by) values ($1,$2,$3,$4,coalesce($5::date,current_date),$6,$7,$8) returning *",
    [r.supplierId, r.productId, r.uom, fmtRate(r.rate), r.effectiveDate || null, r.source ?? "quotation", r.notes ?? null, actor.id]);
}

export async function supplierBalances(db: Db, actor: Actor, supplierId: number) {
  const r = await one(db,
    `select coalesce(sum(case when a.system_key='ap' then jl.credit - jl.debit end),0) as payable,
            coalesce(sum(case when a.system_key='supplier_advance' then jl.debit - jl.credit end),0) as advance
       from journal_lines jl join accounts a on a.id=jl.account_id
      where jl.supplier_id=$1 and ($2::smallint[] is null or jl.unit_id = any($2))`, [supplierId, unitScope(actor)]);
  return { payable: r.payable as string, advance: r.advance as string };
}

export async function getSupplierProfile(db: Db, actor: Actor, id: number) {
  requirePerm(actor, "purchase.view");
  const s = await maybeOne(db, "select * from suppliers where id=$1", [id]);
  if (!s) throw new NotFoundError();
  const scope = unitScope(actor);
  return {
    supplier: s,
    balances: await supplierBalances(db, actor, id),
    rates: await q(db, `select r.*, p.name_bn as product_name from supplier_rates r join products p on p.id=r.product_id where supplier_id=$1 order by effective_date desc, r.id desc limit 100`, [id]),
    orders: await q(db, `select po.*, u.code as unit_code, (select sum(amount) from purchase_order_lines where po_id=po.id) as total from purchase_orders po join units u on u.id=po.unit_id where supplier_id=$1 and ($2::smallint[] is null or po.unit_id=any($2)) order by po.id desc`, [id, scope]),
    bills: await q(db, `select b.*, b.total - b.settled as outstanding, u.code as unit_code from supplier_bills b join units u on u.id=b.unit_id where supplier_id=$1 and ($2::smallint[] is null or b.unit_id=any($2)) order by b.bill_date desc, b.id desc`, [id, scope]),
    payments: await q(db, `select p.*, p.amount - p.applied as unapplied, u.code as unit_code from supplier_payments p join units u on u.id=p.unit_id where supplier_id=$1 and ($2::smallint[] is null or p.unit_id=any($2)) order by p.payment_date desc, p.id desc`, [id, scope]),
    adjustments: await q(db, `select a.*, pr.description as rule from supplier_adjustments a join posting_rules pr on pr.txn_type=a.txn_type where supplier_id=$1 and ($2::smallint[] is null or a.unit_id=any($2)) order by a.id desc`, [id, scope]),
    ledger: await q(db,
      `select je.entry_date, je.entry_no, je.source_type, je.memo, a.system_key, jl.debit, jl.credit from journal_lines jl join journal_entries je on je.id=jl.entry_id join accounts a on a.id=jl.account_id
        where jl.supplier_id=$1 and a.system_key in ('ap','supplier_advance') and ($2::smallint[] is null or jl.unit_id=any($2)) order by je.entry_date, je.id`, [id, scope]),
  };
}

export async function listSuppliers(db: Db, actor: Actor) {
  requirePerm(actor, "purchase.view");
  const scope = unitScope(actor);
  return q(db,
    `select s.*,
       coalesce((select sum(jl.credit - jl.debit) from journal_lines jl join accounts a on a.id=jl.account_id where a.system_key='ap' and jl.supplier_id=s.id and ($1::smallint[] is null or jl.unit_id=any($1))),0) as payable,
       coalesce((select sum(jl.debit - jl.credit) from journal_lines jl join accounts a on a.id=jl.account_id where a.system_key='supplier_advance' and jl.supplier_id=s.id and ($1::smallint[] is null or jl.unit_id=any($1))),0) as advance
     from suppliers s order by s.name`, [scope]);
}

// ───────────── Purchase orders & receipts ─────────────

export async function createPurchaseOrder(db: Db, actor: Actor, p: { supplierId: number; unitId: number; warehouseId?: number; expectedDate?: string | null; notes?: string | null; lines: { productId: number; uom: string; qty: string; rate: string }[] }) {
  requireUnit(actor, "purchase.order", p.unitId);
  const wh = p.warehouseId
    ? await maybeOne(db, "select * from warehouses where id=$1 and unit_id=$2", [p.warehouseId, p.unitId])
    : await maybeOne(db, "select * from warehouses where unit_id=$1 order by id limit 1", [p.unitId]);
  if (!wh) throw new ValidationError("গুদাম পাওয়া যায়নি");
  if (!p.lines.length) throw new ValidationError("অন্তত একটি আইটেম দিন");
  const no = await nextDocNo(db, "PO");
  const po = await one(db, "insert into purchase_orders(po_no, supplier_id, unit_id, warehouse_id, expected_date, notes, created_by) values ($1,$2,$3,$4,$5,$6,$7) returning *",
    [no, p.supplierId, p.unitId, wh.id, p.expectedDate || null, p.notes ?? null, actor.id]);
  for (const l of p.lines) {
    if (D(l.rate).lt(0)) throw new ValidationError("দর ঋণাত্মক হতে পারে না");
    const { factor, qtyBase } = await toBase(db, l.productId, l.uom, l.qty, "purchase");
    await db.query("insert into purchase_order_lines(po_id, product_id, uom, qty, factor, qty_base, rate, amount) values ($1,$2,$3,$4,$5,$6,$7,$8)",
      [po.id, l.productId, l.uom, qty(l.qty), factor, qtyBase, fmtRate(l.rate), money(D(l.qty).mul(l.rate))]);
    await db.query("insert into supplier_rates(supplier_id, product_id, uom, rate, source, created_by) values ($1,$2,$3,$4,'purchase_order',$5)", [p.supplierId, l.productId, l.uom, fmtRate(l.rate), actor.id]);
  }
  await audit(db, { userId: actor.id, action: "create", entity: "purchase_order", entityId: po.id, unitId: p.unitId, data: p });
  return po;
}

/** Goods receipt (partial allowed). Stock in at PO rate; Dr Inventory / Cr GRNI. */
export async function receiveGoods(db: Db, actor: Actor, poId: number, input: { lines: { poLineId: number; qty: string }[]; receiptDate?: string | null; vehicleNote?: string | null }) {
  const po = await maybeOne(db, "select * from purchase_orders where id=$1 for update", [poId]);
  if (!po) throw new NotFoundError("ক্রয় আদেশ পাওয়া যায়নি");
  requireUnit(actor, "purchase.receive", po.unit_id);
  if (["received", "closed", "cancelled"].includes(po.status)) throw new AppError("এই ক্রয় আদেশে আর মাল গ্রহণ করা যায় না");
  const lines = input.lines.filter((l) => l.qty && D(l.qty).gt(0));
  if (!lines.length) throw new ValidationError("গৃহীত পরিমাণ দিন");
  const no = await nextDocNo(db, "GRN");
  const grn = await one(db, "insert into goods_receipts(grn_no, po_id, supplier_id, unit_id, warehouse_id, receipt_date, vehicle_note, created_by) values ($1,$2,$3,$4,$5,coalesce($6::date,current_date),$7,$8) returning *",
    [no, poId, po.supplier_id, po.unit_id, po.warehouse_id, input.receiptDate || null, input.vehicleNote ?? null, actor.id]);
  let total = D(0);
  for (const l of lines) {
    const pl = await maybeOne(db, "select * from purchase_order_lines where id=$1 and po_id=$2 for update", [l.poLineId, poId]);
    if (!pl) throw new ValidationError("ক্রয় আদেশের লাইন পাওয়া যায়নি");
    const qb = D(l.qty).mul(pl.factor);
    if (qb.gt(D(pl.qty_base).minus(pl.received_base))) throw new ValidationError("অর্ডারকৃত পরিমাণের চেয়ে বেশি গ্রহণ করা যাবে না");
    const unitCost = cost(D(pl.rate).div(pl.factor));
    const gl = await one(db, "insert into goods_receipt_lines(grn_id, po_line_id, product_id, qty_base, unit_cost, value) values ($1,$2,$3,$4,$5,$6) returning id",
      [grn.id, pl.id, pl.product_id, qty(qb), unitCost, money(qb.mul(unitCost))]);
    const r = await stockIn(db, { warehouseId: po.warehouse_id, productId: pl.product_id, qtyBase: qty(qb), unitCost, type: "purchase_receipt", docType: "grn", docId: grn.id, docLineId: gl.id, date: grn.receipt_date, userId: actor.id });
    await db.query("update goods_receipt_lines set value=$2 where id=$1", [gl.id, r.value]);
    total = total.plus(r.value);
    await db.query("update purchase_order_lines set received_base = received_base + $2 where id=$1", [pl.id, qty(qb)]);
  }
  const st = await one(db, "select bool_and(received_base >= qty_base) as all_in, bool_or(received_base > 0) as some_in from purchase_order_lines where po_id=$1", [poId]);
  await db.query("update purchase_orders set status=$2 where id=$1", [poId, st.all_in ? "received" : "partially_received"]);
  await postJournal(db, {
    date: grn.receipt_date, sourceType: "grn", sourceId: grn.id, memo: `মাল গ্রহণ ${no}`, userId: actor.id,
    lines: [
      { key: "inventory", unitId: po.unit_id, debit: money(total) },
      { key: "grni", unitId: po.unit_id, credit: money(total), supplierId: po.supplier_id },
    ],
  });
  await audit(db, { userId: actor.id, action: "receive", entity: "purchase_order", entityId: poId, unitId: po.unit_id, data: input });
  return grn;
}

/**
 * Supplier bill against received goods (+ optional non-stock charges).
 * Dr GRNI (received value of billed qty) ± purchase variance, Dr expense for charges, Cr AP.
 */
export async function createSupplierBill(db: Db, actor: Actor, b: {
  supplierId: number; unitId: number; supplierRef?: string | null; billDate?: string | null; dueDate?: string | null;
  grnLines?: { grnLineId: number; qtyBase: string; rate: string }[]; // rate per base unit as billed
  charges?: { description: string; amount: string }[];
}) {
  requireUnit(actor, "purchase.bill", b.unitId);
  const no = await nextDocNo(db, "PB");
  const bill = await one(db, "insert into supplier_bills(bill_no, supplier_ref, supplier_id, unit_id, bill_date, due_date, total, created_by) values ($1,$2,$3,$4,coalesce($5::date,current_date),$6,0,$7) returning *",
    [no, b.supplierRef ?? null, b.supplierId, b.unitId, b.billDate || null, b.dueDate || null, actor.id]);
  let total = D(0), grniTotal = D(0), chargeTotal = D(0);
  for (const l of b.grnLines ?? []) {
    if (!D(l.qtyBase).gt(0)) continue;
    const gl = await maybeOne(db, "select gl.*, g.supplier_id, g.unit_id from goods_receipt_lines gl join goods_receipts g on g.id=gl.grn_id where gl.id=$1 for update of gl", [l.grnLineId]);
    if (!gl || gl.supplier_id !== b.supplierId || gl.unit_id !== b.unitId) throw new ValidationError("GRN লাইন এই সরবরাহকারী/ইউনিটের নয়");
    if (D(l.qtyBase).gt(D(gl.qty_base).minus(gl.billed_base))) throw new ValidationError("গৃহীত পরিমাণের চেয়ে বেশি বিল করা যাবে না");
    const amount = D(money(D(l.qtyBase).mul(l.rate)));
    const grniValue = D(money(D(l.qtyBase).mul(gl.unit_cost)));
    await db.query("insert into supplier_bill_lines(bill_id, grn_line_id, product_id, qty_base, rate, amount, grni_value) values ($1,$2,$3,$4,$5,$6,$7)",
      [bill.id, gl.id, gl.product_id, qty(l.qtyBase), fmtRate(l.rate), money(amount), money(grniValue)]);
    await db.query("update goods_receipt_lines set billed_base = billed_base + $2 where id=$1", [gl.id, qty(l.qtyBase)]);
    total = total.plus(amount); grniTotal = grniTotal.plus(grniValue);
  }
  for (const c of b.charges ?? []) {
    if (!D(c.amount).gt(0)) continue;
    await db.query("insert into supplier_bill_lines(bill_id, description, amount) values ($1,$2,$3)", [bill.id, c.description, money(c.amount)]);
    total = total.plus(money(c.amount)); chargeTotal = chargeTotal.plus(money(c.amount));
  }
  if (!total.gt(0)) throw new ValidationError("বিলে অন্তত একটি লাইন দিন");
  await db.query("update supplier_bills set total=$2 where id=$1", [bill.id, money(total)]);
  const variance = total.minus(grniTotal).minus(chargeTotal);
  await postJournal(db, {
    date: bill.bill_date, sourceType: "supplier_bill", sourceId: bill.id, memo: `সরবরাহকারীর বিল ${no}${b.supplierRef ? " / " + b.supplierRef : ""}`, userId: actor.id,
    lines: [
      { key: "grni", unitId: b.unitId, debit: money(grniTotal), supplierId: b.supplierId },
      { key: "purchase_variance", unitId: b.unitId, debit: money(variance) },
      { key: "general_expense", unitId: b.unitId, debit: money(chargeTotal) },
      { key: "ap", unitId: b.unitId, credit: money(total), supplierId: b.supplierId },
    ],
  });
  await audit(db, { userId: actor.id, action: "create", entity: "supplier_bill", entityId: bill.id, unitId: b.unitId, data: b });
  return { ...bill, total: money(total) };
}

/** Payment to supplier → Supplier advance; optionally applied to bills right away. Idempotent by key. */
export async function createSupplierPayment(db: Db, actor: Actor, p: { supplierId: number; unitId: number; amount: string; accountId: number; method?: string; reference?: string | null; paymentDate?: string | null; idempotencyKey?: string | null; applyTo?: { billId: number; amount: string }[] }) {
  requireUnit(actor, "supplier.pay", p.unitId);
  if (p.idempotencyKey) {
    const ex = await maybeOne(db, "select * from supplier_payments where idempotency_key=$1", [p.idempotencyKey]);
    if (ex) return { payment: ex, duplicate: true };
  }
  if (!D(p.amount).gt(0)) throw new ValidationError("টাকার পরিমাণ দিন");
  const acc = await maybeOne(db, "select * from accounts where id=$1 and is_cash_like", [p.accountId]);
  if (!acc) throw new ValidationError("নগদ/ব্যাংক হিসাব নির্বাচন করুন");
  const no = await nextDocNo(db, "PV");
  const ins = await q(db,
    `insert into supplier_payments(payment_no, supplier_id, unit_id, payment_date, amount, account_id, method, reference, idempotency_key, created_by)
     values ($1,$2,$3,coalesce($4::date,current_date),$5,$6,$7,$8,$9,$10) on conflict (idempotency_key) do nothing returning *`,
    [no, p.supplierId, p.unitId, p.paymentDate || null, money(p.amount), acc.id, p.method ?? "cash", p.reference ?? null, p.idempotencyKey ?? null, actor.id]);
  if (!ins.length) return { payment: await one(db, "select * from supplier_payments where idempotency_key=$1", [p.idempotencyKey]), duplicate: true };
  const pay = ins[0];
  await postJournal(db, {
    date: pay.payment_date, sourceType: "supplier_payment", sourceId: pay.id, memo: `সরবরাহকারীকে পরিশোধ ${no}`, userId: actor.id,
    lines: [
      { key: "supplier_advance", unitId: p.unitId, debit: pay.amount, supplierId: p.supplierId },
      { accountId: acc.id, unitId: p.unitId, credit: pay.amount, supplierId: p.supplierId },
    ],
  });
  for (const a of p.applyTo ?? []) if (D(a.amount).gt(0)) await allocateToBill(db, actor, { sourceType: "payment", sourceId: pay.id, billId: a.billId, amount: a.amount });
  await audit(db, { userId: actor.id, action: "create", entity: "supplier_payment", entityId: pay.id, unitId: p.unitId, data: p });
  return { payment: pay, duplicate: false };
}

export async function allocateToBill(db: Db, actor: Actor, a: { sourceType: "payment" | "debit_note"; sourceId: number; billId: number; amount: string }) {
  requirePerm(actor, "supplier.pay");
  const amt = D(money(a.amount));
  const src = a.sourceType === "payment"
    ? await maybeOne(db, "select id, supplier_id, unit_id, amount as total, applied, payment_no as no from supplier_payments where id=$1 for update", [a.sourceId])
    : await maybeOne(db, "select id, supplier_id, unit_id, total, applied, return_no as no from purchase_returns where id=$1 for update", [a.sourceId]);
  if (!src) throw new NotFoundError();
  const bill = await maybeOne(db, "select * from supplier_bills where id=$1 for update", [a.billId]);
  if (!bill) throw new NotFoundError("বিল পাওয়া যায়নি");
  requireUnit(actor, "supplier.pay", src.unit_id);
  requireUnit(actor, "supplier.pay", bill.unit_id);
  if (src.supplier_id !== bill.supplier_id) throw new ValidationError("ভিন্ন সরবরাহকারী");
  if (src.unit_id !== bill.unit_id) throw new ValidationError("একই ইউনিটের পরিশোধ ও বিল সমন্বয় করুন");
  if (amt.gt(D(src.total).minus(src.applied))) throw new ValidationError("অসমন্বিত পরিশোধের চেয়ে বেশি");
  if (amt.gt(D(bill.total).minus(bill.settled))) throw new ValidationError("বিলের বকেয়ার চেয়ে বেশি");
  const al = await one(db, "insert into supplier_allocations(source_type, source_id, bill_id, supplier_id, amount, created_by) values ($1,$2,$3,$4,$5,$6) returning *",
    [a.sourceType, a.sourceId, a.billId, bill.supplier_id, money(amt), actor.id]);
  await db.query(`update ${a.sourceType === "payment" ? "supplier_payments" : "purchase_returns"} set applied = applied + $2 where id=$1`, [a.sourceId, money(amt)]);
  await db.query("update supplier_bills set settled = settled + $2 where id=$1", [a.billId, money(amt)]);
  await postJournal(db, {
    date: al.alloc_date, sourceType: "supplier_allocation", sourceId: al.id, memo: `${src.no} → ${bill.bill_no}`, userId: actor.id,
    lines: [
      { key: "ap", unitId: bill.unit_id, debit: money(amt), supplierId: bill.supplier_id },
      { key: "supplier_advance", unitId: bill.unit_id, credit: money(amt), supplierId: bill.supplier_id },
    ],
  });
  return al;
}

/** Return goods to supplier: stock out at average cost; debit note at the agreed rate (difference → variance). */
export async function createPurchaseReturn(db: Db, actor: Actor, r: { supplierId: number; unitId: number; warehouseId?: number; grnId?: number | null; reason: string; lines: { productId: number; qtyBase: string; rate: string }[] }) {
  requireUnit(actor, "purchase.receive", r.unitId);
  const wh = r.warehouseId ? await maybeOne(db, "select * from warehouses where id=$1 and unit_id=$2", [r.warehouseId, r.unitId]) : await maybeOne(db, "select * from warehouses where unit_id=$1 order by id limit 1", [r.unitId]);
  if (!wh) throw new ValidationError("গুদাম পাওয়া যায়নি");
  const no = await nextDocNo(db, "PR");
  const pr = await one(db, "insert into purchase_returns(return_no, supplier_id, unit_id, warehouse_id, grn_id, reason, created_by) values ($1,$2,$3,$4,$5,$6,$7) returning *",
    [no, r.supplierId, r.unitId, wh.id, r.grnId ?? null, r.reason, actor.id]);
  let total = D(0), costTotal = D(0);
  for (const l of r.lines) {
    if (!D(l.qtyBase).gt(0)) continue;
    const amount = money(D(l.qtyBase).mul(l.rate));
    const rl = await one(db, "insert into purchase_return_lines(return_id, product_id, qty_base, rate, amount) values ($1,$2,$3,$4,$5) returning id", [pr.id, l.productId, qty(l.qtyBase), fmtRate(l.rate), amount]);
    const out = await stockOut(db, { warehouseId: wh.id, productId: l.productId, qtyBase: qty(l.qtyBase), type: "purchase_return", docType: "purchase_return", docId: pr.id, docLineId: rl.id, date: pr.return_date, userId: actor.id });
    total = total.plus(amount); costTotal = costTotal.plus(out.value);
  }
  if (!total.gt(0) && !costTotal.gt(0)) throw new ValidationError("ফেরতের পরিমাণ দিন");
  await db.query("update purchase_returns set total=$2 where id=$1", [pr.id, money(total)]);
  await postJournal(db, {
    date: pr.return_date, sourceType: "purchase_return", sourceId: pr.id, memo: `ক্রয় ফেরত ${no}`, userId: actor.id,
    lines: [
      { key: "supplier_advance", unitId: r.unitId, debit: money(total), supplierId: r.supplierId },
      { key: "purchase_variance", unitId: r.unitId, debit: money(costTotal.minus(total)) },
      { key: "inventory", unitId: r.unitId, credit: money(costTotal) },
    ],
  });
  await audit(db, { userId: actor.id, action: "create", entity: "purchase_return", entityId: pr.id, unitId: r.unitId, data: r });
  return { ...pr, total: money(total) };
}

/** Freight / dealer commission / rebate etc. Posting accounts come from the posting_rules table. */
export async function createSupplierAdjustment(db: Db, actor: Actor, a: { supplierId: number; unitId: number; txnType: string; amount: string; description?: string | null; referenceDoc?: string | null; date?: string | null }) {
  requireUnit(actor, "purchase.bill", a.unitId);
  const rule = await maybeOne(db, "select * from posting_rules where txn_type=$1", [a.txnType]);
  if (!rule) throw new ValidationError("লেনদেনের ধরন সঠিক নয়");
  if (!D(a.amount).gt(0)) throw new ValidationError("টাকার পরিমাণ দিন");
  const no = await nextDocNo(db, "SA");
  const adj = await one(db, "insert into supplier_adjustments(adj_no, supplier_id, unit_id, txn_type, adj_date, amount, description, reference_doc, created_by) values ($1,$2,$3,$4,coalesce($5::date,current_date),$6,$7,$8,$9) returning *",
    [no, a.supplierId, a.unitId, a.txnType, a.date || null, money(a.amount), a.description ?? null, a.referenceDoc ?? null, actor.id]);
  const party = (key: string) => (["ap", "supplier_advance"].includes(key) ? a.supplierId : null);
  await postJournal(db, {
    date: adj.adj_date, sourceType: "supplier_adjustment", sourceId: adj.id, memo: `${rule.description}${rule.provisional ? " (provisional rule)" : ""}`, userId: actor.id,
    lines: [
      { key: rule.debit_key, unitId: a.unitId, debit: adj.amount, supplierId: party(rule.debit_key) },
      { key: rule.credit_key, unitId: a.unitId, credit: adj.amount, supplierId: party(rule.credit_key) },
    ],
  });
  // commission/rebate reduce what we owe: settle against oldest open bills? No — kept as AP debit; shown in supplier ledger.
  await audit(db, { userId: actor.id, action: "create", entity: "supplier_adjustment", entityId: adj.id, unitId: a.unitId, data: a });
  return adj;
}

export async function listPurchaseOrders(db: Db, actor: Actor) {
  requirePerm(actor, "purchase.view");
  return q(db,
    `select po.*, s.name as supplier_name, u.code as unit_code, (select sum(amount) from purchase_order_lines where po_id=po.id) as total
       from purchase_orders po join suppliers s on s.id=po.supplier_id join units u on u.id=po.unit_id
      where ($1::smallint[] is null or po.unit_id = any($1)) order by po.id desc limit 300`, [unitScope(actor)]);
}

export async function getPurchaseOrder(db: Db, actor: Actor, id: number) {
  const po = await maybeOne(db, "select po.*, s.name as supplier_name, u.code as unit_code, w.name as warehouse_name from purchase_orders po join suppliers s on s.id=po.supplier_id join units u on u.id=po.unit_id join warehouses w on w.id=po.warehouse_id where po.id=$1", [id]);
  if (!po) throw new NotFoundError();
  requireUnit(actor, "purchase.view", po.unit_id);
  po.lines = await q(db, "select l.*, p.name_bn as product_name, u.name_bn as uom_name, (l.qty_base - l.received_base)/l.factor as pending_qty from purchase_order_lines l join products p on p.id=l.product_id join uoms u on u.code=l.uom where po_id=$1 order by l.id", [id]);
  po.grns = await q(db, "select * from goods_receipts where po_id=$1 order by id", [id]);
  po.grn_lines = await q(db, "select gl.*, g.grn_no, p.name_bn as product_name, gl.qty_base - gl.billed_base as unbilled from goods_receipt_lines gl join goods_receipts g on g.id=gl.grn_id join products p on p.id=gl.product_id where g.po_id=$1 order by gl.id", [id]);
  return po;
}

export { sum };
