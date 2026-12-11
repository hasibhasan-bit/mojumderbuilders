/**
 * Acceptance flow from the brief (section 7):
 *  1. website order for 2,000 bricks
 *  2. quote → customer acceptance → confirm → 2,000 allocated in the right unit
 *  3. first challan 1,200 → on-hand −1,200, 800 still allocated
 *  4. invoice for 1,200; part of an earlier advance applied; outstanding correct
 *  5. second challan 800 → allocation 0; re-posting challan / re-submitting payment changes nothing
 *  6. staff of another unit cannot open this order or its accounts
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { closePool, getPool, one, q, tx } from "@/lib/db";
import { Actor } from "@/lib/permissions";
import { ForbiddenError } from "@/lib/errors";
import { createPublicOrder, trackOrder, updateOrder, createQuotation, recordQuoteAcceptance, confirmOrder, getOrderDetail, listOrders } from "@/services/orders";
import { createChallan, postChallan } from "@/services/delivery";
import { createInvoice, createReceipt, allocateToInvoice, getInvoice, getReceipt } from "@/services/billing";
import { customerBalances, getCustomerProfile } from "@/services/customers";
import { makeActor, brickProduct, openingStock, balance, newCustomer, cashAccountId, trialBalanceOk, accountBalance } from "./helpers";

const MBM2 = 2, MBM3 = 3;
let owner: Actor, sales2: Actor, store2: Actor, accounts2: Actor, sales3: Actor, store3: Actor;
let brickId: number, wh2: number, customerId: number, advanceReceiptId: number;
let orderId: number, publicRef: string;
const PHONE_BN = "০১৭১১-২২৩৩৪৪"; // Bangla digits typed by the customer
const PHONE = "01711223344";

beforeAll(async () => {
  owner = await makeActor("owner", []);
  sales2 = await makeActor("sales", [MBM2]);
  store2 = await makeActor("store", [MBM2]);
  accounts2 = await makeActor("accounts", [MBM2]);
  sales3 = await makeActor("sales", [MBM3]);
  store3 = await makeActor("store", [MBM3]);
  brickId = await brickProduct(owner);
  wh2 = await openingStock(owner, MBM2, brickId, "10000", "8.50");
  // existing customer who paid an advance earlier
  customerId = (await newCustomer(owner, PHONE)).id;
  const cash = await cashAccountId();
  const r = await tx((c) => createReceipt(c, accounts2, { customerId, unitId: MBM2, amount: "20000", accountId: cash, idempotencyKey: "adv-1", note: "আগাম জমা" }));
  advanceReceiptId = r.receipt.id;
});

afterAll(async () => { await closePool(); });

describe("2,000 brick order end-to-end", () => {
  it("1. customer submits a website order (no login) and gets a reference", async () => {
    const res = await tx((c) => createPublicOrder(c, {
      name: "রহিম মিয়া", phone: PHONE_BN, address: "হাজীগঞ্জ বাজার, চাঁদপুর", preferredDate: "2026-12-15", note: "সকালে দিলে ভালো",
      phoneIsWhatsapp: true,
      lines: [{ productId: brickId, uom: "pcs", qty: "২০০০" }],
    }, "10.0.0.1"));
    orderId = res.orderId; publicRef = res.publicRef;
    expect(res.displayRef).toMatch(/^MB-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    const o = await one(getPool(), "select * from orders where id=$1", [orderId]);
    expect(o.contact_phone).toBe(PHONE); // Bangla digits normalised
    expect(o.transport_mode).toBeNull(); // staff record this later, after phoning the customer
    expect(o.whatsapp_phone).toBe(PHONE); // "same as mobile" ticked
    expect(o.status).toBe("request");
    expect(o.unit_id).toBeNull();
    // limited public tracking needs both reference and phone
    const t = await tx((c) => trackOrder(c, res.displayRef.toLowerCase(), PHONE_BN, "10.0.0.2"));
    expect(t?.statusLabel).toBe("নতুন অনুরোধ");
    expect(JSON.stringify(t)).not.toMatch(/rate|cost|allocated|on_hand/);
    expect(await tx((c) => trackOrder(c, res.displayRef, "01999999999", "10.0.0.2"))).toBeNull();
  });

  it("2. sales quotes, records acceptance and confirms; 2,000 allocated in MBM2", async () => {
    await tx((c) => updateOrder(c, sales2, orderId, { unitId: MBM2, contactNote: "ফোনে কথা হয়েছে", nextFollowupAt: "2026-12-11T10:00:00+06:00" }));
    const d0 = await getOrderDetail(getPool(), sales2, orderId);
    const qt = await tx((c) => createQuotation(c, sales2, orderId, {
      lines: [{ orderLineId: d0.lines[0].id, rate: "12" }], transportCharge: "2000", deliveryEstimate: "২ দিনের মধ্যে",
    }));
    expect(qt.total).toBe("26000.00");
    await tx((c) => recordQuoteAcceptance(c, sales2, qt.id, "phone", "রাজি"));
    const res = await tx((c) => confirmOrder(c, sales2, orderId));
    expect(res.alreadyConfirmed).toBe(false);
    const again = await tx((c) => confirmOrder(c, sales2, orderId)); // double click
    expect(again.alreadyConfirmed).toBe(true);
    const b = await balance(wh2, brickId);
    expect(b.on_hand).toBe("10000.000");
    expect(b.allocated).toBe("2000.000");
    const o = await one(getPool(), "select * from orders where id=$1", [orderId]);
    expect(o.status).toBe("confirmed");
    expect(o.customer_id).toBe(customerId); // matched existing customer by phone
  });

  let challan1: number;
  it("3. first challan of 1,200 reduces on-hand by 1,200; 800 stay allocated", async () => {
    const d = await getOrderDetail(getPool(), sales2, orderId);
    const c1 = await tx((c) => createChallan(c, sales2, orderId, { lines: [{ orderLineId: d.lines[0].id, qty: "1200" }] }));
    challan1 = c1.id;
    expect(c1.freight_charge).toBe("1200.00"); // 2000 × 1200/2000
    await tx((c) => postChallan(c, store2, c1.id));
    const b = await balance(wh2, brickId);
    expect(b.on_hand).toBe("8800.000");
    expect(b.allocated).toBe("800.000");
    const line = (await getOrderDetail(getPool(), sales2, orderId)).lines[0];
    expect(line.delivered_base).toBe("1200.000");
    expect(line.remaining_base).toBe("800.000");
    const o = await one(getPool(), "select delivery_status from orders where id=$1", [orderId]);
    expect(o.delivery_status).toBe("partial");
    // COGS at moving average 8.50
    expect(await accountBalance("cogs", MBM2)).toBe("10200.00");
  });

  let invoiceId: number;
  it("4. invoice 1,200 bricks; part of the earlier advance applied; outstanding correct", async () => {
    const inv = await tx((c) => createInvoice(c, accounts2, orderId));
    invoiceId = inv.id;
    expect(inv.subtotal).toBe("14400.00");
    expect(inv.freight).toBe("1200.00");
    expect(inv.total).toBe("15600.00");
    await tx((c) => allocateToInvoice(c, accounts2, { sourceType: "receipt", sourceId: advanceReceiptId, invoiceId, amount: "10000" }));
    const i = await getInvoice(getPool(), accounts2, invoiceId);
    expect(i.outstanding).toBe("5600.00");
    const bal = await customerBalances(getPool(), accounts2, customerId);
    expect(bal.receivable).toBe("5600.00");
    expect(bal.advance).toBe("10000.00");
    const r = await getReceipt(getPool(), accounts2, advanceReceiptId);
    expect(r.unapplied).toBe("10000.00");
    expect(r.allocations).toHaveLength(1);
    // invoicing the same challan again is impossible
    await expect(tx((c) => createInvoice(c, accounts2, orderId))).rejects.toThrow(/চালান নেই/);
    expect(await trialBalanceOk()).toBe(true);
  });

  it("5. second challan (800) clears allocation; re-posting and re-submitting change nothing", async () => {
    const d = await getOrderDetail(getPool(), sales2, orderId);
    const c2 = await tx((c) => createChallan(c, sales2, orderId, { lines: [{ orderLineId: d.lines[0].id, qty: "800" }] }));
    await tx((c) => postChallan(c, store2, c2.id));
    let b = await balance(wh2, brickId);
    expect(b.allocated).toBe("0.000");
    expect(b.on_hand).toBe("8000.000");

    const journalsBefore = (await one(getPool(), "select count(*)::int n from journal_entries")).n;
    const movesBefore = (await one(getPool(), "select count(*)::int n from stock_movements")).n;
    // same challan posted again (double submit / two tabs)
    expect((await tx((c) => postChallan(c, store2, c2.id))).alreadyPosted).toBe(true);
    expect((await tx((c) => postChallan(c, store2, challan1))).alreadyPosted).toBe(true);
    // concurrent double-post of the same challan
    // (both already posted here; covered for drafts in concurrency.test.ts)
    // same payment submitted twice
    const pay1 = await tx(async (c) => createReceipt(c, accounts2, { customerId, unitId: MBM2, amount: "5000", accountId: await cashAccountId(), idempotencyKey: "pay-xyz" }));
    const pay2 = await tx(async (c) => createReceipt(c, accounts2, { customerId, unitId: MBM2, amount: "5000", accountId: await cashAccountId(), idempotencyKey: "pay-xyz" }));
    expect(pay2.duplicate).toBe(true);
    expect(pay2.receipt.id).toBe(pay1.receipt.id);
    const journalsAfter = (await one(getPool(), "select count(*)::int n from journal_entries")).n;
    const movesAfter = (await one(getPool(), "select count(*)::int n from stock_movements")).n;
    expect(journalsAfter).toBe(journalsBefore + 1); // only the one new receipt
    expect(movesAfter).toBe(movesBefore);
    b = await balance(wh2, brickId);
    expect(b.on_hand).toBe("8000.000");
    // over-delivery is impossible
    await expect(tx((c) => createChallan(c, sales2, orderId, { lines: [{ orderLineId: d.lines[0].id, qty: "1" }] }))).rejects.toThrow();
    const o = await one(getPool(), "select status, delivery_status from orders where id=$1", [orderId]);
    expect(o.delivery_status).toBe("delivered");
    expect(o.status).toBe("completed");
    expect(await trialBalanceOk()).toBe(true);
    // inventory GL equals stock valuation
    const sv = await one(getPool(), "select sum(stock_value) v from stock_balances where warehouse_id=$1", [wh2]);
    expect(await accountBalance("inventory", MBM2)).toBe(sv.v);
  });

  it("6. staff of another unit cannot open the order or its accounts", async () => {
    await expect(getOrderDetail(getPool(), sales3, orderId)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(getInvoice(getPool(), sales3, invoiceId)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(getReceipt(getPool(), sales3, advanceReceiptId)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(tx((c) => confirmOrder(c, sales3, orderId))).rejects.toBeInstanceOf(ForbiddenError);
    await expect(tx((c) => createInvoice(c, sales3, orderId))).rejects.toBeInstanceOf(ForbiddenError);
    const list = await listOrders(getPool(), sales3, {});
    expect(list.find((o) => o.id === orderId)).toBeUndefined();
    // customer profile is scoped: MBM3 staff see none of MBM2's invoices or balances
    const prof = await getCustomerProfile(getPool(), sales3, customerId);
    expect(prof.invoices).toHaveLength(0);
    expect(prof.balances.receivable).toBe("0");
    // store of another unit cannot post challans for MBM2
    const ch = await q(getPool(), "select id from challans where order_id=$1 limit 1", [orderId]);
    await expect(tx((c) => postChallan(c, store3, ch[0].id))).rejects.toBeInstanceOf(ForbiddenError);
  });
});
