import { ForbiddenError } from "./errors";

export type Role = "owner" | "unit_manager" | "accounts" | "sales" | "store" | "delivery";

export const ROLE_LABELS: Record<Role, string> = {
  owner: "মালিক / অ্যাডমিন",
  unit_manager: "ইউনিট ম্যানেজার",
  accounts: "হিসাবরক্ষক",
  sales: "বিক্রয়কর্মী",
  store: "স্টোর",
  delivery: "ডেলিভারি",
};

export const PERMS = [
  "order.view", "order.edit", "order.assign_unit", "order.quote", "order.confirm", "order.cancel",
  "customer.view", "customer.edit",
  "catalog.manage",
  "stock.view", "stock.adjust", "stock.adjust.approve", "stock.transfer.send", "stock.transfer.receive",
  "challan.create", "challan.post",
  "invoice.create", "receipt.create", "receipt.allocate", "sales_return.create",
  "purchase.view", "purchase.order", "purchase.receive", "purchase.bill", "supplier.pay", "supplier.edit",
  "fleet.view", "fleet.manage", "fleet.expense",
  "ledger.view", "report.view", "dashboard.owner",
  "import.manage", "import.approve",
  "user.manage", "audit.view",
] as const;
export type Perm = (typeof PERMS)[number];

const ALL = new Set<Perm>(PERMS);

const MATRIX: Record<Role, Set<Perm>> = {
  owner: ALL,
  unit_manager: new Set<Perm>(PERMS.filter((p) => !["user.manage", "import.approve", "dashboard.owner"].includes(p))),
  accounts: new Set<Perm>([
    "order.view", "customer.view", "customer.edit", "stock.view", "invoice.create", "receipt.create", "receipt.allocate",
    "sales_return.create", "purchase.view", "purchase.bill", "supplier.pay", "supplier.edit", "fleet.view", "fleet.expense",
    "ledger.view", "report.view", "import.manage", "stock.adjust.approve", "audit.view",
  ]),
  sales: new Set<Perm>([
    "order.view", "order.edit", "order.assign_unit", "order.quote", "order.confirm", "order.cancel",
    "customer.view", "customer.edit", "stock.view", "challan.create", "invoice.create", "receipt.create", "receipt.allocate",
  ]),
  store: new Set<Perm>([
    "order.view", "stock.view", "stock.adjust", "stock.transfer.send", "stock.transfer.receive",
    "challan.create", "challan.post", "purchase.view", "purchase.receive", "sales_return.create", "fleet.view",
  ]),
  delivery: new Set<Perm>(["order.view", "challan.post", "fleet.view", "fleet.manage", "fleet.expense", "stock.view"]),
};

export interface Actor {
  id: number;
  username: string;
  fullName: string;
  role: Role;
  unitIds: number[]; // units this user may access (all units for owner)
  allUnits: boolean;
  ip?: string | null;
}

export function can(actor: Actor, perm: Perm): boolean {
  return MATRIX[actor.role]?.has(perm) ?? false;
}

export function requirePerm(actor: Actor, perm: Perm): void {
  if (!can(actor, perm)) throw new ForbiddenError();
}

export function canUnit(actor: Actor, unitId: number | null | undefined): boolean {
  if (actor.allUnits) return true;
  if (unitId == null) return false;
  return actor.unitIds.includes(Number(unitId));
}

/** Backend check: actor has `perm` AND access to `unitId`. */
export function requireUnit(actor: Actor, perm: Perm, unitId: number | null | undefined): void {
  requirePerm(actor, perm);
  if (!canUnit(actor, unitId)) throw new ForbiddenError("এই ইউনিটের তথ্য দেখার বা পরিবর্তনের অনুমতি নেই");
}

/** SQL fragment helper: returns null when actor sees all units, else the allowed id list. */
export function unitScope(actor: Actor): number[] | null {
  return actor.allUnits ? null : actor.unitIds;
}
