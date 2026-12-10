import Link from "next/link";
import { getPool } from "@/lib/db";
import { requireActor } from "@/lib/session";
import { can } from "@/lib/permissions";
import { plain } from "@/lib/page";
import { listAdjustments } from "@/services/stock";
import { warehousesFor, productOptions } from "@/services/lookups";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import LinesInput from "@/components/LinesInput";
import { PageHead, Status, DateBn, Empty } from "@/components/ui";
import { adjustmentAction } from "../../../actions";

export const dynamic = "force-dynamic";
export default async function Adjustments() {
  const a = await requireActor();
  const db = getPool();
  const [rows, whs, products] = await Promise.all([listAdjustments(db, a), warehousesFor(db, a), productOptions(db)]);
  return (
    <>
      <PageHead title="নষ্ট মাল ও স্টক গণনা" back="/erp/stock" />
      {can(a, "stock.adjust") && (
        <ActionForm action={adjustmentAction} className="card">
          <div className="grid c3">
            <div><label>ধরন</label><select name="kind"><option value="damage">নষ্ট / ক্ষতি (পরিমাণ)</option><option value="count">সরেজমিন গণনা (গণনাকৃত মোট)</option></select></div>
            <div><label>গুদাম</label><select name="warehouse_id">{whs.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></div>
            <div><label>কারণ *</label><input name="reason" required /></div>
          </div>
          <LinesInput products={plain(products) as any} withUom={false} qtyLabel="পরিমাণ / গণনা" />
          <p className="muted">খসড়া তৈরি হবে; অন্য একজন অনুমোদনকারী (হিসাব/ম্যানেজার) অনুমোদন দিলে স্টক ও হিসাব বদলাবে।</p>
          <SubmitButton>খসড়া তৈরি</SubmitButton>
        </ActionForm>
      )}
      <div className="card table-wrap">{rows.length ? <table><thead><tr><th>নং</th><th>ধরন</th><th>গুদাম</th><th>কারণ</th><th>তৈরি</th><th>অবস্থা</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.id}><td><Link href={`/erp/stock/adjustments/${r.id}`}>{r.adj_no}</Link></td><td>{r.kind === "damage" ? "নষ্ট" : "গণনা"}</td><td>{r.warehouse_name}</td><td>{r.reason}</td><td>{r.created_by_name} · <DateBn v={r.created_at} /></td><td><Status s={r.status} /></td></tr>)}</tbody></table> : <Empty />}</div>
    </>
  );
}
