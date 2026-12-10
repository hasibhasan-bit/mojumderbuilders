import { D, Num } from "./num";

const BN_DIGITS = "০১২৩৪৫৬৭৮৯";
const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";

/** Convert Bangla (and Arabic-Indic) digits to ASCII digits. */
export function toAsciiDigits(s: string): string {
  return s.replace(/[০-৯٠-٩]/g, (ch) => {
    const i = BN_DIGITS.indexOf(ch);
    return String(i >= 0 ? i : AR_DIGITS.indexOf(ch));
  });
}

export function toBnDigits(s: string | number): string {
  return String(s).replace(/[0-9]/g, (d) => BN_DIGITS[Number(d)]);
}

/** Parse a user-typed number (Bangla/English digits, commas) into a decimal string, or null. */
export function parseNumberInput(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const s = toAsciiDigits(String(v)).replace(/[,\s৳]/g, "").trim();
  if (s === "") return null;
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  return s;
}

function groupIndian(intPart: string): string {
  // South-Asian grouping: 12,34,567
  if (intPart.length <= 3) return intPart;
  const last3 = intPart.slice(-3);
  const rest = intPart.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return `${rest},${last3}`;
}

export function fmtNum(v: Num | null | undefined, dp = 0, bn = true): string {
  if (v === null || v === undefined || v === "") return "—";
  const d = D(v);
  const neg = d.isNeg();
  const [i, f] = d.abs().toFixed(dp).split(".");
  const s = (neg ? "-" : "") + groupIndian(i) + (f ? "." + f : "");
  return bn ? toBnDigits(s) : s;
}

/** Quantity: show up to 3 decimals, trimming trailing zeros. */
export function fmtQty(v: Num | null | undefined, bn = true): string {
  if (v === null || v === undefined) return "—";
  const d = D(v).toDecimalPlaces(3);
  const dp = d.decimalPlaces();
  return fmtNum(d, dp, bn);
}

export function fmtTk(v: Num | null | undefined, bn = true): string {
  if (v === null || v === undefined) return "—";
  return "৳ " + fmtNum(v, 2, bn);
}

const TZ = "Asia/Dhaka";

export function fmtDate(v: string | Date | null | undefined): string {
  if (!v) return "—";
  const d = typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(v + "T00:00:00+06:00") : new Date(v);
  return new Intl.DateTimeFormat("bn-BD", { timeZone: TZ, day: "numeric", month: "short", year: "numeric" }).format(d);
}

export function fmtDateTime(v: string | Date | null | undefined): string {
  if (!v) return "—";
  return new Intl.DateTimeFormat("bn-BD", {
    timeZone: TZ, day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit",
  }).format(new Date(v));
}

/** Today's date in Dhaka as YYYY-MM-DD. */
export function todayDhaka(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
}

/** pg returns `date` columns as JS Date at local midnight; normalise to YYYY-MM-DD. */
export function isoDate(v: string | Date | null | undefined): string | null {
  if (!v) return null;
  if (typeof v === "string") return v.slice(0, 10);
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(v);
}
