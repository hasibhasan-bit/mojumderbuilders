import Link from "next/link";
import { getPool } from "@/lib/db";
import { requireActor } from "@/lib/session";
import { can } from "@/lib/permissions";
import { listPurchaseOrders } from "@/services/purchasing";
import { PageHead, Status, Tk, DateBn, Empty } from "@/components/ui";

export const dynamic = "force-dynamic";
export default async function Purchases() {
  const a = await requireActor();
  const rows = await listPurchaseOrders(getPool(), a);
  return (
    <>
      <PageHead title="ক্রয় আদেশ">{can(a, "purchase.order") && <Link className="btn" href="/erp/purchases/new">+ নতুন ক্রয় আদেশ</Link>}<Link className="btn secondary" href="/erp/suppliers">সরবরাহকারী</Link></PageHead>
      <div className="card table-wrap">{rows.length ? <table><thead><tr><th>PO</th><th>তারিখ</th><th>সরবরাহকারী</th><th>ইউনিট</th><th className="num">মোট</th><th>অবস্থা</th></tr></thead>
        <tbody>{rows.map((p) => <tr key={p.id}><td><Link href={`/erp/purchases/${p.id}`}>{p.po_no}</Link></td><td><DateBn v={p.po_date} /></td><td><Link href={`/erp/suppliers/${p.supplier_id}`}>{p.supplier_name}</Link></td><td>{p.unit_code}</td><td><Tk v={p.total} /></td><td><Status s={p.status} /></td></tr>)}</tbody></table> : <Empty />}</div>
    </>
  );
}
