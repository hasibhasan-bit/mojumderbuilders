import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { closePool, getPool, one, tx } from "@/lib/db";
import { Actor } from "@/lib/permissions";
import { ForbiddenError } from "@/lib/errors";
import { upsertProduct } from "@/services/catalog";
import { createSupplier, createPurchaseOrder, receiveGoods, createSupplierBill, createSupplierPayment, allocateToBill, supplierBalances, createSupplierAdjustment, createPurchaseReturn, getPurchaseOrder } from "@/services/purchasing";
import { createTransfer, dispatchTransfer, receiveTransfer, stockBalances, createAdjustment, approveAdjustment, stockMovements } from "@/services/stock";
import { createStaffOrder, createQuotation, recordQuoteAcceptance, confirmOrder, getOrderDetail, cancelOrder } from "@/services/orders";
import { createChallan, postChallan, createVehicle, createDriver, createTrip, addTripExpense, tripReport } from "@/services/delivery";
import { createInvoice, createSalesReturn, allocateToInvoice, getInvoice } from "@/services/billing";
import { createImportBatch, approveImportBatch, postImportBatch, getImportBatch } from "@/services/imports";
import { ownerDashboard, salesAndMarginByUnit, trialBalance, receivablesAgeing } from "@/services/reports";
import { makeActor, warehouseOf, balance, newCustomer, cashAccountId, trialBalanceOk, accountBalance, uniq } from "./helpers";

const MBM1 = 1, MBM3 = 3, MBM4 = 4;
let owner: Actor, mgr3: Actor, store3: Actor, store4: Actor, acc3: Actor, sales3: Actor, delivery3: Actor;
let rodId: number, cementId: number, supplierId: number, wh3: number, wh4: number;

beforeAll(async () => {
  owner = await makeActor("owner", []);
  mgr3 = await makeActor("unit_manager", [MBM3]);
  store3 = await makeActor("store", [MBM3]);
  store4 = await makeActor("store", [MBM4]);
  acc3 = await makeActor("accounts", [MBM3]);
  sales3 = await makeActor("sales", [MBM3]);
  delivery3 = await makeActor("delivery", [MBM3]);
  const cat = (await one(getPool(), "insert into categories(name_bn) values ($1) returning id", [uniq("রড")])).id;
  rodId = await tx((c) => upsertProduct(c, owner, { sku: uniq("ROD"), name_bn: "বিএসআরএম রড ১০মিমি", category_id: cat, base_uom: "kg", conversions: [{ uom: "ton", factor: "1000" }] }));
  cementId = await tx((c) => upsertProduct(c, owner, { sku: uniq("CEM"), name_bn: "আশা সিমেন্ট", category_id: cat, base_uom: "bag", conversions: [] }));
  supplierId = (await tx((c) => createSupplier(c, owner, { name: uniq("BSRM ডিলার") }))).id;
  wh3 = await warehouseOf(MBM3); wh4 = await warehouseOf(MBM4);
});
afterAll(async () => { await closePool(); });

describe("purchasing & supplier ledger", () => {
  let poId: number, billId: number;
  it("PO in tons, partial goods receipt in kg base units, unit conversion enforced", async () => {
    await expect(tx((c) => createPurchaseOrder(c, mgr3, { supplierId, unitId: MBM3, lines: [{ productId: rodId, uom: "bag", qty: "1", rate: "1" }] }))).rejects.toThrow(/অনুমোদিত নয়/);
    const po = await tx((c) => createPurchaseOrder(c, mgr3, { supplierId, unitId: MBM3, lines: [{ productId: rodId, uom: "ton", qty: "5", rate: "95000" }, { productId: cementId, uom: "bag", qty: "200", rate: "520" }] }));
    poId = po.id;
    const d = await getPurchaseOrder(getPool(), store3, poId);
    await tx((c) => receiveGoods(c, store3, poId, { lines: [{ poLineId: d.lines[0].id, qty: "3" }, { poLineId: d.lines[1].id, qty: "200" }] }));
    const b = await balance(wh3, rodId);
    expect(b.on_hand).toBe("3000.000");
    expect(b.avg_cost).toBe("95.000000");
    const po2 = await getPurchaseOrder(getPool(), store3, poId);
    expect(po2.status).toBe("partially_received");
    await expect(tx((c) => receiveGoods(c, store3, poId, { lines: [{ poLineId: d.lines[0].id, qty: "2.5" }] }))).rejects.toThrow(/বেশি/);
    expect(await accountBalance("grni", MBM3)).toBe("-389000.00"); // 285,000 + 104,000 credit
  });

  it("supplier bill with price variance, partial payment and allocation", async () => {
    const po = await getPurchaseOrder(getPool(), acc3, poId);
    const rodLine = po.grn_lines.find((l: any) => l.product_id === rodId);
    const cemLine = po.grn_lines.find((l: any) => l.product_id === cementId);
    const bill = await tx((c) => createSupplierBill(c, acc3, {
      supplierId, unitId: MBM3, supplierRef: "BSRM-INV-77",
      grnLines: [{ grnLineId: rodLine.id, qtyBase: "3000", rate: "95.5" }, { grnLineId: cemLine.id, qtyBase: "200", rate: "520" }],
    }));
    billId = bill.id;
    expect(bill.total).toBe("390500.00");
    expect(await accountBalance("purchase_variance", MBM3)).toBe("1500.00");
    expect(await accountBalance("grni", MBM3)).toBe("0.00");
    const cash = await cashAccountId();
    await tx((c) => createSupplierPayment(c, acc3, { supplierId, unitId: MBM3, amount: "200000", accountId: cash, idempotencyKey: "sp-1", applyTo: [{ billId, amount: "150000" }] }));
    const dup = await tx((c) => createSupplierPayment(c, acc3, { supplierId, unitId: MBM3, amount: "200000", accountId: cash, idempotencyKey: "sp-1" }));
    expect(dup.duplicate).toBe(true);
    const bal = await supplierBalances(getPool(), acc3, supplierId);
    expect(bal.payable).toBe("240500.00");
    expect(bal.advance).toBe("50000.00");
    const b = await one(getPool(), "select total - settled as outstanding from supplier_bills where id=$1", [billId]);
    expect(b.outstanding).toBe("240500.00");
  });

  it("dealer commission/rebate and freight post via configurable rules", async () => {
    await tx((c) => createSupplierAdjustment(c, acc3, { supplierId, unitId: MBM3, txnType: "dealer_commission", amount: "2500", description: "নভেম্বর কমিশন" }));
    await tx((c) => createSupplierAdjustment(c, acc3, { supplierId, unitId: MBM3, txnType: "supplier_freight", amount: "1800" }));
    const bal = await supplierBalances(getPool(), acc3, supplierId);
    expect(bal.payable).toBe("239800.00"); // 240,500 − 2,500 + 1,800
    expect(await accountBalance("supplier_commission", MBM3)).toBe("-2500.00");
  });

  it("purchase return reduces stock and creates a debit note that can settle a bill", async () => {
    const pr = await tx((c) => createPurchaseReturn(c, store3, { supplierId, unitId: MBM3, reason: "বাঁকা রড", lines: [{ productId: rodId, qtyBase: "100", rate: "95.5" }] }));
    expect(pr.total).toBe("9550.00");
    expect((await balance(wh3, rodId)).on_hand).toBe("2900.000");
    await tx((c) => allocateToBill(c, acc3, { sourceType: "debit_note", sourceId: pr.id, billId, amount: "9550" }));
    expect(await trialBalanceOk()).toBe(true);
  });
});

describe("inter-unit transfer", () => {
  it("dispatch and receive are separate steps; the gap shows as in transit", async () => {
    const t = await tx((c) => createTransfer(c, store3, { fromWarehouseId: wh3, toWarehouseId: wh4, lines: [{ productId: cementId, qtyBase: "50" }] }));
    await expect(tx((c) => dispatchTransfer(c, store4, t.id))).rejects.toBeInstanceOf(ForbiddenError);
    await tx((c) => dispatchTransfer(c, store3, t.id));
    expect((await tx((c) => dispatchTransfer(c, store3, t.id))).alreadyDispatched).toBe(true);
    expect((await balance(wh3, cementId)).on_hand).toBe("150.000");
    let rows = await stockBalances(getPool(), owner, { productId: cementId });
    expect(rows.find((r) => r.warehouse_id === wh4)?.in_transit).toBe("50.000");
    await expect(tx((c) => receiveTransfer(c, store3, t.id, { lines: [] }))).rejects.toBeInstanceOf(ForbiddenError);
    const tl = await one(getPool(), "select id from stock_transfer_lines where transfer_id=$1", [t.id]);
    await tx((c) => receiveTransfer(c, store4, t.id, { lines: [{ lineId: tl.id, qtyBase: "30" }], idempotencyKey: "tr-r1" }));
    expect((await tx((c) => receiveTransfer(c, store4, t.id, { lines: [{ lineId: tl.id, qtyBase: "30" }], idempotencyKey: "tr-r1" }))).duplicate).toBe(true);
    rows = await stockBalances(getPool(), owner, { productId: cementId });
    const r4 = rows.find((r) => r.warehouse_id === wh4)!;
    expect(r4.on_hand).toBe("30.000");
    expect(r4.in_transit).toBe("20.000");
    expect(await accountBalance("goods_in_transit")).toBe("10400.00"); // 20 bags × 520
    expect(await trialBalanceOk()).toBe(true);
    const tb3 = await trialBalance(getPool(), owner, { unitId: MBM3 });
    const tb4 = await trialBalance(getPool(), owner, { unitId: MBM4 });
    const net = (tb: any[]) => tb.reduce((a, r) => a + Number(r.balance), 0);
    expect(net(tb3)).toBe(0); // each unit balances on its own
    expect(net(tb4)).toBe(0);
  });
});

describe("damage, count, sales return, cancellation, fleet", () => {
  it("damage and count need approval by someone else", async () => {
    const adj = await tx((c) => createAdjustment(c, store3, { warehouseId: wh3, kind: "damage", reason: "বৃষ্টিতে জমাট", lines: [{ productId: cementId, qtyBase: "5" }] }));
    await expect(tx((c) => approveAdjustment(c, store3, adj.id))).rejects.toBeInstanceOf(ForbiddenError);
    const r = await tx((c) => approveAdjustment(c, acc3, adj.id));
    expect(r.loss).toBe("2600.00");
    const cnt = await tx((c) => createAdjustment(c, store3, { warehouseId: wh3, kind: "count", reason: "মাসিক গণনা", lines: [{ productId: cementId, countedBase: "146" }] }));
    await tx((c) => approveAdjustment(c, acc3, cnt.id));
    expect((await balance(wh3, cementId)).on_hand).toBe("146.000");
    const mv = await stockMovements(getPool(), store3, { productId: cementId });
    expect(mv.some((m) => m.doc_link === `/erp/stock/adjustments/${cnt.id}`)).toBe(true);
  });

  it("sales return creates credit that can be applied; cancellation releases allocation; trip P&L", async () => {
    const cust = await newCustomer(owner, "01912000001");
    const { orderId } = await tx((c) => createStaffOrder(c, sales3, { source: "counter", unitId: MBM3, customerId: cust.id, lines: [{ productId: cementId, uom: "bag", qty: "40" }] }));
    let d = await getOrderDetail(getPool(), sales3, orderId);
    const qt = await tx((c) => createQuotation(c, sales3, orderId, { lines: [{ orderLineId: d.lines[0].id, rate: "560" }] }));
    await tx((c) => recordQuoteAcceptance(c, sales3, qt.id, "counter"));
    await tx((c) => confirmOrder(c, sales3, orderId));
    const vehicle = await tx((c) => createVehicle(c, owner, { regNo: uniq("চাঁদপুর-ট-"), name: "ট্রাক ১" }));
    const driver = await tx((c) => createDriver(c, owner, { name: "করিম ড্রাইভার" }));
    const trip = await tx((c) => createTrip(c, delivery3, { vehicleId: vehicle.id, driverId: driver.id, unitId: MBM3 }));
    const ch = await tx((c) => createChallan(c, sales3, orderId, { lines: [{ orderLineId: d.lines[0].id, qty: "30" }], tripId: trip.id, freightCharge: "800" }));
    await tx((c) => postChallan(c, delivery3, ch.id));
    const cashId = await cashAccountId();
    await tx((c) => addTripExpense(c, delivery3, { tripId: trip.id, type: "fuel", amount: "450", paidAccountId: cashId }));
    await tx((c) => addTripExpense(c, delivery3, { tripId: trip.id, type: "labor", amount: "200", paidAccountId: cashId }));
    const inv = await tx((c) => createInvoice(c, acc3, orderId));
    expect(inv.total).toBe("17600.00");
    const sr = await tx((c) => createSalesReturn(c, store3, orderId, { lines: [{ orderLineId: d.lines[0].id, qty: "2" }], reason: "ব্যাগ ছেঁড়া" }));
    expect(sr.credit_amount).toBe("1120.00");
    await tx((c) => allocateToInvoice(c, acc3, { sourceType: "credit_note", sourceId: sr.id, invoiceId: inv.id, amount: "1120" }));
    expect((await getInvoice(getPool(), acc3, inv.id)).outstanding).toBe("16480.00");
    // remaining 10 bags still allocated → close the rest
    expect((await balance(wh3, cementId)).allocated).toBe("10.000");
    await tx((c) => cancelOrder(c, sales3, orderId, "গ্রাহক বাকি মাল নেবেন না"));
    expect((await balance(wh3, cementId)).allocated).toBe("0.000");
    d = await getOrderDetail(getPool(), sales3, orderId);
    expect(d.order.status).toBe("completed");
    expect(d.lines[0].returned_base).toBe("2.000");
    const trips = await tripReport(getPool(), delivery3);
    const t = trips.find((x) => x.id === trip.id)!;
    expect(t.freight_income).toBe("800.00");
    expect(t.expenses).toBe("650.00");
    const margin = await salesAndMarginByUnit(getPool(), owner);
    const m3 = margin.find((m) => m.unit_id === MBM3)!;
    expect(m3.returns).toBe("1120.00");
    expect(await trialBalanceOk()).toBe(true);
    expect((await receivablesAgeing(getPool(), acc3)).length).toBeGreaterThan(0);
  });
});

describe("imports", () => {
  it("customer CSV: preview, Bangla digits, duplicates and errors, approval by another person", async () => {
    const csv = "নাম,মোবাইল,ঠিকানা\nজামাল,০১৭৭৭-০০০০০১,হাজীগঞ্জ\nকামাল,01777000001,ডুপ্লিকেট\nভুল,12345,কোথাও\n";
    const b = await tx((c) => createImportBatch(c, acc3, "customers", "c.csv", Buffer.from(csv)));
    const full = await getImportBatch(getPool(), acc3, b.id);
    expect(full.rows[0].data.phone).toBe("01777000001");
    expect(full.rows[1].duplicate_of).toMatch(/ডুপ্লিকেট/);
    expect(full.rows[1].action).toBe("skip");
    expect(full.rows[2].errors.length).toBe(1);
    await expect(tx((c) => approveImportBatch(c, owner, b.id))).rejects.toThrow(/ত্রুটিপূর্ণ/);
    await getPool().query("update import_rows set action='skip' where id=$1", [full.rows[2].id]);
    await expect(tx((c) => approveImportBatch(c, acc3, b.id))).rejects.toBeInstanceOf(ForbiddenError); // accounts lacks approve
    await tx((c) => approveImportBatch(c, owner, b.id));
    const r = await tx((c) => postImportBatch(c, owner, b.id));
    expect(r.created).toBe(1);
    expect((await tx((c) => postImportBatch(c, owner, b.id))).alreadyPosted).toBe(true);
  });

  it("opening stock requires matching control totals before posting", async () => {
    const sku = (await one(getPool(), "select sku from products where id=$1", [cementId])).sku;
    const csv = `unit_code,sku,qty,unit_cost\nMBM1,${sku},100,500\nMBM1,${sku},5,500\n`;
    const b = await tx((c) => createImportBatch(c, mgr3, "opening_stock", "s.csv", Buffer.from(csv)));
    expect(b.duplicate_count).toBe(1);
    await expect(tx((c) => approveImportBatch(c, owner, b.id, { totalQty: "105", totalValue: "52500" }))).rejects.toThrow(/মিলছে না/);
    await tx((c) => approveImportBatch(c, owner, b.id, { totalQty: "100", totalValue: "50000" }));
    await tx((c) => postImportBatch(c, owner, b.id));
    expect((await balance(await warehouseOf(MBM1), cementId)).on_hand).toBe("100.000");
    const dash = await ownerDashboard(getPool(), owner);
    expect(dash.warnings.some((w) => w.level === "error")).toBe(false);
    expect(dash.units).toHaveLength(4);
    const dash3 = await ownerDashboard(getPool(), mgr3);
    expect(dash3.units.map((u) => u.code)).toEqual(["MBM3"]);
  });
});
