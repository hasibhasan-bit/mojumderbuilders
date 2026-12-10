import Link from "next/link";
import { getPool } from "@/lib/db";
import { requireActor } from "@/lib/session";
import { can } from "@/lib/permissions";
import { plain } from "@/lib/page";
import { listTransfers } from "@/services/stock";
import { warehousesFor, allWarehouses, productOptions, openTrips } from "@/services/lookups";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import LinesInput from "@/components/LinesInput";
import { PageHead, Status, Qty, DateBn, Empty } from "@/components/ui";
import { transferAction } from "../../actions";

export const dynamic = "force-dynamic";
export default async function Transfers() {
  const a = await requireActor();
  const db = getPool();
  const [rows, mine, all, products, trips] = await Promise.all([listTransfers(db, a), warehousesFor(db, a), allWarehouses(db), productOptions(db), openTrips(db, a)]);
  return (
    <>
      <PageHead title="আন্তঃইউনিট স্থানান্তর" />
      {can(a, "stock.transfer.send") && (
        <ActionForm action={transferAction} className="card">
          <div className="grid c3">
            <div><label>উৎস গুদাম</label><select name="from">{mine.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></div>
            <div><label>গন্তব্য গুদাম</label><select name="to">{all.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></div>
            <div><label>ট্রিপ (ঐচ্ছিক)</label><select name="trip_id"><option value="">—</option>{trips.map((t) => <option key={t.id} value={t.id}>{t.trip_no} · {t.reg_no}</option>)}</select></div>
          </div>
          <LinesInput products={plain(products) as any} withUom={false} />
          <label>নোট</label><input name="notes" />
          <SubmitButton>খসড়া স্থানান্তর</SubmitButton>
        </ActionForm>
      )}
      <div className="card table-wrap">{rows.length ? <table><thead><tr><th>নং</th><th>থেকে</th><th>প্রতি</th><th>অবস্থা</th><th className="num">পথে</th><th>তারিখ</th></tr></thead>
        <tbody>{rows.map((t) => <tr key={t.id}><td><Link href={`/erp/transfers/${t.id}`}>{t.transfer_no}</Link></td><td>{t.from_name}</td><td>{t.to_name}</td><td><Status s={t.status} /></td><td><Qty v={t.in_transit_qty} /></td><td><DateBn v={t.created_at} /></td></tr>)}</tbody></table> : <Empty />}</div>
    </>
  );
}
