import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getPool } from "./db";
import { CUSTOMER_SESSION_COOKIE, CustomerAccount, accountFromToken } from "@/services/customerAccounts";

export async function currentCustomer(): Promise<CustomerAccount | null> {
  const token = (await cookies()).get(CUSTOMER_SESSION_COOKIE)?.value;
  return accountFromToken(getPool(), token);
}

export async function requireCustomer(): Promise<CustomerAccount> {
  const a = await currentCustomer();
  if (!a) redirect("/account/login");
  return a;
}

export async function setCustomerCookie(session: { token: string; maxAge: number }) {
  (await cookies()).set(CUSTOMER_SESSION_COOKIE, session.token, {
    httpOnly: true, sameSite: "lax", secure: process.env.COOKIE_SECURE === "true", path: "/", maxAge: session.maxAge,
  });
}
