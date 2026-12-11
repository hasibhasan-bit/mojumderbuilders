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
  grantAccess, setAccountEnabled, resetAccountPassword, changeOwnPassword, listAccounts,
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
    expect(JSON.stringify(panel)).not.toMatch(/internal_note|cost|password_hash|scrypt/);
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

describe("ERP control of website logins", () => {
  const PHONE2 = "01733000002";

  it("staff open a login for an existing customer; it starts verified with the mobile number as password", async () => {
    await expect(tx((c) => grantAccess(c, store, { phone: PHONE2, name: "মোস্তফা" }))).rejects.toThrow(); // no customer.edit
    const g = await tx((c) => grantAccess(c, owner, { phone: PHONE2, name: "মোস্তফা" }));
    expect(g.password).toBe(PHONE2);
    const s = await tx((c) => customerLogin(c, PHONE2, PHONE2, "ip"));
    const me = await accountFromToken(getPool(), s.token);
    expect(me?.verified).toBe(true);
    expect(me?.passwordIsDefault).toBe(true);
    await expect(tx((c) => grantAccess(c, owner, { phone: PHONE2, name: "মোস্তফা" }))).rejects.toThrow(); // already has one
  });

  it("switching a login off ends sessions and blocks login; switching on allows it again", async () => {
    const id = (await tx((c) => grantAccess(c, owner, { phone: "01733000003", name: "শারমিন হাসান" })));
    const s = await tx((c) => customerLogin(c, "01733000003", id.password, "ip"));
    await tx((c) => setAccountEnabled(c, owner, id.accountId, false));
    expect(await accountFromToken(getPool(), s.token)).toBeNull();
    await expect(tx((c) => customerLogin(c, "01733000003", id.password, "ip"))).rejects.toThrow(/বন্ধ/);
    await expect(tx((c) => setAccountEnabled(c, store, id.accountId, true))).rejects.toThrow();
    await tx((c) => setAccountEnabled(c, owner, id.accountId, true));
    const s2 = await tx((c) => customerLogin(c, "01733000003", id.password, "ip"));
    expect((await accountFromToken(getPool(), s2.token))?.id).toBe(id.accountId);
  });

  it("lists every customer-role login with filters; needs customer.view", async () => {
    const g = await tx((c) => grantAccess(c, owner, { phone: "01733000005", name: "লিস্ট টেস্ট" }));
    await tx((c) => setAccountEnabled(c, owner, g.accountId, false));
    const all = await listAccounts(getPool(), owner);
    expect(all.rows.some((r) => r.phone === "01733000005")).toBe(true);
    expect(all.counts.total).toBe(all.rows.length);
    const off = await listAccounts(getPool(), owner, { filter: "disabled" });
    expect(off.rows.every((r) => r.disabled)).toBe(true);
    expect(off.rows.some((r) => r.id === g.accountId)).toBe(true);
    const on = await listAccounts(getPool(), owner, { filter: "active" });
    expect(on.rows.some((r) => r.id === g.accountId)).toBe(false);
    const def = await listAccounts(getPool(), owner, { filter: "default_password", q: "লিস্ট" });
    expect(def.rows.map((r) => r.id)).toEqual([g.accountId]);
    expect(def.rows[0].created_by_name).toBeTruthy();
    await expect(listAccounts(getPool(), store)).rejects.toThrow(); // store role has no customer.view
  });

  it("the customer changes their own password; other sessions end, this one stays", async () => {
    const P = "01733000004";
    const g = await tx((c) => grantAccess(c, owner, { phone: P, name: "রফিক" }));
    const here = await tx((c) => customerLogin(c, P, P, "ip"));
    const other = await tx((c) => customerLogin(c, P, P, "ip"));
    const me = (await accountFromToken(getPool(), here.token))!;
    const bad = async (input: { current: string; next: string; confirm: string }) => {
      try { await tx((c) => changeOwnPassword(c, me, input, here.token, "ip")); } catch (e) { return (e as any).fields ?? {}; }
      throw new Error("expected a validation error");
    };
    expect((await bad({ current: "wrong-one", next: "new-pass-1", confirm: "new-pass-1" })).current).toBeTruthy();
    expect((await bad({ current: P, next: "abc", confirm: "abc" })).next).toBeTruthy();
    expect((await bad({ current: P, next: P, confirm: P })).next).toBeTruthy(); // not the mobile number again
    expect((await bad({ current: P, next: "new-pass-1", confirm: "new-pass-2" })).confirm).toBeTruthy();

    await tx((c) => changeOwnPassword(c, me, { current: P, next: "new-pass-1", confirm: "new-pass-1" }, here.token, "ip"));
    expect((await accountFromToken(getPool(), here.token))?.passwordIsDefault).toBe(false);
    expect(await accountFromToken(getPool(), other.token)).toBeNull();
    await expect(tx((c) => customerLogin(c, P, P, "ip"))).rejects.toThrow();
    await tx((c) => customerLogin(c, P, "new-pass-1", "ip"));

    // staff reset puts it back to the mobile number and ends every session
    const r = await tx((c) => resetAccountPassword(c, owner, g.accountId));
    expect(r.password).toBe(P);
    expect(await accountFromToken(getPool(), here.token)).toBeNull();
    await expect(tx((c) => customerLogin(c, P, "new-pass-1", "ip"))).rejects.toThrow();
    const back = await tx((c) => customerLogin(c, P, P, "ip"));
    expect((await accountFromToken(getPool(), back.token))?.passwordIsDefault).toBe(true);
  });
});
