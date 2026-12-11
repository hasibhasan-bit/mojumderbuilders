"use server";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { tx } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { clientIp } from "@/lib/session";
import { setCustomerCookie } from "@/lib/customerSession";
import {
  CUSTOMER_SESSION_COOKIE, createAccount, customerLogin, customerLogout, limitCustomerAuth, startSession,
} from "@/services/customerAccounts";

type FormState = { error?: string; fields?: Record<string, string> } | null;

/** Only same-site paths, so a crafted ?next= cannot send the customer to another website. */
function safeNext(v: FormDataEntryValue | null) {
  const s = String(v ?? "");
  return s.startsWith("/") && !s.startsWith("//") && !s.startsWith("/erp") ? s : "/account";
}

export async function signupAction(_prev: FormState, fd: FormData): Promise<FormState> {
  let session;
  try {
    const ip = await clientIp();
    const ua = (await headers()).get("user-agent") ?? undefined;
    await limitCustomerAuth("signup", ip);
    session = await tx(async (db) => {
      const a = await createAccount(db, { name: String(fd.get("name") ?? ""), phone: String(fd.get("phone") ?? ""), password: String(fd.get("password") ?? "") }, ip);
      return startSession(db, a.id, ip, ua);
    });
  } catch (e) {
    if (e instanceof AppError) return { error: e.message, fields: (e as any).fields };
    console.error(e);
    return { error: "এখন অ্যাকাউন্ট খোলা যাচ্ছে না। একটু পরে চেষ্টা করুন।" };
  }
  await setCustomerCookie(session);
  redirect(safeNext(fd.get("next")));
}

export async function customerLoginAction(_prev: FormState, fd: FormData): Promise<FormState> {
  let session;
  try {
    const ip = await clientIp();
    const ua = (await headers()).get("user-agent") ?? undefined;
    const phone = String(fd.get("phone") ?? "");
    await limitCustomerAuth("login", ip, phone);
    session = await tx((db) => customerLogin(db, phone, String(fd.get("password") ?? ""), ip, ua));
  } catch (e) {
    if (e instanceof AppError) return { error: e.message };
    console.error(e);
    return { error: "এখন লগইন করা যাচ্ছে না।" };
  }
  await setCustomerCookie(session);
  redirect(safeNext(fd.get("next")));
}

export async function customerLogoutAction() {
  const c = await cookies();
  const t = c.get(CUSTOMER_SESSION_COOKIE)?.value;
  if (t) await tx((db) => customerLogout(db, t));
  c.delete(CUSTOMER_SESSION_COOKIE);
  redirect("/");
}
