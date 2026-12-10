import { getPool } from "@/lib/db";
import { requireActor } from "@/lib/session";
import { load } from "@/lib/page";
import { getChallan } from "@/services/delivery";
import Letterhead from "@/components/Letterhead";
import PrintButton from "@/components/PrintButton";
import { Qty, DateBn, Denied, Status, Tk } from "@/components/ui";
import Link from "next/link";

export default async function ChallanPrint({ params }: { params: Promise<{ id: string }> }) {
  const a = await requireActor();
  const { id } = await params;
  const r = await load(() => getChallan(getPool(), a, Number(id)));
  if (r.error) return <Denied message={r.error} />;
  const c = r.data!;
  return (
    <div className="doc">
      <div className="no-print row"><PrintButton /><Link href={`/erp/orders/${c.order_id}`}>অর্ডারে ফিরুন</Link> <Status s={c.status} /></div>
      <Letterhead title="ডেলিভারি চালান" no={c.challan_no} unit={c.unit_name} />
      {c.status !== "posted" && <p className="alert warn">এই চালান এখনো পোস্ট হয়নি ({c.status})।</p>}
      <div className="grid c2">
        <p>গ্রাহক: <strong>{c.customer_name ?? c.contact_name}</strong><br />মোবাইল: {c.customer_phone ?? c.contact_phone}<br />ঠিকানা: {c.delivery_address}</p>
        <p>অর্ডার: {c.order_no}<br />তারিখ: <DateBn v={c.challan_date} /><br />গুদাম: {c.warehouse_name}<br />গাড়ি: {c.reg_no ?? "—"} · ড্রাইভার: {c.driver_name ?? "—"} {c.driver_phone ?? ""}<br />ট্রিপ: {c.trip_no ?? "—"} · ভাড়া: <Tk v={c.freight_charge} /></p>
      </div>
      <table><thead><tr><th>#</th><th>পণ্য</th><th className="num">পরিমাণ</th></tr></thead>
        <tbody>{c.lines.map((l: any, i: number) => <tr key={l.id}><td>{i + 1}</td><td>{l.name_bn} <span className="muted">{l.sku}</span></td><td><Qty v={l.qty} u={l.uom_name} /></td></tr>)}</tbody></table>
      <p className="muted">মাল বুঝে পেয়ে স্বাক্ষর করুন। গণনায় পার্থক্য থাকলে ড্রাইভারের সামনে লিখে দিন।</p>
      <div className="sign"><div>গ্রহীতার স্বাক্ষর</div><div>ড্রাইভার</div><div>স্টোর</div></div>
    </div>
  );
}
