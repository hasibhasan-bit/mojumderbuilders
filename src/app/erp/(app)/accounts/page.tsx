import { getPool } from "@/lib/db";
import { requireActor } from "@/lib/session";
import { load } from "@/lib/page";
import { D } from "@/lib/num";
import { trialBalance, cashBankBook, journal, cashPositions } from "@/services/reports";
import { unitsFor, cashAccounts } from "@/services/lookups";
import { PageHead, Tk, DateBn, Denied, Empty } from "@/components/ui";

const TYPE_BN: Record<string, string> = { asset: "সম্পদ", liability: "দায়", equity: "মূলধন", income: "আয়", expense: "ব্যয়" };
export const dynamic = "force-dynamic";
export default async function Accounts({ searchParams }: { searchParams: Promise<{ unit?: string; account?: string; from?: string; to?: string; tab?: string }> }) {
  const a = await requireActor();
  const sp = await searchParams;
  const db = getPool();
  const unitId = sp.unit ? Number(sp.unit) : undefined;
  const r = await load(async () => ({
    tb: await trialBalance(db, a, { unitId, to: sp.to }),
    book: await cashBankBook(db, a, { unitId, accountId: sp.account ? Number(sp.account) : undefined, from: sp.from, to: sp.to }),
    jv: await journal(db, a, { from: sp.from, to: sp.to, limit: 50 }),
    pos: await cashPositions(db, a),
  }));
  if (r.error) return <Denied message={r.error} />;
  const { tb, book, jv, pos } = r.data!;
  const [units, accts] = await Promise.all([unitsFor(db, a), cashAccounts(db)]);
  const totD = tb.reduce((s, x) => s.plus(x.debit), D(0)), totC = tb.reduce((s, x) => s.plus(x.credit), D(0));
  return (
    <>
      <PageHead title="হিসাব — Trial balance, নগদ/ব্যাংক বই, জার্নাল" />
      <form className="card row">
        <div><label>ইউনিট</label><select name="unit" defaultValue={sp.unit}><option value="">সব (অনুমোদিত)</option>{units.map((u) => <option key={u.id} value={u.id}>{u.code}</option>)}</select></div>
        <div><label>নগদ/ব্যাংক হিসাব</label><select name="account" defaultValue={sp.account}><option value="">সব</option>{accts.map((x) => <option key={x.id} value={x.id}>{x.name_bn}</option>)}</select></div>
        <div><label>থেকে</label><input type="date" name="from" defaultValue={sp.from} /></div><div><label>পর্যন্ত</label><input type="date" name="to" defaultValue={sp.to} /></div>
        <button className="btn">দেখুন</button>
      </form>
      <div className="card table-wrap"><h2 style={{ marginTop: 0 }}>নগদ ও ব্যাংক অবস্থান</h2>
        <table><tbody>{pos.map((p, i) => <tr key={i}><td>{p.unit_code}</td><td>{p.account_name}</td><td><Tk v={p.balance} /></td></tr>)}</tbody></table></div>
      <div className="card table-wrap"><h2 style={{ marginTop: 0 }}>নগদ / ব্যাংক বই</h2>
        <p>প্রারম্ভিক: <Tk v={book.opening} /> · সমাপনী: <Tk v={book.closing} /></p>
        {book.rows.length ? <table><thead><tr><th>তারিখ</th><th>এন্ট্রি</th><th>বিবরণ</th><th>হিসাব</th><th>ইউনিট</th><th className="num">জমা</th><th className="num">খরচ</th><th className="num">ব্যালান্স</th></tr></thead>
          <tbody>{book.rows.map((x, i) => <tr key={i}><td><DateBn v={x.entry_date} /></td><td>{x.entry_no}</td><td>{x.memo}</td><td>{x.account_name}</td><td>{x.unit_code}</td><td><Tk v={x.debit} /></td><td><Tk v={x.credit} /></td><td><Tk v={x.balance} /></td></tr>)}</tbody></table> : <Empty />}</div>
      <div className="card table-wrap"><h2 style={{ marginTop: 0 }}>Trial balance</h2>
        <table><thead><tr><th>কোড</th><th>হিসাব</th><th>ধরন</th><th className="num">ডেবিট</th><th className="num">ক্রেডিট</th><th className="num">ব্যালান্স</th></tr></thead>
          <tbody>{tb.filter((x) => Number(x.debit) || Number(x.credit)).map((x) => <tr key={x.code}><td>{x.code}</td><td>{x.name_bn}</td><td>{TYPE_BN[x.type]}</td><td><Tk v={x.debit} /></td><td><Tk v={x.credit} /></td><td><Tk v={x.balance} /></td></tr>)}</tbody>
          <tfoot><tr><td colSpan={3}>মোট {totD.eq(totC) ? "✓ মিলেছে" : "✗ মেলেনি"}</td><td><Tk v={totD.toFixed(2)} /></td><td><Tk v={totC.toFixed(2)} /></td><td></td></tr></tfoot></table></div>
      <div className="card table-wrap"><h2 style={{ marginTop: 0 }}>সাম্প্রতিক জার্নাল</h2>
        {jv.map((e: any) => <details key={e.id}><summary>{e.entry_no} · <DateBn v={e.entry_date} /> · {e.memo} {e.reversal_of ? <span className="badge err">reversal</span> : null}</summary>
          <table><tbody>{e.lines.map((l: any) => <tr key={l.id}><td>{l.code} {l.name_bn}</td><td>{l.unit_code}</td><td>{l.customer_name ?? l.supplier_name ?? ""}</td><td><Tk v={l.debit} /></td><td><Tk v={l.credit} /></td></tr>)}</tbody></table></details>)}</div>
    </>
  );
}
