import Link from "next/link";
import { getPool } from "@/lib/db";
import { requireActor } from "@/lib/session";
import { load } from "@/lib/page";
import { salesAndMarginByUnit, receivablesAgeing, payablesAgeing } from "@/services/reports";
import { PageHead, Tk, Denied, Empty } from "@/components/ui";
import { toBnDigits } from "@/lib/bn";

export const dynamic = "force-dynamic";
export default async function Reports({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const a = await requireActor();
  const sp = await searchParams;
  const db = getPool();
  const r = await load(async () => ({ margin: await salesAndMarginByUnit(db, a, sp), ar: await receivablesAgeing(db, a), ap: await payablesAgeing(db, a) }));
  if (r.error) return <Denied message={r.error} />;
  const { margin, ar, ap } = r.data!;
  const Aging = ({ rows, kind }: { rows: any[]; kind: "c" | "s" }) => rows.length ? (
    <table><thead><tr><th>{kind === "c" ? "গ্রাহক" : "সরবরাহকারী"}</th><th>ইউনিট</th><th className="num">০–৩০ দিন</th><th className="num">৩১–৬০</th><th className="num">৬১–৯০</th><th className="num">৯০+</th><th className="num">মোট</th>{kind === "c" && <th className="num">অসমন্বিত জমা</th>}</tr></thead>
      <tbody>{rows.map((x, i) => <tr key={i}><td><Link href={`/erp/${kind === "c" ? "customers" : "suppliers"}/${x.id}`}>{x.name}</Link></td><td>{x.unit_code}</td><td><Tk v={x.d0_30} /></td><td><Tk v={x.d31_60} /></td><td><Tk v={x.d61_90} /></td><td><Tk v={x.d90_plus} /></td><td><strong><Tk v={x.total} /></strong></td>{kind === "c" && <td><Tk v={x.unapplied_credit} /></td>}</tr>)}</tbody></table>) : <Empty />;
  return (
    <>
      <PageHead title="রিপোর্ট"><Link className="btn secondary" href="/erp/reports/stock">মজুদ মূল্যায়ন</Link><Link className="btn secondary" href="/erp/fleet">ট্রিপ খরচ</Link><Link className="btn secondary" href="/erp/accounts">নগদ ও ব্যাংক</Link></PageHead>
      <form className="card row"><div><label>থেকে</label><input type="date" name="from" defaultValue={sp.from} /></div><div><label>পর্যন্ত</label><input type="date" name="to" defaultValue={sp.to} /></div><button className="btn">দেখুন</button></form>
      <div className="card table-wrap"><h2 style={{ marginTop: 0 }}>ইউনিটভিত্তিক বিক্রি ও gross margin</h2>
        <table><thead><tr><th>ইউনিট</th><th className="num">বিক্রি</th><th className="num">ফেরত</th><th className="num">ছাড়</th><th className="num">নিট বিক্রি</th><th className="num">COGS</th><th className="num">Gross margin</th><th className="num">%</th><th className="num">ভাড়া আয়</th></tr></thead>
          <tbody>{margin.map((m) => <tr key={m.unit_id}><td>{m.code}</td><td><Tk v={m.sales} /></td><td><Tk v={m.returns} /></td><td><Tk v={m.discount} /></td><td><Tk v={m.net_sales} /></td><td><Tk v={m.cogs} /></td><td><strong><Tk v={m.gross_margin} /></strong></td><td className="num">{m.margin_pct ? toBnDigits(m.margin_pct) + "%" : "—"}</td><td><Tk v={m.freight_income} /></td></tr>)}</tbody></table></div>
      <div className="card table-wrap"><h2 style={{ marginTop: 0 }}>গ্রাহক পাওনা — মেয়াদভিত্তিক</h2><Aging rows={ar} kind="c" /></div>
      <div className="card table-wrap"><h2 style={{ marginTop: 0 }}>সরবরাহকারী দেনা — মেয়াদভিত্তিক</h2><Aging rows={ap} kind="s" /></div>
    </>
  );
}
