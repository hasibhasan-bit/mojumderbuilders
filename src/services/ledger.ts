import { Db, one, q } from "@/lib/db";
import { D, money, sum } from "@/lib/num";
import { AppError, ConflictError } from "@/lib/errors";
import { nextDocNo } from "@/lib/numbering";

export interface JLine {
  key?: string;        // accounts.system_key
  accountId?: number;  // or explicit account id
  unitId: number;
  debit?: string | number;
  credit?: string | number;
  customerId?: number | null;
  supplierId?: number | null;
  tripId?: number | null;
  memo?: string | null;
}

export async function accountIdByKey(db: Db, key: string): Promise<number> {
  const r = await q<{ id: number }>(db, "select id from accounts where system_key=$1", [key]);
  if (!r[0]) throw new AppError(`account ${key} missing`);
  return r[0].id;
}

/**
 * Post a balanced journal entry for a source document. The unique index on
 * (source_type, source_id) guarantees a document is posted only once.
 */
export async function postJournal(
  db: Db,
  e: { date: string; sourceType: string; sourceId: number; memo?: string; userId?: number | null; lines: JLine[]; reversalOf?: number },
): Promise<number> {
  // normalise: split negative amounts to the opposite side, drop zero lines
  const lines = e.lines
    .map((l) => {
      let dr = D(l.debit ?? 0), cr = D(l.credit ?? 0);
      if (dr.isNeg()) { cr = cr.plus(dr.abs()); dr = D(0); }
      if (cr.isNeg()) { dr = dr.plus(cr.abs()); cr = D(0); }
      const net = dr.minus(cr);
      return { ...l, debit: net.gt(0) ? money(net) : "0", credit: net.lt(0) ? money(net.abs()) : "0" };
    })
    .filter((l) => D(l.debit).gt(0) || D(l.credit).gt(0));
  const dr = sum(lines.map((l) => l.debit)), cr = sum(lines.map((l) => l.credit));
  if (!dr.eq(cr)) throw new AppError(`unbalanced journal (${dr} vs ${cr})`);
  if (lines.length < 2) throw new AppError("journal needs at least two non-zero lines");

  const exists = await q(db, "select id from journal_entries where source_type=$1 and source_id=$2 and reversal_of is null", [e.sourceType, e.sourceId]);
  if (exists.length && !e.reversalOf) throw new ConflictError(`${e.sourceType} #${e.sourceId} ইতিমধ্যে পোস্ট হয়েছে`);

  const entryNo = await nextDocNo(db, "JV");
  const entry = await one<{ id: number }>(
    db,
    `insert into journal_entries(entry_no, entry_date, source_type, source_id, memo, reversal_of, created_by)
     values ($1,$2,$3,$4,$5,$6,$7) returning id`,
    [entryNo, e.date, e.sourceType, e.sourceId, e.memo ?? null, e.reversalOf ?? null, e.userId ?? null],
  );
  for (const l of lines) {
    const accountId = l.accountId ?? (await accountIdByKey(db, l.key!));
    await db.query(
      `insert into journal_lines(entry_id, account_id, unit_id, debit, credit, customer_id, supplier_id, trip_id, memo)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [entry.id, accountId, l.unitId, l.debit, l.credit, l.customerId ?? null, l.supplierId ?? null, l.tripId ?? null, l.memo ?? null],
    );
  }
  return entry.id;
}

/** Reverse a posted entry with a mirror entry. Each entry can be reversed once. */
export async function reverseJournal(db: Db, entryId: number, userId: number, memo: string, date?: string): Promise<number> {
  const entry = await one(db, "select * from journal_entries where id=$1 for update", [entryId]);
  if (entry.reversal_of) throw new AppError("একটি reversal আবার reverse করা যায় না");
  const already = await q(db, "select id from journal_entries where reversal_of=$1", [entryId]);
  if (already.length) throw new ConflictError("এই এন্ট্রি আগেই reverse করা হয়েছে");
  const lines = await q(db, "select * from journal_lines where entry_id=$1", [entryId]);
  return postJournal(db, {
    date: date ?? (await one(db, "select current_date::text as d")).d,
    sourceType: entry.source_type,
    sourceId: entry.source_id,
    memo: `REVERSAL: ${memo}`,
    userId,
    reversalOf: entryId,
    lines: lines.map((l) => ({
      accountId: l.account_id, unitId: l.unit_id, debit: l.credit, credit: l.debit,
      customerId: l.customer_id, supplierId: l.supplier_id, tripId: l.trip_id, memo: l.memo,
    })),
  });
}
