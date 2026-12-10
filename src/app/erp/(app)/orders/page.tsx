import Link from "next/link";
import { getPool } from "@/lib/db";
import { requireActor } from "@/lib/session";
import { listOrders, ORDER_STATUS_BN, DELIVERY_STATUS_BN, SOURCE_BN } from "@/services/orders";
import { unitsFor, staffOptions } from "@/services/lookups";
import { PageHead, Status, Tk, DateTimeBn, Empty } from "@/components/ui";

export const dynamic = "force-dynamic";

type SP = Promise<Record<string, string | undefined>>;
export default async function Orders({ searchParams }: { searchParams: SP }) {
  const a = await requireActor();
  const sp = await searchParams;
  const db = getPool();
  const [orders, units, staff] = await Promise.all([
    listOrders(db, a, { unitId: sp.unit ? Number(sp.unit) : undefined, assignedTo: sp.assigned ? Number(sp.assigned) : undefined, status: sp.status, deliveryStatus: sp.delivery, source: sp.source, from: sp.from, to: sp.to, followupDue: sp.followup === "1", search: sp.q }),
    unitsFor(db, a), staffOptions(db),
  ]);
  return (
    <>
      <PageHead title="অর্ডার তালিকা"><Link className="btn" href="/erp/orders/new">+ নতুন অর্ডার</Link></PageHead>
      <form className="card row" method="get">
        <div><label>খুঁজুন</label><input name="q" defaultValue={sp.q} placeholder="অর্ডার নং / নাম / মোবাইল / রেফারেন্স" /></div>
        <div><label>ইউনিট</label><select name="unit" defaultValue={sp.unit}><option value="">সব</option>{units.map((u) => <option key={u.id} value={u.id}>{u.code}</option>)}</select></div>
        <div><label>দায়িত্বপ্রাপ্ত</label><select name="assigned" defaultValue={sp.assigned}><option value="">সবাই</option>{staff.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}</select></div>
        <div><label>অর্ডারের অবস্থা</label><select name="status" defaultValue={sp.status}><option value="">সব</option>{Object.entries(ORDER_STATUS_BN).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
        <div><label>ডেলিভারি</label><select name="delivery" defaultValue={sp.delivery}><option value="">সব</option>{Object.entries(DELIVERY_STATUS_BN).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
        <div><label>উৎস</label><select name="source" defaultValue={sp.source}><option value="">সব</option>{Object.entries(SOURCE_BN).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
        <div><label>তারিখ থেকে</label><input type="date" name="from" defaultValue={sp.from} /></div>
        <div><label>পর্যন্ত</label><input type="date" name="to" defaultValue={sp.to} /></div>
        <div className="shrink"><label><input type="checkbox" name="followup" value="1" defaultChecked={sp.followup === "1"} style={{ width: "auto", minHeight: 0 }} /> বকেয়া ফলোআপ</label></div>
        <button className="btn">ফিল্টার</button>
      </form>
      <div className="card table-wrap">
        {orders.length === 0 ? <Empty /> : (
          <table>
            <thead><tr><th>অর্ডার</th><th>গ্রাহক</th><th>ইউনিট</th><th>উৎস</th><th>অবস্থা</th><th>ডেলিভারি</th><th>দায়িত্বপ্রাপ্ত</th><th>পরবর্তী ফলোআপ</th><th className="num">মূল্য</th></tr></thead>
            <tbody>{orders.map((o) => (
              <tr key={o.id}>
                <td><Link href={`/erp/orders/${o.id}`}><strong>{o.order_no}</strong></Link><div className="muted"><DateTimeBn v={o.created_at} /></div></td>
                <td>{o.contact_name}<div className="muted">{o.contact_phone}</div></td>
                <td>{o.unit_code ?? <span className="badge warn">নির্ধারিত নয়</span>}</td>
                <td><Status s={o.source} kind="source" /></td>
                <td><Status s={o.status} /></td>
                <td><Status s={o.delivery_status} kind="delivery" /></td>
                <td>{o.assignee_name ?? "—"}</td>
                <td>{o.next_followup_at ? <span className={o.followup_due ? "badge err" : ""}><DateTimeBn v={o.next_followup_at} /></span> : "—"}</td>
                <td><Tk v={o.total_amount} /></td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
    </>
  );
}
