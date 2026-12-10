import Decimal from "decimal.js";

Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

export { Decimal };
export type Num = Decimal.Value;

export const D = (v: Num | null | undefined) => new Decimal(v ?? 0);
export const money = (v: Num) => D(v).toDecimalPlaces(2).toFixed(2);
export const qty = (v: Num) => D(v).toDecimalPlaces(3).toFixed(3);
export const cost = (v: Num) => D(v).toDecimalPlaces(6).toFixed(6);
export const rate = (v: Num) => D(v).toDecimalPlaces(4).toFixed(4);
export const sum = (vals: Num[]) => vals.reduce<Decimal>((a, b) => a.plus(D(b)), new Decimal(0));
