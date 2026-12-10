import { Db, one, q } from "@/lib/db";
import { D, cost, money, qty } from "@/lib/num";
import { AppError, ConflictError } from "@/lib/errors";

type MoveType =
  | "opening" | "purchase_receipt" | "purchase_return" | "sales_dispatch" | "sales_return"
  | "transfer_out" | "transfer_in" | "damage" | "adjustment";

export interface MoveDoc {
  docType: string;
  docId: number;
  docLineId: number;
  date?: string;
  userId?: number | null;
}

async function lockBalance(db: Db, warehouseId: number, productId: number) {
  await db.query(
    "insert into stock_balances(warehouse_id, product_id) values ($1,$2) on conflict do nothing",
    [warehouseId, productId],
  );
  return one(db, "select * from stock_balances where warehouse_id=$1 and product_id=$2 for update", [warehouseId, productId]);
}

async function insertMovement(db: Db, m: MoveDoc & { warehouseId: number; productId: number; type: MoveType; qtyBase: string; unitCost: string; value: string; balanceAfter: string }) {
  const r = await q(
    db,
    `insert into stock_movements(move_date, warehouse_id, product_id, movement_type, qty_base, unit_cost, value, balance_after, doc_type, doc_id, doc_line_id, created_by)
     values (coalesce($1::date, current_date),$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
     on conflict (doc_type, doc_line_id, movement_type) do nothing returning id`,
    [m.date ?? null, m.warehouseId, m.productId, m.type, m.qtyBase, m.unitCost, m.value, m.balanceAfter, m.docType, m.docId, m.docLineId, m.userId ?? null],
  );
  if (!r.length) throw new ConflictError("এই ডকুমেন্টের স্টক মুভমেন্ট আগেই পোস্ট হয়েছে");
}

/** Inbound stock at a given unit cost; updates moving weighted average. Returns value added. */
export async function stockIn(
  db: Db,
  a: MoveDoc & { warehouseId: number; productId: number; qtyBase: string; unitCost: string; type: MoveType },
): Promise<{ value: string; unitCost: string }> {
  const q0 = D(a.qtyBase);
  if (q0.lte(0)) throw new AppError("পরিমাণ শূন্যের বেশি হতে হবে");
  const b = await lockBalance(db, a.warehouseId, a.productId);
  const value = D(money(q0.mul(a.unitCost)));
  const newOnHand = D(b.on_hand).plus(q0);
  const newValue = D(b.stock_value).plus(value);
  const newAvg = newOnHand.gt(0) ? newValue.div(newOnHand) : D(a.unitCost);
  await db.query(
    "update stock_balances set on_hand=$3, stock_value=$4, avg_cost=$5 where warehouse_id=$1 and product_id=$2",
    [a.warehouseId, a.productId, qty(newOnHand), money(newValue), cost(newAvg)],
  );
  await insertMovement(db, { ...a, qtyBase: qty(q0), unitCost: cost(a.unitCost), value: money(value), balanceAfter: qty(newOnHand) });
  return { value: money(value), unitCost: cost(a.unitCost) };
}

/**
 * Outbound stock at current average cost.
 * `consumeAllocated` = how much of this quantity was previously allocated to the document
 * (it is released from `allocated` at the same time). Unallocated quantity must come from free stock.
 */
export async function stockOut(
  db: Db,
  a: MoveDoc & { warehouseId: number; productId: number; qtyBase: string; type: MoveType; consumeAllocated?: string },
): Promise<{ value: string; unitCost: string }> {
  const q0 = D(a.qtyBase);
  if (q0.lte(0)) throw new AppError("পরিমাণ শূন্যের বেশি হতে হবে");
  const fromAlloc = D(a.consumeAllocated ?? 0);
  if (fromAlloc.gt(q0)) throw new AppError("allocation consumption exceeds quantity");
  const b = await lockBalance(db, a.warehouseId, a.productId);
  const onHand = D(b.on_hand), allocated = D(b.allocated);
  if (fromAlloc.gt(allocated)) throw new AppError("বরাদ্দকৃত স্টকের চেয়ে বেশি ছাড়া যাবে না");
  const freeAfterRelease = onHand.minus(allocated.minus(fromAlloc));
  if (q0.gt(freeAfterRelease)) {
    throw new AppError(`পর্যাপ্ত স্টক নেই (উপলভ্য ${freeAfterRelease.toString()}, প্রয়োজন ${q0.toString()})`, "insufficient_stock");
  }
  const newOnHand = onHand.minus(q0);
  const avg = D(b.avg_cost);
  const value = newOnHand.eq(0) ? D(b.stock_value) : D(money(q0.mul(avg)));
  const newValue = D(b.stock_value).minus(value);
  await db.query(
    "update stock_balances set on_hand=$3, allocated=$4, stock_value=$5 where warehouse_id=$1 and product_id=$2",
    [a.warehouseId, a.productId, qty(newOnHand), qty(allocated.minus(fromAlloc)), money(newValue)],
  );
  await insertMovement(db, { ...a, qtyBase: qty(q0.neg()), unitCost: cost(avg), value: money(value.neg()), balanceAfter: qty(newOnHand) });
  return { value: money(value), unitCost: cost(avg) };
}

/**
 * Atomically reserve free stock. The conditional UPDATE re-checks availability after
 * acquiring the row lock, so concurrent confirmations can never double-allocate.
 */
export async function allocate(db: Db, warehouseId: number, productId: number, qtyBase: string): Promise<boolean> {
  const r = await q(
    db,
    `update stock_balances set allocated = allocated + $3
     where warehouse_id=$1 and product_id=$2 and on_hand - allocated >= $3 returning allocated`,
    [warehouseId, productId, qtyBase],
  );
  return r.length === 1;
}

export async function release(db: Db, warehouseId: number, productId: number, qtyBase: string): Promise<void> {
  if (D(qtyBase).lte(0)) return;
  await db.query(
    "update stock_balances set allocated = allocated - $3 where warehouse_id=$1 and product_id=$2",
    [warehouseId, productId, qtyBase],
  );
}

export async function availability(db: Db, warehouseId: number, productId: number) {
  const r = await q(db, "select on_hand, allocated, on_hand - allocated as available, avg_cost from stock_balances where warehouse_id=$1 and product_id=$2", [warehouseId, productId]);
  return r[0] ?? { on_hand: "0", allocated: "0", available: "0", avg_cost: "0" };
}
