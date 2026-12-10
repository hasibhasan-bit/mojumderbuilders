import { Db, one } from "./db";

/** Gap-tolerant, concurrency-safe document numbers like SO-2612-0001 (prefix-YYMM-seq). */
export async function nextDocNo(db: Db, prefix: string): Promise<string> {
  const ym = await one<{ ym: string }>(db, "select to_char(now() at time zone 'Asia/Dhaka','YYMM') as ym");
  const key = `${prefix}-${ym.ym}`;
  const r = await one<{ next_val: number }>(
    db,
    `insert into doc_sequences(name, next_val) values ($1, 1)
     on conflict (name) do update set next_val = doc_sequences.next_val + 1
     returning next_val`,
    [key],
  );
  return `${key}-${String(r.next_val).padStart(4, "0")}`;
}
