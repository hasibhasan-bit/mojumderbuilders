import "server-only";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { PoolClient } from "pg";
import { tx } from "./db";
import { AppError } from "./errors";
import { Actor } from "./permissions";
import { requireActor } from "./session";

export type ActionState = { ok?: boolean; error?: string; message?: string; fields?: Record<string, string>; at?: number } | null;
type Result = void | string | { redirect?: string; message?: string };

/** Wrap a server action: authenticate, run in a transaction, map domain errors to form messages. */
export function staffAction(handler: (actor: Actor, fd: FormData, db: PoolClient) => Promise<Result>) {
  return async (_prev: ActionState, fd: FormData): Promise<ActionState> => {
    const actor = await requireActor();
    let res: Result;
    try {
      res = await tx((db) => handler(actor, fd, db));
    } catch (e) {
      if (e instanceof AppError) return { error: e.message, fields: (e as any).fields, at: Date.now() };
      const msg = (e as Error).message ?? "";
      if (/violates check constraint|violates unique constraint|violates foreign key/.test(msg)) {
        console.error(e);
        return { error: "তথ্য ডেটাবেসের নিয়ম ভঙ্গ করছে (ডুপ্লিকেট বা অবৈধ মান)। আবার যাচাই করুন।", at: Date.now() };
      }
      console.error(e);
      return { error: "অপ্রত্যাশিত ত্রুটি হয়েছে। আবার চেষ্টা করুন বা অ্যাডমিনকে জানান।", at: Date.now() };
    }
    revalidatePath("/erp", "layout");
    if (typeof res === "string") redirect(res);
    if (res && res.redirect) redirect(res.redirect);
    return { ok: true, message: (res && res.message) || "সংরক্ষিত হয়েছে", at: Date.now() };
  };
}

// FormData helpers
export const s = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return v == null ? "" : String(v).trim();
};
export const sn = (fd: FormData, k: string) => s(fd, k) || null;
export const n = (fd: FormData, k: string) => {
  const v = s(fd, k);
  return v ? Number(v) : null;
};

import { parseNumberInput } from "./bn";
import { ValidationError } from "./errors";
/** Numeric field accepting Bangla or English digits; returns decimal string or null when empty. */
export const dec = (fd: FormData, k: string, label = k): string | null => {
  const raw = s(fd, k);
  if (!raw) return null;
  const v = parseNumberInput(raw);
  if (v === null) throw new ValidationError(`${label}: সঠিক সংখ্যা দিন`);
  return v;
};
