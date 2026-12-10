import Link from "next/link";
import { getPool } from "@/lib/db";
import { requireActor } from "@/lib/session";
import { can } from "@/lib/permissions";
import { listProducts } from "@/services/catalog";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { PageHead, Tk } from "@/components/ui";
import { categoryAction } from "../../actions";

export const dynamic = "force-dynamic";
export default async function Products() {
  const a = await requireActor();
  const rows = await listProducts(getPool());
  return (
    <>
      <PageHead title="পণ্য তালিকা">{can(a, "catalog.manage") && <Link className="btn" href="/erp/products/new">+ নতুন পণ্য</Link>}</PageHead>
      <div className="card table-wrap"><table>
        <thead><tr><th>SKU</th><th>নাম</th><th>ক্যাটাগরি</th><th>ব্র্যান্ড</th><th>গ্রেড / সাইজ</th><th>মূল একক</th><th>ওয়েবসাইট</th><th className="num">প্রকাশিত দর</th></tr></thead>
        <tbody>{rows.map((p) => <tr key={p.id}><td>{p.sku}</td><td>{can(a, "catalog.manage") ? <Link href={`/erp/products/${p.id}`}>{p.name_bn}</Link> : p.name_bn}</td><td>{p.category}</td><td>{p.brand ?? "—"}</td><td>{[p.grade, p.size].filter(Boolean).join(" / ") || "—"}</td><td>{p.base_uom}</td>
          <td>{p.is_public ? <span className="badge ok">হ্যাঁ</span> : <span className="badge">না</span>}</td><td>{p.show_price ? <Tk v={p.public_price} /> : <span className="muted">গোপন</span>}</td></tr>)}</tbody>
      </table></div>
      {can(a, "catalog.manage") && <ActionForm action={categoryAction} className="card row"><div><label>নতুন ক্যাটাগরি</label><input name="name_bn" /></div><div className="shrink"><label>ক্রম</label><input name="sort" inputMode="numeric" /></div><SubmitButton className="btn small">যোগ</SubmitButton></ActionForm>}
    </>
  );
}
