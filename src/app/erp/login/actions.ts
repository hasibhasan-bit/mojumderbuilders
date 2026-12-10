"use server";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { tx } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { SESSION_COOKIE, clientIp } from "@/lib/session";
import { login, logout } from "@/services/auth";

export async function loginAction(_prev: { error?: string } | null, fd: FormData) {
  let session;
  try {
    const ua = (await headers()).get("user-agent") ?? undefined;
    const ip = await clientIp();
    session = await tx((db) => login(db, String(fd.get("username") ?? ""), String(fd.get("password") ?? ""), ip, ua));
  } catch (e) {
    if (e instanceof AppError) return { error: e.message };
    console.error(e);
    return { error: "লগইন করা যায়নি" };
  }
  (await cookies()).set(SESSION_COOKIE, session.token, {
    httpOnly: true, sameSite: "lax", secure: process.env.COOKIE_SECURE === "true", path: "/", maxAge: session.maxAge,
  });
  redirect("/erp");
}

export async function logoutAction() {
  const c = await cookies();
  const t = c.get(SESSION_COOKIE)?.value;
  if (t) await tx((db) => logout(db, t));
  c.delete(SESSION_COOKIE);
  redirect("/erp/login");
}
