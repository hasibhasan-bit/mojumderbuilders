import Link from "next/link";
import { getPool } from "@/lib/db";
import { requireActor } from "@/lib/session";
import { can } from "@/lib/permissions";
import { ownerDashboard } from "@/services/reports";
import { listOrders } from "@/services/orders";
import { Tk, PageHead, Status, DateTimeBn } from "@/components/ui";
import { toBnDigits } from "@/lib/bn";

export const dynamic = "force-dynamic";

export default async function Dashboard() {
  const a = await requireActor();
  const db = getPool();
  const dash = can(a, "report.view") ? await ownerDashboard(db, a) : null;
  const due = await listOrders(db, a, { followupDue: true, limit: 15 });
  const fresh = await listOrders(db, a, { status: "request", limit: 15 });
  return (
    <>
      <PageHead title={a.allUnits ? "মালিকের ড্যাশবোর্ড — সব ইউনিট" : "ড্যাশবোর্ড"}>
        <Link className="btn" href="/erp/orders/new">+ নতুন অর্ডার</Link>
      </PageHead>
      {dash && dash.warnings.length > 0 && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>ডেটার অবস্থা</h2>
          {dash.warnings.map((w, i) => <div key={i} className={`alert ${w.level === "error" ? "err" : w.level}`}>{w.text} {w.link && <Link href={w.link}>দেখুন →</Link>}</div>)}
        </div>
      )}
      {dash && (
        <>
          <div className="grid c4" style={{ marginBottom: "1rem" }}>
            <div className="stat"><div className="l">আজকের বিক্রি</div><div className="v"><Tk v={dash.totals.sales_today} /></div></div>
            <div className="stat"><div className="l">এ মাসের বিক্রি</div><div className="v"><Tk v={dash.totals.sales_month} /></div></div>
            <div className="stat"><div className="l">নগদ ও ব্যাংক</div><div className="v"><Tk v={dash.totals.cash_bank} /></div></div>
            <div className="stat"><div className="l">গ্রাহক পাওনা</div><div className="v"><Tk v={dash.totals.receivable} /></div></div>
            <div className="stat"><div className="l">গ্রাহকের অগ্রিম</div><div className="v"><Tk v={dash.totals.customer_advance} /></div></div>
            <div className="stat"><div className="l">সরবরাহকারী দেনা</div><div className="v"><Tk v={dash.totals.payable} /></div></div>
            <div className="stat"><div className="l">মজুদের মূল্য</div><div className="v"><Tk v={dash.totals.stock_value} /></div></div>
          </div>
          <div className="card table-wrap">
            <h2 style={{ marginTop: 0 }}>ইউনিটভিত্তিক</h2>
            <table>
              <thead><tr><th>ইউনিট</th><th className="num">আজ বিক্রি</th><th className="num">মাসে বিক্রি</th><th className="num">নগদ/ব্যাংক</th><th className="num">পাওনা</th><th className="num">অগ্রিম</th><th className="num">দেনা</th><th className="num">মজুদ মূল্য</th><th className="num">খোলা অনুরোধ</th><th className="num">ডেলিভারি বাকি</th><th className="num">ফলোআপ</th></tr></thead>
              <tbody>{dash.units.map((u) => (
                <tr key={u.id}><td><strong>{u.code}</strong><div className="muted">{u.name_bn}</div></td>
                  <td><Tk v={u.sales_today} /></td><td><Tk v={u.sales_month} /></td><td><Tk v={u.cash_bank} /></td><td><Tk v={u.receivable} /></td>
                  <td><Tk v={u.customer_advance} /></td><td><Tk v={u.payable} /></td><td><Tk v={u.stock_value} /></td>
                  <td className="num"><Link href={`/erp/orders?unit=${u.id}&status=request`}>{toBnDigits(u.open_requests)}</Link></td>
                  <td className="num"><Link href={`/erp/orders?unit=${u.id}&status=confirmed`}>{toBnDigits(u.pending_delivery)}</Link></td>
                  <td className="num"><Link href={`/erp/orders?unit=${u.id}&followup=1`}>{toBnDigits(u.followups_due)}</Link></td></tr>
              ))}</tbody>
            </table>
          </div>
        </>
      )}
      <div className="grid c2">
        <div className="card table-wrap"><h2 style={{ marginTop: 0 }}>বকেয়া ফলোআপ</h2>
          {due.length ? <table><tbody>{due.map((o) => <tr key={o.id}><td><Link href={`/erp/orders/${o.id}`}>{o.order_no}</Link><div className="muted">{o.contact_name}</div></td><td><DateTimeBn v={o.next_followup_at} /></td><td><Status s={o.status} /></td></tr>)}</tbody></table> : <p className="muted">কোনো বকেয়া ফলোআপ নেই</p>}
        </div>
        <div className="card table-wrap"><h2 style={{ marginTop: 0 }}>নতুন অনুরোধ</h2>
          {fresh.length ? <table><tbody>{fresh.map((o) => <tr key={o.id}><td><Link href={`/erp/orders/${o.id}`}>{o.order_no}</Link><div className="muted">{o.contact_name} · {o.unit_code ?? "ইউনিট নেই"}</div></td><td><Status s={o.source} kind="source" /></td><td><DateTimeBn v={o.created_at} /></td></tr>)}</tbody></table> : <p className="muted">নতুন অনুরোধ নেই</p>}
        </div>
      </div>
    </>
  );
}
