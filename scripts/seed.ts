/**
 * Demo data for local development / staging walkthroughs. Marks the database with demo_data=true,
 * which the owner dashboard shows as a red warning. Never run against production.
 *
 *   npm run db:reset && npm run db:seed
 */
import { loadEnv } from "./env";
loadEnv();

import { closePool, getPool, one, tx } from "../src/lib/db";
import { createUser } from "../src/services/users";
import { loadActor } from "../src/services/auth";
import { upsertProduct } from "../src/services/catalog";
import { postOpeningStock, postOpeningCash, postOpeningCustomerBalance, postOpeningSupplierBalance } from "../src/services/opening";
import { createCustomer } from "../src/services/customers";
import { createSupplier, addSupplierRate, createPurchaseOrder, receiveGoods, getPurchaseOrder } from "../src/services/purchasing";
import { createVehicle, createDriver, createTrip, createChallan, postChallan, addTripExpense } from "../src/services/delivery";
import { createPublicOrder, createStaffOrder, updateOrder, createQuotation, recordQuoteAcceptance, confirmOrder, getOrderDetail } from "../src/services/orders";
import { createInvoice, createReceipt, allocateToInvoice } from "../src/services/billing";

const DEMO_PASSWORD = process.env.DEMO_PASSWORD ?? "demo-pass-2026";

async function main() {
  const url = process.env.DATABASE_URL ?? "";
  if (/prod/i.test(url) || process.env.NODE_ENV === "production") throw new Error("refusing to seed demo data into production");
  const db = getPool();
  const existing = await one(db, "select count(*)::int n from users");
  if (existing.n > 0) throw new Error("database already has users — run `npm run db:reset` first (dev only)");

  // ── users
  const mk = (username: string, fullName: string, role: any, unitIds: number[]) => tx((c) => createUser(c, null, { username, fullName, password: DEMO_PASSWORD, role, unitIds }));
  const ids = {
    owner: await mk("owner", "মালিক (ডেমো)", "owner", []),
    manager1: await mk("manager1", "ম্যানেজার এমবিএম১", "unit_manager", [1]),
    sales2: await mk("sales2", "বিক্রয় এমবিএম২", "sales", [2]),
    store2: await mk("store2", "স্টোর এমবিএম২", "store", [2]),
    accounts: await mk("accounts", "হিসাবরক্ষক (সব ইউনিট)", "accounts", [1, 2, 3, 4]),
    sales3: await mk("sales3", "বিক্রয় দোকান ১", "sales", [3]),
    store3: await mk("store3", "স্টোর দোকান ১", "store", [3]),
    sales4: await mk("sales4", "বিক্রয় দোকান ২", "sales", [4]),
    delivery: await mk("driverdesk", "ডেলিভারি ডেস্ক", "delivery", [1, 2, 3, 4]),
  };
  const A = async (id: number) => (await loadActor(db, id))!;
  const owner = await A(ids.owner), sales2 = await A(ids.sales2), store2 = await A(ids.store2), acc = await A(ids.accounts);
  const sales3 = await A(ids.sales3), store3 = await A(ids.store3), delivery = await A(ids.delivery), manager1 = await A(ids.manager1);

  // ── catalog
  const cat = async (name: string, sort: number) => (await one(db, "insert into categories(name_bn, sort) values ($1,$2) returning id", [name, sort])).id;
  const brand = async (name: string) => (await one(db, "insert into brands(name) values ($1) returning id", [name])).id;
  const C = { brick: await cat("ইট", 1), khoa: await cat("ইটের খোয়া", 2), sand: await cat("বালু", 3), stone: await cat("পাথর", 4), rod: await cat("রড", 5), cement: await cat("সিমেন্ট", 6), block: await cat("কংক্রিট ব্লক", 7) };
  const B = { bsrm: await brand("BSRM"), asha: await brand("আশা সিমেন্ট"), mbm: await brand("মজুমদার") };
  const P: Record<string, number> = {};
  const prod = async (key: string, p: any) => { P[key] = await tx((c) => upsertProduct(c, owner, p)); };
  await prod("brick1", { sku: "BRK-1", name_bn: "১ নম্বর ইট", category_id: C.brick, brand_id: B.mbm, grade: "১ নম্বর", size: '9.5"×4.5"×2.75"', base_uom: "pcs", description: "নিজস্ব ভাটার পোড়া ইট", show_price: true, public_price: "12", public_price_uom: "pcs" });
  await prod("brick2", { sku: "BRK-2", name_bn: "২ নম্বর ইট", category_id: C.brick, brand_id: B.mbm, grade: "২ নম্বর", base_uom: "pcs" });
  await prod("picket", { sku: "BRK-PK", name_bn: "পিকেট ইট", category_id: C.brick, brand_id: B.mbm, grade: "পিকেট", base_uom: "pcs" });
  await prod("khoa", { sku: "KHOA-1", name_bn: "ইটের খোয়া ¾\"", category_id: C.khoa, size: '¾"', base_uom: "cft" });
  await prod("sylhet", { sku: "SAND-SY", name_bn: "সিলেট বালু (মোটা)", category_id: C.sand, grade: "FM 2.5+", base_uom: "cft" });
  await prod("local", { sku: "SAND-LO", name_bn: "লোকাল বালু (ভরাট)", category_id: C.sand, base_uom: "cft", show_price: true, public_price: "18", public_price_uom: "cft" });
  await prod("stone", { sku: "STN-34", name_bn: "পাথর ¾\" (বোল্ডার ভাঙা)", category_id: C.stone, size: '¾"', base_uom: "cft" });
  for (const mm of ["10", "12", "16"]) await prod(`rod${mm}`, { sku: `ROD-${mm}`, name_bn: `BSRM রড ${mm}মিমি`, category_id: C.rod, brand_id: B.bsrm, grade: "500W", size: `${mm}mm`, base_uom: "kg", conversions: [{ uom: "ton", factor: "1000" }] });
  await prod("cement", { sku: "CEM-ASHA", name_bn: "আশা সিমেন্ট (PCC)", category_id: C.cement, brand_id: B.asha, size: "৫০ কেজি", base_uom: "bag", conversions: [] });
  await prod("block", { sku: "BLK-4", name_bn: "কংক্রিট ব্লক ৪\"", category_id: C.block, size: '16"×8"×4"', base_uom: "pcs" });
  const rate = (unit: number, key: string, r: string, uom: string) => db.query("insert into unit_products(unit_id, product_id, sale_rate, sale_uom) values ($1,$2,$3,$4)", [unit, P[key], r, uom]);
  for (const [u, k, r, m] of [[1, "brick1", "12", "pcs"], [2, "brick1", "11.5", "pcs"], [2, "brick2", "9.5", "pcs"], [2, "picket", "7", "pcs"], [1, "khoa", "95", "cft"], [1, "sylhet", "55", "cft"], [1, "local", "18", "cft"], [1, "stone", "210", "cft"],
    [3, "rod10", "98", "kg"], [3, "rod12", "97", "kg"], [3, "rod16", "96.5", "kg"], [4, "rod10", "98", "kg"], [4, "rod12", "97", "kg"], [3, "cement", "560", "bag"], [4, "cement", "555", "bag"], [3, "block", "55", "pcs"]] as const) await rate(u, k, r, m);

  // ── opening balances (demo)
  const wh = async (unit: number) => (await one(db, "select id from warehouses where unit_id=$1 order by id limit 1", [unit])).id;
  const os = (unit: number, key: string, q: string, c: string) => wh(unit).then((w) => tx((x) => postOpeningStock(x, owner, { warehouseId: w, productId: P[key], qtyBase: q, unitCost: c, ref: `seed-${unit}-${key}` })));
  await os(2, "brick1", "60000", "8.50"); await os(2, "brick2", "25000", "6.80"); await os(2, "picket", "15000", "4.50"); await os(1, "brick1", "8000", "10.20");
  await os(1, "khoa", "4000", "72"); await os(1, "sylhet", "12000", "42"); await os(1, "local", "20000", "11"); await os(1, "stone", "6000", "175");
  await os(3, "rod10", "8000", "92.5"); await os(3, "rod12", "12000", "91.8"); await os(3, "rod16", "6000", "91"); await os(3, "cement", "900", "515"); await os(3, "block", "1200", "41");
  await os(4, "rod10", "3000", "92.7"); await os(4, "rod12", "4000", "92"); await os(4, "cement", "600", "516");
  const cash = (await one(db, "select id from accounts where system_key='cash'")).id;
  const bank = (await one(db, "select id from accounts where system_key='bank'")).id;
  for (const u of [1, 2, 3, 4]) await tx((x) => postOpeningCash(x, owner, { accountId: cash, unitId: u, amount: String(25000 + u * 5000), ref: `seed-cash-${u}` }));
  await tx((x) => postOpeningCash(x, owner, { accountId: bank, unitId: 3, amount: "350000", ref: "seed-bank-3" }));

  // ── parties
  const cust = async (name: string, phone: string, address: string, area: string, limit = "0", unit?: number) => tx((x) => createCustomer(x, owner, { name, phone, address, area, credit_limit: limit, home_unit_id: unit ?? null }));
  const rahim = await cust("রহিম কনস্ট্রাকশন", "01711223344", "হাজীগঞ্জ বাজার রোড", "হাজীগঞ্জ", "200000", 2);
  const karim = await cust("করিম ট্রেডার্স", "01822334455", "বলাখাল", "বলাখাল", "100000", 3);
  const salma = await cust("সালমা বেগম", "01933445566", "রামপুর, শাহরাস্তি", "শাহরাস্তি");
  await cust("জসিম উদ্দিন (ঠিকাদার)", "01644556677", "কচুয়া রোড", "কচুয়া", "150000", 1);
  await tx((x) => postOpeningCustomerBalance(x, owner, { customerId: karim.id, unitId: 3, amount: "45500", ref: "seed-c-karim" }));
  await tx((x) => postOpeningCustomerBalance(x, owner, { customerId: salma.id, unitId: 3, amount: "-5000", ref: "seed-c-salma" }));
  const bsrm = await tx((x) => createSupplier(x, owner, { name: "BSRM ডিলার, চাঁদপুর", phone: "01811000111", address: "চাঁদপুর সদর" }));
  const asha = await tx((x) => createSupplier(x, owner, { name: "আশা সিমেন্ট পরিবেশক", phone: "01811000222" }));
  const sandco = await tx((x) => createSupplier(x, owner, { name: "মেঘনা বালু সরবরাহ", phone: "01811000333" }));
  await tx((x) => postOpeningSupplierBalance(x, owner, { supplierId: bsrm.id, unitId: 3, amount: "380000", ref: "seed-s-bsrm" }));
  await tx((x) => addSupplierRate(x, acc, { supplierId: bsrm.id, productId: P.rod12, uom: "ton", rate: "91500", notes: "ডিসেম্বর দর" }));
  await tx((x) => addSupplierRate(x, acc, { supplierId: asha.id, productId: P.cement, uom: "bag", rate: "512" }));

  // ── fleet
  const v1 = await tx((x) => createVehicle(x, owner, { regNo: "চাঁদপুর-ট-১১-০০১২", name: "ট্রাক ১", kind: "ট্রাক", unitId: 2 }));
  const v2 = await tx((x) => createVehicle(x, owner, { regNo: "চাঁদপুর-ন-১১-০৩৪৫", name: "পিকআপ ১", kind: "পিকআপ", unitId: 3 }));
  const d1 = await tx((x) => createDriver(x, owner, { name: "মোঃ আলমগীর", phone: "01700000001" }));
  const d2 = await tx((x) => createDriver(x, owner, { name: "মোঃ সোহেল", phone: "01700000002" }));

  // ── purchasing: a partly received PO at MBM3
  const po = await tx((x) => createPurchaseOrder(x, owner, { supplierId: bsrm.id, unitId: 3, lines: [{ productId: P.rod12, uom: "ton", qty: "5", rate: "91500" }, { productId: P.rod10, uom: "ton", qty: "3", rate: "92000" }] }));
  const pod = await getPurchaseOrder(db, owner, po.id);
  await tx((x) => receiveGoods(x, store3, po.id, { lines: [{ poLineId: pod.lines[0].id, qty: "3" }], vehicleNote: "BSRM ট্রাক" }));
  await tx((x) => createPurchaseOrder(x, owner, { supplierId: sandco.id, unitId: 1, lines: [{ productId: P.sylhet, uom: "cft", qty: "3000", rate: "40" }] }));

  // ── orders in various states
  // 1) the acceptance-flow brick order (website → quote → confirm → two challans, invoice, advance applied)
  const adv = await tx((x) => createReceipt(x, acc, { customerId: rahim.id, unitId: 2, amount: "20000", accountId: cash, note: "আগাম জমা", idempotencyKey: "seed-adv-rahim" }));
  const web = await tx((x) => createPublicOrder(x, { name: "রহিম কনস্ট্রাকশন", phone: "০১৭১১২২৩৩৪৪", address: "হাজীগঞ্জ বাজার রোড, প্লট ১২", preferredDate: null, note: "সকালে দিলে ভালো", phoneIsWhatsapp: true, lines: [{ productId: P.brick1, uom: "pcs", qty: "2000" }] }, "seed"));
  await tx((x) => updateOrder(x, sales2, web.orderId, { unitId: 2, contactNote: "ফোনে কথা হয়েছে; দর জানানো হলো" }));
  let od = await getOrderDetail(db, sales2, web.orderId);
  const qt = await tx((x) => createQuotation(x, sales2, web.orderId, { lines: [{ orderLineId: od.lines[0].id, rate: "12" }], transportCharge: "2000", deliveryEstimate: "২ দিনের মধ্যে" }));
  await tx((x) => recordQuoteAcceptance(x, sales2, qt.id, "phone", "রাজি"));
  await tx((x) => confirmOrder(x, sales2, web.orderId));
  const trip = await tx((x) => createTrip(x, delivery, { vehicleId: v1.id, driverId: d1.id, unitId: 2 }));
  const c1 = await tx((x) => createChallan(x, sales2, web.orderId, { lines: [{ orderLineId: od.lines[0].id, qty: "1200" }], tripId: trip.id }));
  await tx((x) => postChallan(x, store2, c1.id));
  await tx((x) => addTripExpense(x, delivery, { tripId: trip.id, type: "fuel", amount: "1500", paidAccountId: cash }));
  await tx((x) => addTripExpense(x, delivery, { tripId: trip.id, type: "labor", amount: "800", paidAccountId: cash, note: "লোড-আনলোড" }));
  const inv = await tx((x) => createInvoice(x, acc, web.orderId));
  await tx((x) => allocateToInvoice(x, acc, { sourceType: "receipt", sourceId: adv.receipt.id, invoiceId: inv.id, amount: "10000" }));

  // 2) a fresh website request with no unit yet
  await tx((x) => createPublicOrder(x, { name: "আনোয়ার হোসেন", phone: "01556677889", address: "টোরাগড়, হাজীগঞ্জ", note: "দাম জানাবেন", phoneIsWhatsapp: false, whatsappPhone: "01812345678", lines: [{ productId: P.sylhet, uom: "cft", qty: "500" }, { productId: P.stone, uom: "cft", qty: "300" }] }, "seed"));
  // 3) phone order at MBM3, quoted and waiting, follow-up due
  const ph = await tx((x) => createStaffOrder(x, sales3, { source: "phone", unitId: 3, customerId: karim.id, nextFollowupAt: new Date(Date.now() - 3600e3).toISOString(), lines: [{ productId: P.rod12, uom: "ton", qty: "1.5" }, { productId: P.cement, uom: "bag", qty: "100" }] }));
  od = await getOrderDetail(db, sales3, ph.orderId);
  await tx((x) => createQuotation(x, sales3, ph.orderId, { lines: [{ orderLineId: od.lines[0].id, rate: "97000" }, { orderLineId: od.lines[1].id, rate: "555" }], transportCharge: "1200" }));
  // 4) counter sale at MBM3, delivered and paid
  const ct = await tx((x) => createStaffOrder(x, sales3, { source: "counter", unitId: 3, customerId: salma.id, lines: [{ productId: P.cement, uom: "bag", qty: "20" }] }));
  od = await getOrderDetail(db, sales3, ct.orderId);
  const q4 = await tx((x) => createQuotation(x, sales3, ct.orderId, { lines: [{ orderLineId: od.lines[0].id, rate: "560" }] }));
  await tx((x) => recordQuoteAcceptance(x, sales3, q4.id, "counter"));
  await tx((x) => confirmOrder(x, sales3, ct.orderId));
  const t2 = await tx((x) => createTrip(x, delivery, { vehicleId: v2.id, driverId: d2.id, unitId: 3 }));
  const c4 = await tx((x) => createChallan(x, sales3, ct.orderId, { lines: [{ orderLineId: od.lines[0].id, qty: "20" }], tripId: t2.id, freightCharge: "500" }));
  await tx((x) => postChallan(x, store3, c4.id));
  const inv4 = await tx((x) => createInvoice(x, acc, ct.orderId));
  const openAdv = await one(db, "select id from customer_receipts where customer_id=$1 and receipt_no like 'OPEN-A-%'", [salma.id]);
  await tx((x) => allocateToInvoice(x, acc, { sourceType: "receipt", sourceId: openAdv.id, invoiceId: inv4.id, amount: "5000" }));
  await tx((x) => createReceipt(x, acc, { customerId: salma.id, unitId: 3, amount: "6700", accountId: cash, idempotencyKey: "seed-salma-pay", applyTo: [{ invoiceId: inv4.id, amount: "6700" }] }));
  // 5) WhatsApp request at MBM1 (no quote yet)
  await tx((x) => createStaffOrder(x, manager1, { source: "whatsapp", unitId: 1, contactName: "জসিম উদ্দিন", contactPhone: "01644556677", deliveryAddress: "কচুয়া রোড", lines: [{ productId: P.khoa, uom: "cft", qty: "400" }] }));

  await db.query("insert into app_settings(key, value) values ('demo_data', 'true') on conflict (key) do update set value='true'");
  console.log("Demo data loaded. Logins (password for all: %s):", DEMO_PASSWORD);
  console.log("  owner, manager1 (MBM1), sales2/store2 (MBM2), sales3/store3 (MBM3), sales4 (MBM4), accounts (all), driverdesk (delivery)");
}

main().then(() => closePool()).catch(async (e) => { console.error(e); await closePool(); process.exit(1); });
