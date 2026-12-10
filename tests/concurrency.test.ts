import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { closePool, getPool, one, tx } from "@/lib/db";
import { Actor } from "@/lib/permissions";
import { createStaffOrder, createQuotation, recordQuoteAcceptance, confirmOrder, getOrderDetail } from "@/services/orders";
import { createChallan, postChallan } from "@/services/delivery";
import { createReceipt } from "@/services/billing";
import { makeActor, brickProduct, openingStock, balance, newCustomer, cashAccountId } from "./helpers";

const MBM1 = 1;
let owner: Actor, salesA: Actor, salesB: Actor, store: Actor, brickId: number, wh: number;

async function acceptedOrder(qty: string, phone: string) {
  const cust = await newCustomer(owner, phone);
  const { orderId } = await tx((c) => createStaffOrder(c, salesA, { source: "phone", unitId: MBM1, customerId: cust.id, lines: [{ productId: brickId, uom: "pcs", qty }] }));
  const d = await getOrderDetail(getPool(), salesA, orderId);
  const qt = await tx((c) => createQuotation(c, salesA, orderId, { lines: [{ orderLineId: d.lines[0].id, rate: "11" }] }));
  await tx((c) => recordQuoteAcceptance(c, salesA, qt.id, "phone"));
  return orderId;
}

beforeAll(async () => {
  owner = await makeActor("owner", []);
  salesA = await makeActor("sales", [MBM1]);
  salesB = await makeActor("sales", [MBM1]);
  store = await makeActor("store", [MBM1]);
  brickId = await brickProduct(owner);
  wh = await openingStock(owner, MBM1, brickId, "3000", "9");
});
afterAll(async () => { await closePool(); });

describe("concurrency", () => {
  it("two staff confirming competing orders at the same moment cannot over-allocate", async () => {
    const o1 = await acceptedOrder("2000", "01811000001");
    const o2 = await acceptedOrder("2000", "01811000002");
    const results = await Promise.allSettled([
      tx((c) => confirmOrder(c, salesA, o1)),
      tx((c) => confirmOrder(c, salesB, o2)),
    ]);
    const ok = results.filter((r) => r.status === "fulfilled");
    const failed = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    expect(ok).toHaveLength(1);
    expect(failed).toHaveLength(1);
    expect(String(failed[0].reason.message)).toMatch(/পর্যাপ্ত স্টক নেই/);
    const b = await balance(wh, brickId);
    expect(b.allocated).toBe("2000.000");
  });

  it("the same order confirmed twice in parallel allocates once", async () => {
    // free stock is 1000 now
    const o3 = await acceptedOrder("600", "01811000003");
    const rs = await Promise.allSettled([tx((c) => confirmOrder(c, salesA, o3)), tx((c) => confirmOrder(c, salesB, o3))]);
    expect(rs.every((r) => r.status === "fulfilled")).toBe(true);
    const b = await balance(wh, brickId);
    expect(b.allocated).toBe("2600.000");
  });

  it("the same draft challan posted twice in parallel moves stock once", async () => {
    const o = await one(getPool(), "select o.id from orders o where status='confirmed' and exists(select 1 from order_lines where order_id=o.id and qty_base=600)");
    const d = await getOrderDetail(getPool(), salesA, o.id);
    const ch = await tx((c) => createChallan(c, salesA, o.id, { lines: [{ orderLineId: d.lines[0].id, qty: "600" }] }));
    const before = await balance(wh, brickId);
    const rs = await Promise.allSettled([tx((c) => postChallan(c, store, ch.id)), tx((c) => postChallan(c, store, ch.id))]);
    expect(rs.every((r) => r.status === "fulfilled")).toBe(true);
    const after = await balance(wh, brickId);
    expect(Number(before.on_hand) - Number(after.on_hand)).toBe(600);
    const n = await one(getPool(), "select count(*)::int n from journal_entries where source_type='challan' and source_id=$1", [ch.id]);
    expect(n.n).toBe(1);
  });

  it("the same payment submitted twice in parallel is recorded once", async () => {
    const cust = await newCustomer(owner, "01811000009");
    const cash = await cashAccountId();
    const rs = await Promise.allSettled([
      tx((c) => createReceipt(c, salesA, { customerId: cust.id, unitId: MBM1, amount: "700", accountId: cash, idempotencyKey: "dup-parallel" })),
      tx((c) => createReceipt(c, salesA, { customerId: cust.id, unitId: MBM1, amount: "700", accountId: cash, idempotencyKey: "dup-parallel" })),
    ]);
    // one inserts, the other either sees it (duplicate) or loses the unique race and fails without side effects
    const n = await one(getPool(), "select count(*)::int n from customer_receipts where idempotency_key='dup-parallel'");
    expect(n.n).toBe(1);
    expect(rs.some((r) => r.status === "fulfilled")).toBe(true);
    const j = await one(getPool(), "select count(*)::int n from journal_entries je join customer_receipts r on r.id=je.source_id where je.source_type='customer_receipt' and r.idempotency_key='dup-parallel'");
    expect(j.n).toBe(1);
  });

  it("database rejects unbalanced journals and edits to posted lines", async () => {
    await expect(tx(async (c) => {
      const e = await one(c, "insert into journal_entries(entry_no, entry_date, source_type, source_id) values ('X-1', current_date, 'test', 1) returning id");
      await c.query("insert into journal_lines(entry_id, account_id, unit_id, debit) values ($1, 1, 1, 100)", [e.id]);
      await c.query("insert into journal_lines(entry_id, account_id, unit_id, credit) values ($1, 2, 1, 90)", [e.id]);
    })).rejects.toThrow(/not balanced/);
    await expect(getPool().query("update journal_lines set debit = debit + 1 where id = (select min(id) from journal_lines)")).rejects.toThrow(/immutable/);
    await expect(getPool().query("delete from stock_movements where id = (select min(id) from stock_movements)")).rejects.toThrow(/immutable/);
    await expect(getPool().query("update stock_balances set allocated = on_hand + 1 where warehouse_id=$1 and product_id=$2", [wh, brickId])).rejects.toThrow(/check/);
  });
});
