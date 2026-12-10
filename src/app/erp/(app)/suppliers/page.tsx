import Link from "next/link";
import { getPool } from "@/lib/db";
import { requireActor } from "@/lib/session";
import { can } from "@/lib/permissions";
import { listSuppliers } from "@/services/purchasing";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { PageHead, Tk, Empty } from "@/components/ui";
import { supplierAction } from "../../actions";

export const dynamic = "force-dynamic";
export default async function Suppliers() {
  const a = await requireActor();
  const rows = await listSuppliers(getPool(), a);
  return (
    <>
      <PageHead title="সরবরাহকারী" />
      {can(a, "supplier.edit") && <ActionForm action={supplierAction} className="card row"><div><label>নাম</label><input name="name" required /></div><div><label>মোবাইল</label><input name="phone" /></div><div><label>ঠিকানা</label><input name="address" /></div><SubmitButton>যোগ করুন</SubmitButton></ActionForm>}
      <div className="card table-wrap">{rows.length ? <table><thead><tr><th>কোড</th><th>নাম</th><th>মোবাইল</th><th className="num">দেনা</th><th className="num">অগ্রিম</th></tr></thead>
        <tbody>{rows.map((s) => <tr key={s.id}><td>{s.code}</td><td><Link href={`/erp/suppliers/${s.id}`}>{s.name}</Link></td><td>{s.phone ?? "—"}</td><td><Tk v={s.payable} /></td><td><Tk v={s.advance} /></td></tr>)}</tbody></table> : <Empty />}</div>
    </>
  );
}
