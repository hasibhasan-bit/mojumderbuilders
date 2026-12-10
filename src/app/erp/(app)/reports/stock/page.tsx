import { getPool } from "@/lib/db";
import { requireActor } from "@/lib/session";
import { load } from "@/lib/page";
import { D } from "@/lib/num";
import { stockValuation } from "@/services/reports";
import { PageHead, Tk, Qty, Denied } from "@/components/ui";

export const dynamic = "force-dynamic";
export default async function StockValuation() {
  const a = await requireActor();
  const r = await load(() => stockValuation(getPool(), a));
  if (r.error) return <Denied message={r.error} />;
  const { rows, gl } = r.data!;
  const total = rows.reduce((s, x) => s.plus(x.stock_value), D(0));
  const glTotal = gl.reduce((s, x) => s.plus(x.bal), D(0));
  return (
    <>
      <PageHead title="মজুদ মূল্যায়ন (moving weighted average)" back="/erp/reports" />
      <div className={`alert ${total.eq(glTotal) ? "ok" : "err"}`}>স্টক মূল্য <Tk v={total.toFixed(2)} /> · হিসাবের Inventory <Tk v={glTotal.toFixed(2)} /> {total.eq(glTotal) ? "— মিলেছে" : "— মেলেনি, যাচাই করুন"}</div>
      <div className="card table-wrap"><table><thead><tr><th>ইউনিট</th><th>গুদাম</th><th>পণ্য</th><th className="num">হাতে</th><th className="num">বরাদ্দ</th><th className="num">গড় cost</th><th className="num">মূল্য</th></tr></thead>
        <tbody>{rows.map((x, i) => <tr key={i}><td>{x.unit_code}</td><td>{x.warehouse_name}</td><td>{x.name_bn}</td><td><Qty v={x.on_hand} u={x.base_uom} /></td><td><Qty v={x.allocated} /></td><td><Tk v={x.avg_cost} /></td><td><Tk v={x.stock_value} /></td></tr>)}</tbody>
        <tfoot><tr><td colSpan={6}>মোট</td><td><Tk v={total.toFixed(2)} /></td></tr></tfoot></table></div>
    </>
  );
}
