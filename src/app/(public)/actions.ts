"use server";
import { headers } from "next/headers";
import { tx } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { clientIp } from "@/lib/session";
import { currentCustomer, setCustomerCookie } from "@/lib/customerSession";
import { createPublicOrder, trackOrder } from "@/services/orders";
import { createAccount, limitCustomerAuth, startSession } from "@/services/customerAccounts";

export type PublicOrderPayload = {
  name: string; phone: string; address: string; preferredDate?: string; note?: string; website?: string;
  phoneIsWhatsapp?: boolean; whatsappPhone?: string;
  /** set when the customer ticks "open an account" (ignored if already logged in) */
  password?: string;
  lines: { productId: number; uom: string; qty: string }[];
};

export async function submitOrder(p: PublicOrderPayload): Promise<{ ref?: string; error?: string; fields?: Record<string, string> }> {
  try {
    const ip = await clientIp();
    const me = await currentCustomer();
    const wantsAccount = !me && typeof p.password === "string" && p.password.length > 0;
    if (wantsAccount) await limitCustomerAuth("signup", ip);
    const r = await tx(async (db) => {
      let accountId = me?.id ?? null;
      let session: { token: string; maxAge: number } | null = null;
      if (wantsAccount) {
        const a = await createAccount(db, { name: String(p.name ?? ""), phone: String(p.phone ?? ""), password: String(p.password) }, ip);
        accountId = a.id;
        session = await startSession(db, a.id, ip, (await headers()).get("user-agent") ?? undefined);
      }
      const order = await createPublicOrder(db, {
        name: String(p.name ?? ""), phone: String(p.phone ?? ""), address: String(p.address ?? ""),
        preferredDate: p.preferredDate || null, note: p.note || null, website: p.website,
        phoneIsWhatsapp: p.phoneIsWhatsapp === true,
        whatsappPhone: p.whatsappPhone ? String(p.whatsappPhone) : null,
        accountId,
        lines: (Array.isArray(p.lines) ? p.lines : []).slice(0, 25).map((l) => ({ productId: Number(l.productId), uom: String(l.uom), qty: String(l.qty) })),
      }, ip);
      return { order, session };
    });
    if (r.session) await setCustomerCookie(r.session);
    return { ref: r.order.displayRef };
  } catch (e) {
    if (e instanceof AppError) return { error: e.message, fields: (e as any).fields };
    console.error(e);
    return { error: "দুঃখিত, এখন অর্ডার নেওয়া যাচ্ছে না। অনুগ্রহ করে ফোন করুন।" };
  }
}

export async function checkStatus(ref: string, phone: string) {
  try {
    const ip = await clientIp();
    const r = await tx((db) => trackOrder(db, String(ref ?? ""), String(phone ?? ""), ip));
    if (!r) return { error: "এই রেফারেন্স ও মোবাইল নম্বরে কোনো অর্ডার পাওয়া যায়নি।" };
    return { result: JSON.parse(JSON.stringify(r)) };
  } catch (e) {
    if (e instanceof AppError) return { error: e.message };
    console.error(e);
    return { error: "এখন স্ট্যাটাস দেখা যাচ্ছে না।" };
  }
}
