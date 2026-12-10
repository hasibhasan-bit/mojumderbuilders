import { getPool, one, tx } from "@/lib/db";
import { createUser } from "@/services/users";
import { loadActor } from "@/services/auth";
import { Actor } from "@/lib/permissions";
import { upsertProduct } from "@/services/catalog";
import { postOpeningStock } from "@/services/opening";
import { createCustomer } from "@/services/customers";

let counter = 0;
export const uniq = (p: string) => `${p}${Date.now().toString(36)}${++counter}`;

export async function makeActor(role: Actor["role"], unitIds: number[]): Promise<Actor> {
  const id = await tx((c) => createUser(c, null, { username: uniq(role).slice(0, 30), fullName: `Test ${role}`, password: "test-password-123", role, unitIds }));
  return (await loadActor(getPool(), id))!;
}

export async function brickProduct(owner: Actor) {
  const cat = await one(getPool(), "insert into categories(name_bn) values ($1) returning id", [uniq("ইট")]);
  return tx((c) => upsertProduct(c, owner, {
    sku: uniq("BRK"), name_bn: "১ নম্বর ইট", category_id: cat.id, base_uom: "pcs", is_public: true,
    conversions: [],
  }));
}

export async function warehouseOf(unitId: number): Promise<number> {
  return (await one(getPool(), "select id from warehouses where unit_id=$1 order by id limit 1", [unitId])).id;
}

export async function openingStock(owner: Actor, unitId: number, productId: number, qtyBase: string, unitCost: string) {
  const wh = await warehouseOf(unitId);
  await tx((c) => postOpeningStock(c, owner, { warehouseId: wh, productId, qtyBase, unitCost, ref: uniq("os") }));
  return wh;
}

export async function balance(warehouseId: number, productId: number) {
  return one(getPool(), "select on_hand, allocated, on_hand - allocated as available, stock_value, avg_cost from stock_balances where warehouse_id=$1 and product_id=$2", [warehouseId, productId]);
}

export async function newCustomer(owner: Actor, phone: string) {
  return tx((c) => createCustomer(c, owner, { name: "রহিম মিয়া", phone, address: "হাজীগঞ্জ বাজার" }));
}

export async function cashAccountId() {
  return (await one(getPool(), "select id from accounts where system_key='cash'")).id as number;
}

export async function trialBalanceOk(): Promise<boolean> {
  const r = await one(getPool(), "select sum(debit) d, sum(credit) c from journal_lines");
  return r.d === r.c;
}

export async function accountBalance(key: string, unitId?: number, customerId?: number) {
  const r = await one(getPool(),
    `select coalesce(sum(debit - credit),0) as bal from journal_lines jl join accounts a on a.id=jl.account_id
      where a.system_key=$1 and ($2::smallint is null or jl.unit_id=$2) and ($3::int is null or jl.customer_id=$3)`, [key, unitId ?? null, customerId ?? null]);
  return r.bal as string;
}
