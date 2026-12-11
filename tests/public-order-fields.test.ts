/**
 * Website order form: WhatsApp number. The transport choice (own vehicle / Mojumder Builders vehicle)
 * is not asked on the website; staff record it in the ERP after phoning the customer.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { closePool, getPool, one, tx } from "@/lib/db";
import { Actor } from "@/lib/permissions";
import { createPublicOrder, updateOrder, PublicOrderInput } from "@/services/orders";
import { makeActor, brickProduct } from "./helpers";

let owner: Actor;
let brickId: number;
let n = 0;

beforeAll(async () => {
  owner = await makeActor("owner", []);
  brickId = await brickProduct(owner);
});

afterAll(async () => { await closePool(); });

function input(extra: Partial<PublicOrderInput>): PublicOrderInput {
  return {
    name: "করিম সাহেব", phone: "01912345678", address: "হাজীগঞ্জ বাজার, চাঁদপুর",
    lines: [{ productId: brickId, uom: "pcs", qty: "500" }],
    ...extra,
  };
}

/** each call from its own IP so the per-IP rate limit never trips */
async function submit(extra: Partial<PublicOrderInput>) {
  return tx((c) => createPublicOrder(c, input(extra), `10.9.0.${++n}`));
}

async function fieldErrors(extra: Partial<PublicOrderInput>): Promise<Record<string, string>> {
  try {
    await submit(extra);
  } catch (e) {
    return (e as any).fields ?? {};
  }
  throw new Error("expected a validation error");
}

describe("website order: WhatsApp number", () => {
  it("saves a separate WhatsApp number (Bangla digits) and asks nothing about transport", async () => {
    const r = await submit({ phone: "01712000001", phoneIsWhatsapp: false, whatsappPhone: "০১৮১২-৩৪৫৬৭৮" });
    const o = await one(getPool(), "select transport_mode, whatsapp_phone, contact_phone from orders where id=$1", [r.orderId]);
    expect(o.whatsapp_phone).toBe("01812345678");
    expect(o.contact_phone).toBe("01712000001");
    expect(o.transport_mode).toBeNull();
  });

  it("uses the mobile number as WhatsApp when the tick is on, ignoring any typed number", async () => {
    const r = await submit({ phone: "01712000002", phoneIsWhatsapp: true, whatsappPhone: "01899999999" });
    const o = await one(getPool(), "select whatsapp_phone from orders where id=$1", [r.orderId]);
    expect(o.whatsapp_phone).toBe("01712000002");
  });

  it("requires a valid WhatsApp number when it differs from the mobile", async () => {
    expect((await fieldErrors({ phone: "01712000004", phoneIsWhatsapp: false })).whatsappPhone).toBeTruthy();
    expect((await fieldErrors({ phone: "01712000004", phoneIsWhatsapp: false, whatsappPhone: "12345" })).whatsappPhone).toBeTruthy();
  });

  it("still requires the delivery address", async () => {
    expect((await fieldErrors({ phone: "01712000005", phoneIsWhatsapp: true, address: "" })).address).toBeTruthy();
  });
});

describe("ERP: staff record the transport choice", () => {
  it("sets, changes and clears it, and rejects unknown values", async () => {
    const r = await submit({ phone: "01712000006", phoneIsWhatsapp: true });
    const mode = async () => (await one(getPool(), "select transport_mode from orders where id=$1", [r.orderId])).transport_mode;
    await tx((c) => updateOrder(c, owner, r.orderId, { transportMode: "own" }));
    expect(await mode()).toBe("own");
    await tx((c) => updateOrder(c, owner, r.orderId, { transportMode: "company" }));
    expect(await mode()).toBe("company");
    await tx((c) => updateOrder(c, owner, r.orderId, { transportMode: null }));
    expect(await mode()).toBeNull();
    await expect(tx((c) => updateOrder(c, owner, r.orderId, { transportMode: "bus" }))).rejects.toThrow();
  });
});
