import { Db, maybeOne, one, q } from "@/lib/db";
import { D, money, qty, sum } from "@/lib/num";
import { Actor, requirePerm, requireUnit, unitScope } from "@/lib/permissions";
import { AppError, NotFoundError, ValidationError } from "@/lib/errors";
import { nextDocNo } from "@/lib/numbering";
import { audit } from "@/lib/audit";
import { stockOut } from "./inventory";
import { postJournal } from "./ledger";
import { loadOrderForActor, orderEvent, refreshOrderDeliveryStatus } from "./orders";

export interface ChallanInput {
  lines: { orderLineId: number; qty: string }[]; // qty in the order line's unit
  tripId?: number | null; vehicleId?: number | null; driverId?: number | null;
  freightCharge?: string | null; deliveryAddress?: string | null; challanDate?: string | null; notes?: string | null;
}

export async function createChallan(db: Db, actor: Actor, orderId: number, input: ChallanInput) {
  const o = await loadOrderForActor(db, actor, orderId, "challan.create", true);
  requireUnit(actor, "challan.create", o.unit_id);
  if (o.status !== "confirmed") throw new AppError("শুধু নিশ্চিত অর্ডারের চালান তৈরি করা যায়");
  const lines = input.lines.filter((l) => l.qty && D(l.qty).gt(0));
  if (!lines.length) throw new ValidationError("চালানে অন্তত একটি আইটেমের পরিমাণ দিন");
  const olMap = new Map((await q(db, "select * from order_lines where order_id=$1", [orderId])).map((l) => [l.id, l]));
  // draft challans also count against what remains, so two drafts cannot over-ship
  const pending = new Map((await q(db,
    `select cl.order_line_id, sum(cl.qty_base) as q from challan_lines cl join challans c on c.id=cl.challan_id
      where c.order_id=$1 and c.status='draft' group by cl.order_line_id`, [orderId])).map((r) => [r.order_line_id, D(r.q)]));
  let warehouseId: number | null = null;
  const prepared = [];
  for (const l of lines) {
    const ol = olMap.get(Number(l.orderLineId));
    if (!ol) throw new ValidationError("অর্ডার লাইন পাওয়া যায়নি");
    const qb = D(l.qty).mul(ol.factor);
    const remaining = D(ol.qty_base).minus(ol.delivered_base).minus(pending.get(ol.id) ?? 0);
    if (qb.gt(remaining)) throw new ValidationError(`অবশিষ্ট পরিমাণের (${remaining.div(ol.factor).toString()}) চেয়ে বেশি পাঠানো যাবে না`);
    if (warehouseId && ol.warehouse_id !== warehouseId) throw new ValidationError("একটি চালানে একটি গুদাম");
    warehouseId = ol.warehouse_id;
    prepared.push({ ol, qty: qty(l.qty), qtyBase: qty(qb) });
  }
  let vehicleId = input.vehicleId ?? null, driverId = input.driverId ?? null;
  if (input.tripId) {
    const t = await maybeOne(db, "select * from trips where id=$1", [input.tripId]);
    if (!t) throw new NotFoundError("ট্রিপ পাওয়া যায়নি");
    if (t.status !== "open") throw new AppError("ট্রিপ বন্ধ হয়ে গেছে");
    vehicleId = vehicleId ?? t.vehicle_id; driverId = driverId ?? t.driver_id;
  }
  // default freight: share of quoted transport charge proportional to quantity shipped
  let freight = input.freightCharge;
  if (freight == null || freight === "") {
    const qt = o.accepted_quotation_id ? await maybeOne(db, "select transport_charge from quotations where id=$1", [o.accepted_quotation_id]) : null;
    const totalBase = sum([...olMap.values()].map((l) => l.qty_base));
    const shipBase = sum(prepared.map((p) => p.qtyBase));
    freight = qt && totalBase.gt(0) ? money(D(qt.transport_charge).mul(shipBase).div(totalBase)) : "0";
  }
  const no = await nextDocNo(db, "DC");
  const c = await one(db,
    `insert into challans(challan_no, order_id, unit_id, warehouse_id, trip_id, vehicle_id, driver_id, challan_date, delivery_address, freight_charge, notes, created_by)
     values ($1,$2,$3,$4,$5,$6,$7,coalesce($8::date,current_date),$9,$10,$11,$12) returning *`,
    [no, orderId, o.unit_id, warehouseId, input.tripId ?? null, vehicleId, driverId, input.challanDate || null,
     input.deliveryAddress ?? o.delivery_address, money(freight), input.notes ?? null, actor.id]);
  for (const p of prepared) {
    await db.query("insert into challan_lines(challan_id, order_line_id, product_id, uom, qty, qty_base) values ($1,$2,$3,$4,$5,$6)",
      [c.id, p.ol.id, p.ol.product_id, p.ol.uom, p.qty, p.qtyBase]);
  }
  await orderEvent(db, orderId, actor.id, "challan", `চালান ${no} তৈরি (খসড়া)`);
  await audit(db, { userId: actor.id, action: "create", entity: "challan", entityId: c.id, unitId: o.unit_id, data: input });
  return c;
}

/**
 * Post a challan: stock leaves the warehouse (allocation consumed), COGS is booked.
 * Idempotent — re-posting a posted challan changes nothing.
 */
export async function postChallan(db: Db, actor: Actor, challanId: number) {
  requirePerm(actor, "challan.post");
  const c = await maybeOne(db, "select * from challans where id=$1 for update", [challanId]);
  if (!c) throw new NotFoundError("চালান পাওয়া যায়নি");
  requireUnit(actor, "challan.post", c.unit_id);
  if (c.status === "posted") return { alreadyPosted: true };
  if (c.status !== "draft") throw new AppError("বাতিল চালান পোস্ট করা যায় না");
  await one(db, "select id from orders where id=$1 for update", [c.order_id]);
  const lines = await q(db, "select * from challan_lines where challan_id=$1 order by id", [challanId]);
  let totalCost = D(0);
  for (const l of lines) {
    const ol = await one(db, "select * from order_lines where id=$1 for update", [l.order_line_id]);
    const remaining = D(ol.qty_base).minus(ol.delivered_base);
    if (D(l.qty_base).gt(remaining)) throw new AppError("অর্ডারের অবশিষ্ট পরিমাণের চেয়ে বেশি পাঠানো যাবে না");
    const consume = D(ol.allocated_base).lt(l.qty_base) ? D(ol.allocated_base) : D(l.qty_base);
    const out = await stockOut(db, {
      warehouseId: c.warehouse_id, productId: l.product_id, qtyBase: l.qty_base, type: "sales_dispatch",
      consumeAllocated: qty(consume), docType: "challan", docId: c.id, docLineId: l.id, date: c.challan_date, userId: actor.id,
    });
    totalCost = totalCost.plus(out.value);
    await db.query("update challan_lines set unit_cost=$2 where id=$1", [l.id, out.unitCost]);
    await db.query("update order_lines set delivered_base = delivered_base + $2, allocated_base = allocated_base - $3 where id=$1",
      [ol.id, l.qty_base, qty(consume)]);
  }
  if (totalCost.gt(0)) {
    await postJournal(db, {
      date: c.challan_date, sourceType: "challan", sourceId: c.id, memo: `চালান ${c.challan_no} — বিক্রীত পণ্যের ব্যয়`, userId: actor.id,
      lines: [
        { key: "cogs", unitId: c.unit_id, debit: money(totalCost), tripId: c.trip_id },
        { key: "inventory", unitId: c.unit_id, credit: money(totalCost) },
      ],
    });
  }
  await db.query("update challans set status='posted', posted_at=now(), posted_by=$2 where id=$1", [challanId, actor.id]);
  const ds = await refreshOrderDeliveryStatus(db, c.order_id);
  await orderEvent(db, c.order_id, actor.id, "dispatch", `চালান ${c.challan_no} পোস্ট — মাল পাঠানো হয়েছে`, { deliveryStatus: ds });
  await audit(db, { userId: actor.id, action: "post", entity: "challan", entityId: challanId, unitId: c.unit_id });
  return { alreadyPosted: false, cost: money(totalCost) };
}

export async function cancelDraftChallan(db: Db, actor: Actor, challanId: number) {
  const c = await maybeOne(db, "select * from challans where id=$1 for update", [challanId]);
  if (!c) throw new NotFoundError();
  requireUnit(actor, "challan.create", c.unit_id);
  if (c.status !== "draft") throw new AppError("শুধু খসড়া চালান বাতিল করা যায়; পোস্ট করা চালানের জন্য ফেরত (return) ব্যবহার করুন");
  await db.query("update challans set status='cancelled' where id=$1", [challanId]);
  await orderEvent(db, c.order_id, actor.id, "challan", `খসড়া চালান ${c.challan_no} বাতিল`);
}

export async function getChallan(db: Db, actor: Actor, id: number) {
  const c = await maybeOne(db,
    `select c.*, o.order_no, o.contact_name, o.contact_phone, cu.name as customer_name, cu.phone as customer_phone, u.name_bn as unit_name, u.code as unit_code,
            w.name as warehouse_name, v.reg_no, d.name as driver_name, d.phone as driver_phone, t.trip_no
       from challans c join orders o on o.id=c.order_id left join customers cu on cu.id=o.customer_id join units u on u.id=c.unit_id
       join warehouses w on w.id=c.warehouse_id left join vehicles v on v.id=c.vehicle_id left join drivers d on d.id=c.driver_id left join trips t on t.id=c.trip_id
      where c.id=$1`, [id]);
  if (!c) throw new NotFoundError();
  requireUnit(actor, "order.view", c.unit_id);
  c.lines = await q(db,
    `select cl.*, p.name_bn, p.sku, um.name_bn as uom_name from challan_lines cl join products p on p.id=cl.product_id join uoms um on um.code=cl.uom where challan_id=$1 order by cl.id`, [id]);
  return c;
}

// ───────────── Fleet ─────────────

export async function listVehicles(db: Db) { return q(db, "select v.*, u.code as unit_code from vehicles v left join units u on u.id=v.unit_id order by reg_no"); }
export async function listDrivers(db: Db) { return q(db, "select * from drivers order by name"); }

export async function createVehicle(db: Db, actor: Actor, v: { regNo: string; name: string; kind?: string; unitId?: number | null }) {
  requirePerm(actor, "fleet.manage");
  if (!v.regNo?.trim()) throw new ValidationError("রেজিস্ট্রেশন নম্বর দিন");
  return one(db, "insert into vehicles(reg_no, name, kind, unit_id) values ($1,$2,$3,$4) returning *", [v.regNo.trim(), v.name || v.regNo, v.kind ?? null, v.unitId ?? null]);
}
export async function createDriver(db: Db, actor: Actor, d: { name: string; phone?: string | null }) {
  requirePerm(actor, "fleet.manage");
  if (!d.name?.trim()) throw new ValidationError("নাম দিন");
  return one(db, "insert into drivers(name, phone) values ($1,$2) returning *", [d.name.trim(), d.phone ?? null]);
}

export async function createTrip(db: Db, actor: Actor, t: { vehicleId: number; driverId?: number | null; unitId: number; tripDate?: string | null; notes?: string | null }) {
  requireUnit(actor, "fleet.manage", t.unitId);
  const no = await nextDocNo(db, "TR");
  const trip = await one(db,
    "insert into trips(trip_no, trip_date, vehicle_id, driver_id, unit_id, notes, created_by) values ($1, coalesce($2::date,current_date), $3,$4,$5,$6,$7) returning *",
    [no, t.tripDate || null, t.vehicleId, t.driverId ?? null, t.unitId, t.notes ?? null, actor.id]);
  await audit(db, { userId: actor.id, action: "create", entity: "trip", entityId: trip.id, unitId: t.unitId });
  return trip;
}

const EXPENSE_KEY: Record<string, string> = { fuel: "fleet_fuel", labor: "fleet_labor", toll: "fleet_toll", maintenance: "fleet_maintenance", other: "fleet_other" };

export async function addTripExpense(db: Db, actor: Actor, e: { tripId: number; type: string; amount: string; paidAccountId: number; date?: string | null; note?: string | null }) {
  const trip = await maybeOne(db, "select * from trips where id=$1 for update", [e.tripId]);
  if (!trip) throw new NotFoundError("ট্রিপ পাওয়া যায়নি");
  requireUnit(actor, "fleet.expense", trip.unit_id);
  if (!EXPENSE_KEY[e.type]) throw new ValidationError("খরচের ধরন সঠিক নয়");
  if (!D(e.amount).gt(0)) throw new ValidationError("টাকার পরিমাণ দিন");
  const acc = await maybeOne(db, "select * from accounts where id=$1 and is_cash_like", [e.paidAccountId]);
  if (!acc) throw new ValidationError("পরিশোধের হিসাব (নগদ/ব্যাংক) নির্বাচন করুন");
  const x = await one(db,
    "insert into trip_expenses(trip_id, expense_type, amount, paid_account_id, expense_date, note, created_by) values ($1,$2,$3,$4,coalesce($5::date,current_date),$6,$7) returning *",
    [e.tripId, e.type, money(e.amount), e.paidAccountId, e.date || null, e.note ?? null, actor.id]);
  await postJournal(db, {
    date: x.expense_date, sourceType: "trip_expense", sourceId: x.id, memo: `ট্রিপ ${trip.trip_no} — ${e.type}`, userId: actor.id,
    lines: [
      { key: EXPENSE_KEY[e.type], unitId: trip.unit_id, debit: x.amount, tripId: trip.id, memo: e.note },
      { accountId: acc.id, unitId: trip.unit_id, credit: x.amount, tripId: trip.id },
    ],
  });
  await audit(db, { userId: actor.id, action: "create", entity: "trip_expense", entityId: x.id, unitId: trip.unit_id, data: e });
  return x;
}

export async function closeTrip(db: Db, actor: Actor, tripId: number) {
  const trip = await maybeOne(db, "select * from trips where id=$1 for update", [tripId]);
  if (!trip) throw new NotFoundError();
  requireUnit(actor, "fleet.manage", trip.unit_id);
  await db.query("update trips set status='closed' where id=$1", [tripId]);
}

/** Trip P&L: freight charged on challans of the trip vs direct expenses. */
export async function tripReport(db: Db, actor: Actor, f: { from?: string; to?: string } = {}) {
  requirePerm(actor, "fleet.view");
  const scope = unitScope(actor);
  return q(db,
    `select t.id, t.trip_no, t.trip_date, t.status, u.code as unit_code, v.reg_no, d.name as driver_name,
            coalesce((select sum(freight_charge) from challans c where c.trip_id=t.id and c.status='posted'),0) as freight_income,
            coalesce((select count(*) from challans c where c.trip_id=t.id and c.status='posted'),0) as challans,
            coalesce((select sum(amount) from trip_expenses e where e.trip_id=t.id),0) as expenses,
            coalesce((select sum(amount) from trip_expenses e where e.trip_id=t.id and expense_type='fuel'),0) as fuel,
            coalesce((select sum(amount) from trip_expenses e where e.trip_id=t.id and expense_type='labor'),0) as labor
       from trips t join units u on u.id=t.unit_id join vehicles v on v.id=t.vehicle_id left join drivers d on d.id=t.driver_id
      where ($1::smallint[] is null or t.unit_id = any($1)) and ($2::date is null or t.trip_date >= $2) and ($3::date is null or t.trip_date <= $3)
      order by t.trip_date desc, t.id desc limit 300`, [scope, f.from || null, f.to || null]);
}

export async function getTrip(db: Db, actor: Actor, id: number) {
  const t = await maybeOne(db, `select t.*, v.reg_no, d.name as driver_name, u.code as unit_code from trips t join vehicles v on v.id=t.vehicle_id left join drivers d on d.id=t.driver_id join units u on u.id=t.unit_id where t.id=$1`, [id]);
  if (!t) throw new NotFoundError();
  requireUnit(actor, "fleet.view", t.unit_id);
  t.challans = await q(db, "select c.*, o.order_no from challans c join orders o on o.id=c.order_id where trip_id=$1 order by c.id", [id]);
  t.expenses = await q(db, "select e.*, a.name_bn as account_name from trip_expenses e join accounts a on a.id=e.paid_account_id where trip_id=$1 order by e.id", [id]);
  t.transfers = await q(db, "select * from stock_transfers where trip_id=$1", [id]);
  return t;
}
