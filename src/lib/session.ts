import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getPool } from "./db";
import { actorFromToken } from "@/services/auth";
import { Actor } from "./permissions";

export const SESSION_COOKIE = "mb_session";

export async function clientIp(): Promise<string> {
  const h = await headers();
  return (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "local").trim();
}

export async function currentActor(): Promise<Actor | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const a = await actorFromToken(getPool(), token);
  if (a) a.ip = await clientIp();
  return a;
}

export async function requireActor(): Promise<Actor> {
  const a = await currentActor();
  if (!a) redirect("/erp/login");
  return a;
}
