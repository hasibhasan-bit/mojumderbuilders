import { toAsciiDigits } from "./bn";

/**
 * Normalise a Bangladeshi mobile number to 11-digit local format 01XXXXXXXXX.
 * Accepts Bangla or English digits, spaces, dashes, +880 / 880 / 0088 prefixes.
 * Returns null if not a valid BD mobile number.
 */
export function normalizePhone(input: string | null | undefined): string | null {
  if (!input) return null;
  let s = toAsciiDigits(String(input)).replace(/[\s\-().]/g, "");
  if (s.startsWith("+")) s = s.slice(1);
  if (s.startsWith("00880")) s = s.slice(5);
  else if (s.startsWith("880")) s = s.slice(3);
  if (s.length === 10 && s.startsWith("1")) s = "0" + s;
  return /^01[3-9]\d{8}$/.test(s) ? s : null;
}
