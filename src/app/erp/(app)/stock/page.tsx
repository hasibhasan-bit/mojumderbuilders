import Link from "next/link";
import { getPool } from "@/lib/db";
import { requireActor } from "@/lib/session";
import { stockBalances } from "@/services/stock";
import { unitsFor } from "@/services/lookups";
import { can } from "@/lib/permissions";
import { PageHead, Qty, Tk, Empty } from "@/components/ui";

export const dynamic = "force-dynamic";
export default async function Stock({ searchParams }: { searchParams: Promise<{ unit?: string }> }) {
  const a = await requireActor();
  const sp = await searchParams;
  const db = getPool();
  const [rows, units] = await Promise.all([stockBalances(db, a, { unitId: sp.unit ? Number(sp.unit) : undefined }), unitsFor(db, a)]);
  const showCost = can(a, "report.view");
  return (
    <>
      <PageHead title="স্টক — হাতে / বরাদ্দ / উপলভ্য / পথে">
        <Link className="btn secondary" href="/erp/stock/adjustments">নষ্ট / গণনা</Link><Link className="btn secondary" href="/erp/transfers">স্থানান্তর</Link>
      </PageHead>
      <form className="card row"><div><label>ইউনিট</label><select name="unit" defaultValue={sp.unit}><option value="">সব</option>{units.map((u) => <option key={u.id} value={u.id}>{u.code}</option>)}</select></div><button className="btn">দেখুন</button></form>
      <div className="card table-wrap">{rows.length ? (
        <table><thead><tr><th>ইউনিট / গুদাম</th><th>পণ্য</th><th className="num">হাতে</th><th className="num">বরাদ্দ</th><th className="num">বিক্রয়যোগ্য</th><th className="num">পথে (আসছে)</th>{showCost && <><th className="num">গড় cost</th><th className="num">মূল্য</th></>}<th></th></tr></thead>
          <tbody>{rows.map((r) => <tr key={`${r.warehouse_id}-${r.product_id}`}><td>{r.unit_code}<div className="muted">{r.warehouse_name}</div></td><td>{r.name_bn}<div className="muted">{r.sku}</div></td>
            <td><Qty v={r.on_hand} u={r.base_uom} /></td><td><Qty v={r.allocated} /></td><td><strong><Qty v={r.available} /></strong></td><td><Qty v={r.in_transit} /></td>
            {showCost && <><td><Tk v={r.avg_cost} /></td><td><Tk v={r.stock_value} /></td></>}
            <td><Link href={`/erp/stock/movements?product=${r.product_id}&warehouse=${r.warehouse_id}`}>মুভমেন্ট</Link></td></tr>)}</tbody></table>
      ) : <Empty>এখনো কোনো স্টক নেই — প্রারম্ভিক স্টক import বা মাল গ্রহণ করুন।</Empty>}</div>
    </>
  );
}
