import "server-only";
import { AppError } from "./errors";

/** Run a page loader; domain errors (forbidden / not found) become a message instead of a crash. */
export async function load<T>(fn: () => Promise<T>): Promise<{ data: T; error?: undefined } | { data?: undefined; error: string }> {
  try {
    return { data: await fn() };
  } catch (e) {
    if (e instanceof AppError) return { error: e.message };
    throw e;
  }
}

export const plain = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
