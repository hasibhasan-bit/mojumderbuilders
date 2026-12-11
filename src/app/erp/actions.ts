"use server";
import { staffAction, s, sn, n, dec } from "@/lib/action";
import { ValidationError } from "@/lib/errors";
import { one } from "@/lib/db";
import { parseNumberInput } from "@/lib/bn";
import {
  createStaffOrder, updateOrder, createQuotation, recordQuoteAcceptance, confirmOrder, cancelOrder, addOrderNote, replaceOrderLines,
} from "@/services/orders";
import { createChallan, postChallan, cancelDraftChallan, createVehicle, createDriver, createTrip, addTripExpense, closeTrip } from "@/services/delivery";
import { createInvoice, createReceipt, allocateToInvoice, createSalesReturn } from "@/services/billing";
import { createCustomer, updateCustomer } from "@/services/customers";
import { setAccountVerified, grantAccess, setAccountEnabled, resetAccountPassword } from "@/services/customerAccounts";
import { upsertProduct } from "@/services/catalog";
import {
  createSupplier, addSupplierRate, createPurchaseOrder, receiveGoods, createSupplierBill, createSupplierPayment, allocateToBill,
  createSupplierAdjustment, createPurchaseReturn,
} from "@/services/purchasing";
import { createTransfer, dispatchTransfer, receiveTransfer, createAdjustment, approveAdjustment } from "@/services/stock";
import { createImportBatch, approveImportBatch, postImportBatch, rejectImportBatch, setRowAction, ImportKind } from "@/services/imports";
import { createUser, updateUser } from "@/services/users";
import { Role } from "@/lib/permissions";

/** Collect repeated line inputs named like line_<i>_<field>. */
function lines(fd: FormData, fields: string[]) {
  const idx = new Set<string>();
  for (const k of fd.keys()) { const m = k.match(/^line_(\d+)_/); if (m) idx.add(m[1]); }
  return [...idx].sort((a, b) => +a - +b).map((i) => Object.fromEntries(fields.map((f) => [f, s(fd, `line_${i}_${f}`)])));
}
const numIn = (v: string, label: string) => {
  if (!v) return "";
  const d = parseNumberInput(v);
  if (d === null) throw new ValidationError(`${label}: সঠিক সংখ্যা দিন ("${v}")`);
  return d;
};

// ───── Orders ─────
export const createOrderAction = staffAction(async (a, fd, db) => {
  const ls = lines(fd, ["product", "uom", "qty", "rate"]).filter((l) => l.product && l.qty)
    .map((l) => ({ productId: Number(l.product), uom: l.uom, qty: numIn(l.qty, "পরিমাণ"), rate: l.rate ? numIn(l.rate, "দর") : null }));
  let customerId = n(fd, "customer_id");
  if (!customerId && s(fd, "new_customer") === "1") {
    customerId = (await createCustomer(db, a, { name: s(fd, "contact_name"), phone: s(fd, "contact_phone"), address: sn(fd, "delivery_address"), home_unit_id: n(fd, "unit_id") })).id;
  }
  const r = await createStaffOrder(db, a, {
    source: s(fd, "source") as any, unitId: Number(s(fd, "unit_id")), customerId, contactName: s(fd, "contact_name"), contactPhone: s(fd, "contact_phone"),
    deliveryAddress: sn(fd, "delivery_address"), preferredDate: sn(fd, "preferred_date"), note: sn(fd, "note"), nextFollowupAt: sn(fd, "next_followup_at"), lines: ls,
  });
  return `/erp/orders/${r.orderId}`;
});

export const updateOrderAction = staffAction(async (a, fd, db) => {
  const id = Number(s(fd, "order_id"));
  const u: any = {};
  if (fd.has("unit_id")) u.unitId = n(fd, "unit_id");
  if (fd.has("assigned_to")) u.assignedTo = n(fd, "assigned_to");
  if (fd.has("next_followup_at")) u.nextFollowupAt = sn(fd, "next_followup_at");
  if (fd.has("delivery_address")) u.deliveryAddress = sn(fd, "delivery_address");
  if (fd.has("preferred_date")) u.preferredDate = sn(fd, "preferred_date");
  if (fd.has("customer_id") && s(fd, "customer_id")) u.customerId = n(fd, "customer_id");
  if (fd.has("transport_mode")) u.transportMode = sn(fd, "transport_mode");
  if (s(fd, "contact_note")) u.contactNote = s(fd, "contact_note");
  await updateOrder(db, a, id, u);
});

export const verifyCustomerAccountAction = staffAction(async (a, fd, db) => {
  await setAccountVerified(db, a, Number(s(fd, "account_id")), s(fd, "verified") === "1");
});

/** Create the customer record from a website/phone order's contact details right away, instead of at confirmation. */
export const createCustomerFromOrderAction = staffAction(async (a, fd, db) => {
  const id = Number(s(fd, "order_id"));
  const o = await one(db, "select contact_name, contact_phone, delivery_address, unit_id, customer_id from orders where id=$1", [id]);
  if (o.customer_id) return { message: "গ্রাহক রেকর্ড আগেই যুক্ত আছে" };
  const c = await createCustomer(db, a, { name: o.contact_name, phone: o.contact_phone, address: o.delivery_address, home_unit_id: o.unit_id });
  await updateOrder(db, a, id, { customerId: c.id });
  return { message: `গ্রাহক রেকর্ড তৈরি হয়েছে (${c.code})` };
});

export const grantWebsiteAccessAction = staffAction(async (a, fd, db) => {
  const r = await grantAccess(db, a, { phone: s(fd, "phone"), name: s(fd, "name") });
  return { message: `লগইন অ্যাক্সেস দেওয়া হয়েছে। গ্রাহক মোবাইল নম্বর ${r.phone} দিয়ে লগইন করবেন, শুরুর পাসওয়ার্ডও এই মোবাইল নম্বর। লগইনের পর "পাসওয়ার্ড বদলান" থেকে নিজের পাসওয়ার্ড দিতে বলুন।` };
});

export const websiteAccessEnabledAction = staffAction(async (a, fd, db) => {
  const enabled = s(fd, "enabled") === "1";
  await setAccountEnabled(db, a, Number(s(fd, "account_id")), enabled);
  return { message: enabled ? "লগইন চালু করা হয়েছে" : "লগইন বন্ধ করা হয়েছে" };
});

export const resetWebsitePasswordAction = staffAction(async (a, fd, db) => {
  const r = await resetAccountPassword(db, a, Number(s(fd, "account_id")));
  return { message: `পাসওয়ার্ড আবার মোবাইল নম্বরে (${r.phone}) ফিরিয়ে দেওয়া হয়েছে। আগের পাসওয়ার্ড আর কাজ করবে না। গ্রাহককে লগইন করে নতুন পাসওয়ার্ড দিতে বলুন।` };
});

export const replaceLinesAction = staffAction(async (a, fd, db) => {
  const ls = lines(fd, ["product", "uom", "qty"]).filter((l) => l.product && l.qty).map((l) => ({ productId: Number(l.product), uom: l.uom, qty: numIn(l.qty, "পরিমাণ") }));
  await replaceOrderLines(db, a, Number(s(fd, "order_id")), ls);
});

export const noteAction = staffAction(async (a, fd, db) => { await addOrderNote(db, a, Number(s(fd, "order_id")), s(fd, "note")); });

export const quoteAction = staffAction(async (a, fd, db) => {
  const ls = lines(fd, ["id", "qty", "rate"]).map((l) => ({ orderLineId: Number(l.id), qty: numIn(l.qty, "পরিমাণ") || undefined, rate: numIn(l.rate, "দর") }));
  await createQuotation(db, a, Number(s(fd, "order_id")), {
    lines: ls, transportCharge: dec(fd, "transport_charge", "পরিবহন") ?? "0", discount: dec(fd, "discount", "ছাড়") ?? "0",
    validUntil: sn(fd, "valid_until"), deliveryEstimate: sn(fd, "delivery_estimate"), notes: sn(fd, "notes"),
  });
  return { message: "কোটেশন তৈরি হয়েছে" };
});

export const acceptQuoteAction = staffAction(async (a, fd, db) => {
  await recordQuoteAcceptance(db, a, Number(s(fd, "quotation_id")), s(fd, "via") || "phone", sn(fd, "note") ?? undefined);
  return { message: "গ্রাহকের সম্মতি রেকর্ড হয়েছে" };
});

export const confirmOrderAction = staffAction(async (a, fd, db) => {
  const r = await confirmOrder(db, a, Number(s(fd, "order_id")), { warehouseId: n(fd, "warehouse_id") ?? undefined });
  return { message: r.alreadyConfirmed ? "অর্ডার আগেই নিশ্চিত ছিল" : r.creditWarning ? `নিশ্চিত হয়েছে। সতর্কতা: ${r.creditWarning}` : "অর্ডার নিশ্চিত ও স্টক বরাদ্দ হয়েছে" };
});

export const cancelOrderAction = staffAction(async (a, fd, db) => {
  await cancelOrder(db, a, Number(s(fd, "order_id")), s(fd, "reason"));
  return { message: "অর্ডার বাতিল/বন্ধ হয়েছে; অব্যবহৃত বরাদ্দ ছাড়া হয়েছে" };
});

// ───── Delivery ─────
export const createChallanAction = staffAction(async (a, fd, db) => {
  const ls = lines(fd, ["id", "qty"]).filter((l) => l.qty).map((l) => ({ orderLineId: Number(l.id), qty: numIn(l.qty, "পরিমাণ") }));
  const c = await createChallan(db, a, Number(s(fd, "order_id")), {
    lines: ls, tripId: n(fd, "trip_id"), vehicleId: n(fd, "vehicle_id"), driverId: n(fd, "driver_id"),
    freightCharge: dec(fd, "freight_charge", "ভাড়া"), deliveryAddress: sn(fd, "delivery_address"), challanDate: sn(fd, "challan_date"), notes: sn(fd, "notes"),
  });
  return { message: `চালান ${c.challan_no} খসড়া তৈরি হয়েছে — পোস্ট করলে স্টক কমবে` };
});
export const postChallanAction = staffAction(async (a, fd, db) => {
  const r = await postChallan(db, a, Number(s(fd, "challan_id")));
  return { message: r.alreadyPosted ? "চালান আগেই পোস্ট হয়েছিল — কিছু বদলায়নি" : "চালান পোস্ট হয়েছে; স্টক কমেছে" };
});
export const cancelChallanAction = staffAction(async (a, fd, db) => { await cancelDraftChallan(db, a, Number(s(fd, "challan_id"))); });

// ───── Billing ─────
export const invoiceAction = staffAction(async (a, fd, db) => {
  const ids = fd.getAll("challan_ids").map(Number).filter(Boolean);
  const inv = await createInvoice(db, a, Number(s(fd, "order_id")), { challanIds: ids, discount: dec(fd, "discount", "ছাড়") ?? "0", dueDate: sn(fd, "due_date") });
  return `/erp/invoices/${inv.id}`;
});

export const receiptAction = staffAction(async (a, fd, db) => {
  const apply = s(fd, "apply_invoice_id") && dec(fd, "apply_amount", "সমন্বয়") ? [{ invoiceId: Number(s(fd, "apply_invoice_id")), amount: dec(fd, "apply_amount")! }] : [];
  const r = await createReceipt(db, a, {
    customerId: Number(s(fd, "customer_id")), unitId: Number(s(fd, "unit_id")), amount: dec(fd, "amount", "টাকা") ?? "0", accountId: Number(s(fd, "account_id")),
    method: sn(fd, "method") ?? undefined, reference: sn(fd, "reference"), note: sn(fd, "note"), receiptDate: sn(fd, "receipt_date"),
    idempotencyKey: sn(fd, "idempotency_key"), applyTo: apply,
  });
  return { message: r.duplicate ? `একই রসিদ আগেই জমা হয়েছে (${r.receipt.receipt_no}) — দ্বিতীয়বার হিসাব হয়নি` : `রসিদ ${r.receipt.receipt_no} সংরক্ষিত` };
});

export const allocateAction = staffAction(async (a, fd, db) => {
  await allocateToInvoice(db, a, { sourceType: s(fd, "source_type") as any, sourceId: Number(s(fd, "source_id")), invoiceId: Number(s(fd, "invoice_id")), amount: dec(fd, "amount", "টাকা") ?? "0" });
  return { message: "সমন্বয় হয়েছে" };
});

export const salesReturnAction = staffAction(async (a, fd, db) => {
  const ls = lines(fd, ["id", "qty"]).filter((l) => l.qty).map((l) => ({ orderLineId: Number(l.id), qty: numIn(l.qty, "পরিমাণ") }));
  const r = await createSalesReturn(db, a, Number(s(fd, "order_id")), { lines: ls, reason: s(fd, "reason") });
  return { message: `ফেরত ${r.return_no} পোস্ট; ক্রেডিট ৳${r.credit_amount}` };
});

// ───── Customers & catalog ─────
export const customerAction = staffAction(async (a, fd, db) => {
  const input = { name: s(fd, "name"), phone: s(fd, "phone"), alt_phone: sn(fd, "alt_phone"), address: sn(fd, "address"), area: sn(fd, "area"), credit_limit: dec(fd, "credit_limit", "ক্রেডিট সীমা"), notes: sn(fd, "notes"), home_unit_id: n(fd, "home_unit_id") };
  const id = n(fd, "id");
  if (id) { await updateCustomer(db, a, id, input); return; }
  const c = await createCustomer(db, a, input);
  return `/erp/customers/${c.id}`;
});

export const productAction = staffAction(async (a, fd, db) => {
  const conv = lines(fd, ["uom", "factor"]).filter((l) => l.uom && l.factor).map((l) => ({ uom: l.uom, factor: numIn(l.factor, "factor") }));
  let brandId = n(fd, "brand_id");
  if (!brandId && s(fd, "brand_new")) brandId = (await one(db, "insert into brands(name) values ($1) on conflict(name) do update set name=excluded.name returning id", [s(fd, "brand_new")])).id;
  const id = await upsertProduct(db, a, {
    sku: s(fd, "sku"), name_bn: s(fd, "name_bn"), name_en: sn(fd, "name_en"), category_id: Number(s(fd, "category_id")), brand_id: brandId,
    grade: sn(fd, "grade"), size: sn(fd, "size"), base_uom: s(fd, "base_uom"), description: sn(fd, "description"), image_url: sn(fd, "image_url"),
    is_public: fd.get("is_public") === "on", show_price: fd.get("show_price") === "on", public_price: dec(fd, "public_price", "প্রকাশিত দর"), public_price_uom: sn(fd, "public_price_uom"),
    conversions: conv,
  }, n(fd, "id") ?? undefined);
  for (const u of lines(fd, ["unit", "rate", "rate_uom"]).filter((l) => l.unit)) {
    const rate = u.rate ? numIn(u.rate, "দর") : null;
    await db.query("insert into unit_products(unit_id, product_id, sale_rate, sale_uom) values ($1,$2,$3,$4) on conflict (unit_id, product_id) do update set sale_rate=excluded.sale_rate, sale_uom=excluded.sale_uom", [Number(u.unit), id, rate, u.rate_uom || null]);
  }
  return `/erp/products/${id}`;
});

export const categoryAction = staffAction(async (a, fd, db) => {
  if (!s(fd, "name_bn")) throw new ValidationError("নাম দিন");
  if (a.role !== "owner" && a.role !== "unit_manager") throw new ValidationError("অনুমতি নেই");
  await db.query("insert into categories(name_bn, sort) values ($1, $2) on conflict do nothing", [s(fd, "name_bn"), n(fd, "sort") ?? 0]);
});

// ───── Purchasing ─────
export const supplierAction = staffAction(async (a, fd, db) => {
  const r = await createSupplier(db, a, { name: s(fd, "name"), phone: sn(fd, "phone"), address: sn(fd, "address"), notes: sn(fd, "notes") });
  return `/erp/suppliers/${r.id}`;
});
export const supplierRateAction = staffAction(async (a, fd, db) => {
  await addSupplierRate(db, a, { supplierId: Number(s(fd, "supplier_id")), productId: Number(s(fd, "product_id")), uom: s(fd, "uom"), rate: dec(fd, "rate", "দর") ?? "0", effectiveDate: sn(fd, "effective_date"), notes: sn(fd, "notes") });
});
export const poAction = staffAction(async (a, fd, db) => {
  const ls = lines(fd, ["product", "uom", "qty", "rate"]).filter((l) => l.product && l.qty).map((l) => ({ productId: Number(l.product), uom: l.uom, qty: numIn(l.qty, "পরিমাণ"), rate: numIn(l.rate, "দর") || "0" }));
  const po = await createPurchaseOrder(db, a, { supplierId: Number(s(fd, "supplier_id")), unitId: Number(s(fd, "unit_id")), expectedDate: sn(fd, "expected_date"), notes: sn(fd, "notes"), lines: ls });
  return `/erp/purchases/${po.id}`;
});
export const receiveAction = staffAction(async (a, fd, db) => {
  const ls = lines(fd, ["id", "qty"]).filter((l) => l.qty).map((l) => ({ poLineId: Number(l.id), qty: numIn(l.qty, "পরিমাণ") }));
  const g = await receiveGoods(db, a, Number(s(fd, "po_id")), { lines: ls, receiptDate: sn(fd, "receipt_date"), vehicleNote: sn(fd, "vehicle_note") });
  return { message: `মাল গ্রহণ ${g.grn_no} পোস্ট হয়েছে` };
});
export const billAction = staffAction(async (a, fd, db) => {
  const gl = lines(fd, ["id", "qty", "rate"]).filter((l) => l.qty).map((l) => ({ grnLineId: Number(l.id), qtyBase: numIn(l.qty, "পরিমাণ"), rate: numIn(l.rate, "দর") }));
  const charges = s(fd, "charge_amount") ? [{ description: s(fd, "charge_desc") || "অন্যান্য চার্জ", amount: dec(fd, "charge_amount")! }] : [];
  const b = await createSupplierBill(db, a, { supplierId: Number(s(fd, "supplier_id")), unitId: Number(s(fd, "unit_id")), supplierRef: sn(fd, "supplier_ref"), billDate: sn(fd, "bill_date"), dueDate: sn(fd, "due_date"), grnLines: gl, charges });
  return { message: `বিল ${b.bill_no} — মোট ৳${b.total}` };
});
export const supplierPaymentAction = staffAction(async (a, fd, db) => {
  const apply = s(fd, "apply_bill_id") && dec(fd, "apply_amount") ? [{ billId: Number(s(fd, "apply_bill_id")), amount: dec(fd, "apply_amount")! }] : [];
  const r = await createSupplierPayment(db, a, { supplierId: Number(s(fd, "supplier_id")), unitId: Number(s(fd, "unit_id")), amount: dec(fd, "amount", "টাকা") ?? "0", accountId: Number(s(fd, "account_id")), reference: sn(fd, "reference"), paymentDate: sn(fd, "payment_date"), idempotencyKey: sn(fd, "idempotency_key"), applyTo: apply });
  return { message: r.duplicate ? "এই পেমেন্ট আগেই রেকর্ড হয়েছে" : `পরিশোধ ${r.payment.payment_no} রেকর্ড হয়েছে` };
});
export const billAllocateAction = staffAction(async (a, fd, db) => {
  await allocateToBill(db, a, { sourceType: s(fd, "source_type") as any, sourceId: Number(s(fd, "source_id")), billId: Number(s(fd, "bill_id")), amount: dec(fd, "amount", "টাকা") ?? "0" });
});
export const supplierAdjAction = staffAction(async (a, fd, db) => {
  await createSupplierAdjustment(db, a, { supplierId: Number(s(fd, "supplier_id")), unitId: Number(s(fd, "unit_id")), txnType: s(fd, "txn_type"), amount: dec(fd, "amount", "টাকা") ?? "0", description: sn(fd, "description"), referenceDoc: sn(fd, "reference_doc") });
});
export const purchaseReturnAction = staffAction(async (a, fd, db) => {
  const r = await createPurchaseReturn(db, a, { supplierId: Number(s(fd, "supplier_id")), unitId: Number(s(fd, "unit_id")), reason: s(fd, "reason"), lines: [{ productId: Number(s(fd, "product_id")), qtyBase: dec(fd, "qty", "পরিমাণ") ?? "0", rate: dec(fd, "rate", "দর") ?? "0" }] });
  return { message: `ক্রয় ফেরত ${r.return_no}: ডেবিট নোট ৳${r.total}` };
});

// ───── Stock ─────
export const transferAction = staffAction(async (a, fd, db) => {
  const ls = lines(fd, ["product", "qty"]).filter((l) => l.product && l.qty).map((l) => ({ productId: Number(l.product), qtyBase: numIn(l.qty, "পরিমাণ") }));
  const t = await createTransfer(db, a, { fromWarehouseId: Number(s(fd, "from")), toWarehouseId: Number(s(fd, "to")), tripId: n(fd, "trip_id"), notes: sn(fd, "notes"), lines: ls });
  return `/erp/transfers/${t.id}`;
});
export const dispatchTransferAction = staffAction(async (a, fd, db) => {
  const r = await dispatchTransfer(db, a, Number(s(fd, "transfer_id")));
  return { message: r.alreadyDispatched ? "আগেই প্রেরণ করা হয়েছে" : "প্রেরণ হয়েছে — মাল এখন পথে" };
});
export const receiveTransferAction = staffAction(async (a, fd, db) => {
  const ls = lines(fd, ["id", "qty"]).filter((l) => l.qty).map((l) => ({ lineId: Number(l.id), qtyBase: numIn(l.qty, "পরিমাণ") }));
  const r = await receiveTransfer(db, a, Number(s(fd, "transfer_id")), { lines: ls, idempotencyKey: sn(fd, "idempotency_key") });
  return { message: r.duplicate ? "এই গ্রহণ আগেই রেকর্ড হয়েছে" : "গ্রহণ রেকর্ড হয়েছে" };
});
export const adjustmentAction = staffAction(async (a, fd, db) => {
  const kind = s(fd, "kind") as "damage" | "count";
  const ls = lines(fd, ["product", "qty"]).filter((l) => l.product && l.qty !== "").map((l) => kind === "damage" ? { productId: Number(l.product), qtyBase: numIn(l.qty, "পরিমাণ") } : { productId: Number(l.product), countedBase: numIn(l.qty, "গণনা") });
  const adj = await createAdjustment(db, a, { warehouseId: Number(s(fd, "warehouse_id")), kind, reason: s(fd, "reason"), lines: ls });
  return `/erp/stock/adjustments/${adj.id}`;
});
export const approveAdjustmentAction = staffAction(async (a, fd, db) => {
  const r = await approveAdjustment(db, a, Number(s(fd, "id")));
  return { message: r.alreadyPosted ? "আগেই পোস্ট হয়েছে" : "অনুমোদিত ও পোস্ট হয়েছে" };
});

// ───── Fleet ─────
export const vehicleAction = staffAction(async (a, fd, db) => { await createVehicle(db, a, { regNo: s(fd, "reg_no"), name: s(fd, "name"), kind: sn(fd, "kind") ?? undefined, unitId: n(fd, "unit_id") }); });
export const driverAction = staffAction(async (a, fd, db) => { await createDriver(db, a, { name: s(fd, "name"), phone: sn(fd, "phone") }); });
export const tripAction = staffAction(async (a, fd, db) => {
  const t = await createTrip(db, a, { vehicleId: Number(s(fd, "vehicle_id")), driverId: n(fd, "driver_id"), unitId: Number(s(fd, "unit_id")), tripDate: sn(fd, "trip_date"), notes: sn(fd, "notes") });
  return `/erp/fleet/trips/${t.id}`;
});
export const tripExpenseAction = staffAction(async (a, fd, db) => {
  await addTripExpense(db, a, { tripId: Number(s(fd, "trip_id")), type: s(fd, "type"), amount: dec(fd, "amount", "টাকা") ?? "0", paidAccountId: Number(s(fd, "account_id")), date: sn(fd, "date"), note: sn(fd, "note") });
});
export const closeTripAction = staffAction(async (a, fd, db) => { await closeTrip(db, a, Number(s(fd, "trip_id"))); });

// ───── Imports ─────
export const importUploadAction = staffAction(async (a, fd, db) => {
  const file = fd.get("file") as File | null;
  if (!file || !file.size) throw new ValidationError("ফাইল নির্বাচন করুন");
  if (file.size > 5 * 1024 * 1024) throw new ValidationError("ফাইল ৫ MB-এর বেশি");
  let mapping: Record<string, string> = {};
  if (s(fd, "mapping")) { try { mapping = JSON.parse(s(fd, "mapping")); } catch { throw new ValidationError("Mapping JSON সঠিক নয়"); } }
  const b = await createImportBatch(db, a, s(fd, "kind") as ImportKind, file.name, Buffer.from(await file.arrayBuffer()), mapping);
  return `/erp/imports/${b.id}`;
});
export const importApproveAction = staffAction(async (a, fd, db) => {
  await approveImportBatch(db, a, Number(s(fd, "id")), { totalQty: dec(fd, "total_qty") ?? undefined, totalValue: dec(fd, "total_value") ?? undefined, totalAmount: dec(fd, "total_amount") ?? undefined });
  return { message: "অনুমোদিত — এখন পোস্ট করুন" };
});
export const importPostAction = staffAction(async (a, fd, db) => {
  const r = await postImportBatch(db, a, Number(s(fd, "id")));
  return { message: r.alreadyPosted ? "আগেই পোস্ট হয়েছে" : `${r.created}টি সারি পোস্ট হয়েছে` };
});
export const importRejectAction = staffAction(async (a, fd, db) => { await rejectImportBatch(db, a, Number(s(fd, "id"))); });
export const importRowAction = staffAction(async (a, fd, db) => { await setRowAction(db, a, Number(s(fd, "batch_id")), Number(s(fd, "row_id")), s(fd, "action") as any); });

// ───── Users ─────
export const userAction = staffAction(async (a, fd, db) => {
  const unitIds = fd.getAll("units").map(Number);
  const id = n(fd, "id");
  if (id) await updateUser(db, a, id, { role: (sn(fd, "role") as Role) ?? undefined, unitIds, active: fd.get("active") === "on", password: sn(fd, "password") });
  else await createUser(db, a, { username: s(fd, "username"), fullName: s(fd, "full_name"), password: s(fd, "password"), role: s(fd, "role") as Role, unitIds, phone: sn(fd, "phone") });
});
