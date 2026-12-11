/**
 * Website customer accounts: sign-up, login, and who sees which orders.
 * Until staff verify an account, it must not reveal earlier orders placed with the same mobile number.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { closePool, getPool, tx } from "@/lib/db";
import { Actor } from "@/lib/permissions";
import { createPublicOrder } from "@/services/orders";
import {
  accountFromToken, createAccount, customerLogin, customerLogout, getCustomerPanel, setAccountVerified, startSession,
} from "@/services/customerAccounts";
import { createReceipt } from "@/services/billing";
import { makeActor, brickProduct, newCustomer, cashAccountId } from "./helpers";

let owner: Actor, store: Actor;
let brickId: number;
let n = 0;
const PHONE = "01733000001";

beforeAll(async () => {
  owner = await makeActor("owner", []);
  store = await makeActor("store", [2]);
  brickId = await brickProduct(owner);
});

afterAll(async () => { await closePool(); });

const order = (phone: string, accountId?: number) => tx((c) => createPublicOrder(c, {
  name: "সালাম", phone, address: "হাজীগঞ্জ বাজার", phoneIsWhatsapp: true, accountId: accountId ?? null,
  lines: [{ productId: brickId, uom: "pcs", qty: "300" }],
}, `10.8.0.${++n}`));

async function fields(p: Promise<unknown>): Promise<Record<string, string>> {
  try { await p; } catch (e) { return (e as any).fields ?? {}; }
  throw new Error("expected a validation error");
}

describe("customer accounts", () => {
  let accountId: number;
  let earlierOrder: number;

  it("validates sign-up and refuses a second account on the same number", async () => {
    const f = await fields(tx((c) => createAccount(c, { name: "", phone: "123", password: "abc" }, "ip")));
    expect(Object.keys(f).sort()).toEqual(["name", "password", "phone"]);

    earlierOrder = (await order(PHONE)).orderId; // placed before any account existed
    const a = await tx((c) => createAccount(c, { name: "আব্দুস সালাম", phone: "০১৭৩৩-০০০০০১", password: "secret12" }, "ip"));
    accountId = a.id;
    expect(a.phone).toBe(PHONE);
    expect(a.verified).toBe(false);
    expect((await fields(tx((c) => createAccount(c, { name: "অন্য কেউ", phone: PHONE, password: "secret34" }, "ip")))).phone).toBeTruthy();
  });

  it("logs in with mobile + password, rejects a wrong password, and logs out", async () => {
    await expect(tx((c) => customerLogin(c, PHONE, "wrong-pass", "ip"))).rejects.toThrow();
    await expect(tx((c) => customerLogin(c, "01799999999", "secret12", "ip"))).rejects.toThrow();
    const s = await tx((c) => customerLogin(c, PHONE, "secret12", "ip"));
    const me = await accountFromToken(getPool(), s.token);
    expect(me?.id).toBe(accountId);
    await tx((c) => customerLogout(c, s.token));
    expect(await accountFromToken(getPool(), s.token)).toBeNull();
    expect(await accountFromToken(getPool(), "not-a-token")).toBeNull();
  });

  it("before verification, shows only orders placed from the account", async () => {
    const own = (await order(PHONE, accountId)).orderId;
    const s = await tx((c) => startSession(c, accountId, "ip"));
    const me = (await accountFromToken(getPool(), s.token))!;
    const panel = await getCustomerPanel(getPool(), me);
    const ids = panel.orders.map((o) => o.id);
    expect(ids).toContain(own);
    expect(ids).not.toContain(earlierOrder);
    expect(panel.orders[0].lines.length).toBe(1);
    expect(JSON.stringify(panel)).not.toMatch(/internal_note|cost|password/);
  });

  it("only staff with customer.edit can verify; afterwards the number's earlier orders appear", async () => {
    await expect(tx((c) => setAccountVerified(c, store, accountId, true))).rejects.toThrow();
    await tx((c) => setAccountVerified(c, owner, accountId, true));
    const s = await tx((c) => startSession(c, accountId, "ip"));
    const me = (await accountFromToken(getPool(), s.token))!;
    expect(me.verified).toBe(true);
    const ids = (await getCustomerPanel(getPool(), me)).orders.map((o) => o.id);
    expect(ids).toContain(earlierOrder);

    // another number's orders never show up
    const other = (await order("01733000099")).orderId;
    expect((await getCustomerPanel(getPool(), me)).orders.map((o) => o.id)).not.toContain(other);

    await tx((c) => setAccountVerified(c, owner, accountId, false));
    const again = (await accountFromToken(getPool(), s.token))!;
    const hidden = await getCustomerPanel(getPool(), again);
    expect(hidden.orders.map((o) => o.id)).not.toContain(earlierOrder);
    expect(hidden.money).toBeNull(); // payments and balance stay hidden until verified
  });

  it("shows an advance payment as a minus balance with its receipt, once verified", async () => {
    const customer = await newCustomer(owner, PHONE);
    const cash = await cashAccountId();
    await tx((c) => createReceipt(c, owner, { customerId: customer.id, unitId: 2, amount: "5000", accountId: cash, idempotencyKey: "cust-acct-adv-1", note: "অগ্রিম" }));
    await tx((c) => createReceipt(c, owner, { customerId: customer.id, unitId: 2, amount: "2500", accountId: cash, idempotencyKey: "cust-acct-adv-2" }));
    await tx((c) => setAccountVerified(c, owner, accountId, true));
    const s = await tx((c) => startSession(c, accountId, "ip"));
    const p = await getCustomerPanel(getPool(), (await accountFromToken(getPool(), s.token))!);
    expect(p.money?.receipts.length).toBe(2);
    expect(p.money?.totalPaid).toBe("7500.00");
    expect(p.money?.advance).toBe("7500.00");
    expect(p.money?.balance).toBe("-7500.00"); // customer has money in advance with us
  });
});
