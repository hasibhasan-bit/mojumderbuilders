import { Db, maybeOne, one, q } from "@/lib/db";
import { D, money, qty } from "@/lib/num";
import { Actor, canUnit, requirePerm, requireUnit, unitScope } from "@/lib/permissions";
import { AppError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { nextDocNo } from "@/lib/numbering";
import { audit } from "@/lib/audit";
import { stockIn, stockOut } from "./inventory";
import { postJournal } from "./ledger";

// ───────────── Stock views ─────────────

/** On hand, allocated, available, in-transit (incoming) per warehouse × product, within the actor's units. */
export async function stockBalances(db: Db, actor: Actor, f: { unitId?: number; productId?: number } = {}) {
  requirePerm(actor, "stock.view");
  return q(db,
    `with intransit as (
        select t.to_warehouse_id as warehouse_id, l.product_id, sum(l.sent_base - l.received_base) as qty
          from stock_transfer_lines l join stock_transfers t on t.id=l.transfer_id
         where t.status in ('in_transit','partially_received') group by 1,2)
     select w.id as warehouse_id, w.name as warehouse_name, u.id as unit_id, u.code as unit_code, p.id as product_id, p.sku, p.name_bn, p.base_uom,
            coalesce(b.on_hand,0) as on_hand, coalesce(b.allocated,0) as allocated, coalesce(b.on_hand - b.allocated,0) as available,
            coalesce(it.qty,0) as in_transit, coalesce(b.avg_cost,0) as avg_cost, coalesce(b.stock_value,0) as stock_value
       from stock_balances b
       full join intransit it on it.warehouse_id=b.warehouse_id and it.product_id=b.product_id
       join warehouses w on w.id=coalesce(b.warehouse_id, it.warehouse_id) join units u on u.id=w.unit_id
       join products p on p.id=coalesce(b.product_id, it.product_id)
      where ($1::smallint[] is null or u.id = any($1)) and ($2::smallint is null or u.id=$2) and ($3::int is null or p.id=$3)
      order by u.id, p.name_bn`, [unitScope(actor), f.unitId ?? null, f.productId ?? null]);
}

/** Movement history with a link back to the source document. */
export async function stockMovements(db: Db, actor: Actor, f: { warehouseId?: number; productId?: number; limit?: number } = {}) {
  requirePerm(actor, "stock.view");
  return q(db,
    `select m.*, w.name as warehouse_name, u.code as unit_code, p.name_bn as product_name,
            case m.doc_type
              when 'challan' then (select challan_no from challans where id=m.doc_id)
              when 'grn' then (select grn_no from goods_receipts where id=m.doc_id)
              when 'sales_return' then (select return_no from sales_returns where id=m.doc_id)
              when 'purchase_return' then (select return_no from purchase_returns where id=m.doc_id)
              when 'transfer' then (select transfer_no from stock_transfers where id=m.doc_id)
              when 'transfer_receipt' then (select t.transfer_no from stock_transfer_receipts r join stock_transfers t on t.id=r.transfer_id where r.id=m.doc_id)
              when 'adjustment' then (select adj_no from stock_adjustments where id=m.doc_id)
              else 'OPENING' end as doc_no,
            case m.doc_type
              when 'challan' then '/erp/challans/' || m.doc_id
              when 'grn' then '/erp/purchases/' || (select po_id from goods_receipts where id=m.doc_id)
              when 'sales_return' then '/erp/orders/' || (select order_id from sales_returns where id=m.doc_id)
              when 'transfer' then '/erp/transfers/' || m.doc_id
              when 'transfer_receipt' then '/erp/transfers/' || (select transfer_id from stock_transfer_receipts where id=m.doc_id)
              when 'adjustment' then '/erp/stock/adjustments/' || m.doc_id
              else null end as doc_link
       from stock_movements m join warehouses w on w.id=m.warehouse_id join units u on u.id=w.unit_id join products p on p.id=m.product_id
      where ($1::smallint[] is null or u.id = any($1)) and ($2::int is null or m.warehouse_id=$2) and ($3::int is null or m.product_id=$3)
      order by m.id desc limit $4`, [unitScope(actor), f.warehouseId ?? null, f.productId ?? null, f.limit ?? 300]);
}

// ───────────── Inter-unit transfers ─────────────

export async function createTransfer(db: Db, actor: Actor, t: { fromWarehouseId: number; toWarehouseId: number; tripId?: number | null; notes?: string | null; lines: { productId: number; qtyBase: string }[] }) {
  const from = await maybeOne(db, "select * from warehouses where id=$1", [t.fromWarehouseId]);
  const to = await maybeOne(db, "select * from warehouses where id=$1", [t.toWarehouseId]);
  if (!from || !to) throw new NotFoundError("গুদাম পাওয়া যায়নি");
  if (from.id === to.id) throw new ValidationError("উৎস ও গন্তব্য একই হতে পারে না");
  requireUnit(actor, "stock.transfer.send", from.unit_id);
  const lines = t.lines.filter((l) => D(l.qtyBase || 0).gt(0));
  if (!lines.length) throw new ValidationError("পরিমাণ দিন");
  const no = await nextDocNo(db, "TF");
  const tr = await one(db, "insert into stock_transfers(transfer_no, from_warehouse_id, to_warehouse_id, from_unit_id, to_unit_id, trip_id, notes, created_by) values ($1,$2,$3,$4,$5,$6,$7,$8) returning *",
    [no, from.id, to.id, from.unit_id, to.unit_id, t.tripId ?? null, t.notes ?? null, actor.id]);
  for (const l of lines) await db.query("insert into stock_transfer_lines(transfer_id, product_id, qty_base) values ($1,$2,$3)", [tr.id, l.productId, qty(l.qtyBase)]);
  await audit(db, { userId: actor.id, action: "create", entity: "transfer", entityId: tr.id, unitId: from.unit_id, data: t });
  return tr;
}

/** Step 1 — dispatch from source. Idempotent. Dr Goods in transit / Cr Inventory (source unit). */
export async function dispatchTransfer(db: Db, actor: Actor, id: number) {
  const tr = await maybeOne(db, "select * from stock_transfers where id=$1 for update", [id]);
  if (!tr) throw new NotFoundError();
  requireUnit(actor, "stock.transfer.send", tr.from_unit_id);
  if (tr.status !== "draft") return { alreadyDispatched: true };
  const lines = await q(db, "select * from stock_transfer_lines where transfer_id=$1 order by id", [id]);
  let total = D(0);
  for (const l of lines) {
    const out = await stockOut(db, { warehouseId: tr.from_warehouse_id, productId: l.product_id, qtyBase: l.qty_base, type: "transfer_out", docType: "transfer", docId: id, docLineId: l.id, userId: actor.id });
    await db.query("update stock_transfer_lines set sent_base=qty_base, unit_cost=$2 where id=$1", [l.id, out.unitCost]);
    total = total.plus(out.value);
  }
  await db.query("update stock_transfers set status='in_transit', dispatched_at=now(), dispatched_by=$2 where id=$1", [id, actor.id]);
  if (total.gt(0)) {
    await postJournal(db, {
      date: (await one(db, "select current_date::text d")).d, sourceType: "transfer_dispatch", sourceId: id, memo: `স্থানান্তর প্রেরণ ${tr.transfer_no}`, userId: actor.id,
      lines: [
        { key: "goods_in_transit", unitId: tr.from_unit_id, debit: money(total) },
        { key: "inventory", unitId: tr.from_unit_id, credit: money(total) },
      ],
    });
  }
  await audit(db, { userId: actor.id, action: "dispatch", entity: "transfer", entityId: id, unitId: tr.from_unit_id });
  return { alreadyDispatched: false };
}

/** Step 2 — receive at destination (partial allowed). Idempotent by key. */
export async function receiveTransfer(db: Db, actor: Actor, id: number, input: { lines: { lineId: number; qtyBase: string }[]; idempotencyKey?: string | null }) {
  const tr = await maybeOne(db, "select * from stock_transfers where id=$1 for update", [id]);
  if (!tr) throw new NotFoundError();
  requireUnit(actor, "stock.transfer.receive", tr.to_unit_id);
  if (input.idempotencyKey && (await maybeOne(db, "select id from stock_transfer_receipts where idempotency_key=$1", [input.idempotencyKey]))) return { duplicate: true };
  if (!["in_transit", "partially_received"].includes(tr.status)) throw new AppError("এই স্থানান্তর গ্রহণযোগ্য অবস্থায় নেই");
  const lines = input.lines.filter((l) => D(l.qtyBase || 0).gt(0));
  if (!lines.length) throw new ValidationError("গৃহীত পরিমাণ দিন");
  const rc = await one(db, "insert into stock_transfer_receipts(transfer_id, received_by, idempotency_key) values ($1,$2,$3) returning id", [id, actor.id, input.idempotencyKey ?? null]);
  let total = D(0);
  for (const l of lines) {
    const tl = await maybeOne(db, "select * from stock_transfer_lines where id=$1 and transfer_id=$2 for update", [l.lineId, id]);
    if (!tl) throw new ValidationError("লাইন পাওয়া যায়নি");
    if (D(l.qtyBase).gt(D(tl.sent_base).minus(tl.received_base))) throw new ValidationError("পথে থাকা পরিমাণের চেয়ে বেশি গ্রহণ করা যায় না");
    const rl = await one(db, "insert into stock_transfer_receipt_lines(receipt_id, transfer_line_id, qty_base) values ($1,$2,$3) returning id", [rc.id, tl.id, qty(l.qtyBase)]);
    const r = await stockIn(db, { warehouseId: tr.to_warehouse_id, productId: tl.product_id, qtyBase: qty(l.qtyBase), unitCost: tl.unit_cost, type: "transfer_in", docType: "transfer_receipt", docId: rc.id, docLineId: rl.id, userId: actor.id });
    total = total.plus(r.value);
    await db.query("update stock_transfer_lines set received_base = received_base + $2 where id=$1", [tl.id, qty(l.qtyBase)]);
  }
  const st = await one(db, "select bool_and(received_base >= sent_base) as done from stock_transfer_lines where transfer_id=$1", [id]);
  await db.query("update stock_transfers set status=$2 where id=$1", [id, st.done ? "received" : "partially_received"]);
  if (total.gt(0)) {
    const same = tr.from_unit_id === tr.to_unit_id;
    await postJournal(db, {
      date: (await one(db, "select current_date::text d")).d, sourceType: "transfer_receipt", sourceId: rc.id, memo: `স্থানান্তর গ্রহণ ${tr.transfer_no}`, userId: actor.id,
      lines: same
        ? [{ key: "inventory", unitId: tr.to_unit_id, debit: money(total) }, { key: "goods_in_transit", unitId: tr.from_unit_id, credit: money(total) }]
        : [
            { key: "inventory", unitId: tr.to_unit_id, debit: money(total) },
            { key: "inter_unit", unitId: tr.to_unit_id, credit: money(total) },
            { key: "inter_unit", unitId: tr.from_unit_id, debit: money(total) },
            { key: "goods_in_transit", unitId: tr.from_unit_id, credit: money(total) },
          ],
    });
  }
  await audit(db, { userId: actor.id, action: "receive", entity: "transfer", entityId: id, unitId: tr.to_unit_id, data: input });
  return { duplicate: false };
}

export async function listTransfers(db: Db, actor: Actor) {
  requirePerm(actor, "stock.view");
  const scope = unitScope(actor);
  return q(db,
    `select t.*, fw.name as from_name, tw.name as to_name,
            (select sum(sent_base - received_base) from stock_transfer_lines where transfer_id=t.id) as in_transit_qty
       from stock_transfers t join warehouses fw on fw.id=t.from_warehouse_id join warehouses tw on tw.id=t.to_warehouse_id
      where ($1::smallint[] is null or t.from_unit_id = any($1) or t.to_unit_id = any($1)) order by t.id desc limit 200`, [scope]);
}

export async function getTransfer(db: Db, actor: Actor, id: number) {
  const t = await maybeOne(db, "select t.*, fw.name as from_name, tw.name as to_name from stock_transfers t join warehouses fw on fw.id=t.from_warehouse_id join warehouses tw on tw.id=t.to_warehouse_id where t.id=$1", [id]);
  if (!t) throw new NotFoundError();
  requirePerm(actor, "stock.view");
  if (!canUnit(actor, t.from_unit_id) && !canUnit(actor, t.to_unit_id)) throw new ForbiddenError();
  t.lines = await q(db, "select l.*, p.name_bn, p.base_uom, l.sent_base - l.received_base as in_transit from stock_transfer_lines l join products p on p.id=l.product_id where transfer_id=$1 order by l.id", [id]);
  return t;
}

// ───────────── Damage & physical count ─────────────

export async function createAdjustment(db: Db, actor: Actor, a: { warehouseId: number; kind: "damage" | "count"; reason: string; lines: { productId: number; qtyBase?: string; countedBase?: string }[] }) {
  const wh = await maybeOne(db, "select * from warehouses where id=$1", [a.warehouseId]);
  if (!wh) throw new NotFoundError();
  requireUnit(actor, "stock.adjust", wh.unit_id);
  if (!a.reason?.trim()) throw new ValidationError("কারণ লিখুন");
  const no = await nextDocNo(db, "ADJ");
  const adj = await one(db, "insert into stock_adjustments(adj_no, warehouse_id, unit_id, kind, reason, created_by) values ($1,$2,$3,$4,$5,$6) returning *", [no, wh.id, wh.unit_id, a.kind, a.reason, actor.id]);
  for (const l of a.lines) {
    if (a.kind === "damage") {
      if (!D(l.qtyBase || 0).gt(0)) continue;
      await db.query("insert into stock_adjustment_lines(adjustment_id, product_id, qty_delta_base) values ($1,$2,$3)", [adj.id, l.productId, qty(D(l.qtyBase!).neg())]);
    } else {
      if (l.countedBase === undefined || l.countedBase === "") continue;
      if (D(l.countedBase).lt(0)) throw new ValidationError("গণনা ঋণাত্মক হতে পারে না");
      await db.query("insert into stock_adjustment_lines(adjustment_id, product_id, counted_base) values ($1,$2,$3)", [adj.id, l.productId, qty(l.countedBase)]);
    }
  }
  await audit(db, { userId: actor.id, action: "create", entity: "stock_adjustment", entityId: adj.id, unitId: wh.unit_id, data: a });
  return adj;
}

/** Approve & post. Approver must hold stock.adjust.approve and (unless owner) differ from the creator. */
export async function approveAdjustment(db: Db, actor: Actor, id: number) {
  const adj = await maybeOne(db, "select * from stock_adjustments where id=$1 for update", [id]);
  if (!adj) throw new NotFoundError();
  requireUnit(actor, "stock.adjust.approve", adj.unit_id);
  if (adj.status === "posted") return { alreadyPosted: true };
  if (adj.status !== "draft") throw new AppError("বাতিল সমন্বয়");
  if (adj.created_by === actor.id && actor.role !== "owner") throw new ForbiddenError("নিজের তৈরি সমন্বয় নিজে অনুমোদন করা যায় না");
  const lines = await q(db, "select * from stock_adjustment_lines where adjustment_id=$1 order by id", [id]);
  let loss = D(0), gain = D(0);
  for (const l of lines) {
    let delta = D(l.qty_delta_base);
    if (adj.kind === "count") {
      const b = await maybeOne(db, "select on_hand from stock_balances where warehouse_id=$1 and product_id=$2 for update", [adj.warehouse_id, l.product_id]);
      delta = D(l.counted_base).minus(b?.on_hand ?? 0);
      await db.query("update stock_adjustment_lines set qty_delta_base=$2 where id=$1", [l.id, qty(delta)]);
    }
    if (delta.eq(0)) continue;
    const doc = { docType: "adjustment", docId: id, docLineId: l.id, userId: actor.id };
    if (delta.lt(0)) {
      const out = await stockOut(db, { ...doc, warehouseId: adj.warehouse_id, productId: l.product_id, qtyBase: qty(delta.abs()), type: adj.kind === "damage" ? "damage" : "adjustment" });
      loss = loss.plus(out.value);
    } else {
      const b = await maybeOne(db, "select avg_cost from stock_balances where warehouse_id=$1 and product_id=$2", [adj.warehouse_id, l.product_id]);
      const r = await stockIn(db, { ...doc, warehouseId: adj.warehouse_id, productId: l.product_id, qtyBase: qty(delta), unitCost: b?.avg_cost ?? "0", type: "adjustment" });
      gain = gain.plus(r.value);
    }
  }
  await db.query("update stock_adjustments set status='posted', approved_by=$2, posted_at=now() where id=$1", [id, actor.id]);
  if (loss.gt(0) || gain.gt(0)) {
    await postJournal(db, {
      date: adj.adj_date, sourceType: "stock_adjustment", sourceId: id, memo: `${adj.kind === "damage" ? "নষ্ট" : "গণনা সমন্বয়"} ${adj.adj_no}: ${adj.reason}`, userId: actor.id,
      lines: [
        { key: "inventory_loss", unitId: adj.unit_id, debit: money(loss) },
        { key: "inventory", unitId: adj.unit_id, debit: money(gain) },
        { key: "inventory", unitId: adj.unit_id, credit: money(loss) },
        { key: "inventory_gain", unitId: adj.unit_id, credit: money(gain) },
      ],
    });
  }
  await audit(db, { userId: actor.id, action: "approve", entity: "stock_adjustment", entityId: id, unitId: adj.unit_id });
  return { alreadyPosted: false, loss: money(loss), gain: money(gain) };
}

export async function listAdjustments(db: Db, actor: Actor) {
  requirePerm(actor, "stock.view");
  return q(db, `select a.*, w.name as warehouse_name, u.full_name as created_by_name from stock_adjustments a join warehouses w on w.id=a.warehouse_id left join users u on u.id=a.created_by
                 where ($1::smallint[] is null or a.unit_id = any($1)) order by a.id desc limit 200`, [unitScope(actor)]);
}

export async function getAdjustment(db: Db, actor: Actor, id: number) {
  const a = await maybeOne(db, "select a.*, w.name as warehouse_name from stock_adjustments a join warehouses w on w.id=a.warehouse_id where a.id=$1", [id]);
  if (!a) throw new NotFoundError();
  requireUnit(actor, "stock.view", a.unit_id);
  a.lines = await q(db, "select l.*, p.name_bn, p.base_uom from stock_adjustment_lines l join products p on p.id=l.product_id where adjustment_id=$1", [id]);
  return a;
}
