import Link from "next/link";
import { getPool } from "@/lib/db";
import { requireActor } from "@/lib/session";
import { load } from "@/lib/page";
import { getInvoice } from "@/services/billing";
import Letterhead from "@/components/Letterhead";
import PrintButton from "@/components/PrintButton";
import { Qty, DateBn, Denied, Tk } from "@/components/ui";

export default async function InvoicePrint({ params }: { params: Promise<{ id: string }> }) {
  const a = await requireActor();
  const { id } = await params;
  const r = await load(() => getInvoice(getPool(), a, Number(id)));
  if (r.error) return <Denied message={r.error} />;
  const i = r.data!;
  return (
    <div className="doc">
      <div className="no-print row"><PrintButton />{i.order_id && <Link href={`/erp/orders/${i.order_id}`}>অর্ডারে ফিরুন</Link>}</div>
      <Letterhead title="ইনভয়েস / বিল" no={i.invoice_no} unit={i.unit_name} />
      <div className="grid c2">
        <p>গ্রাহক: <strong>{i.customer_name}</strong> ({i.customer_code})<br />মোবাইল: {i.customer_phone}<br />ঠিকানা: {i.delivery_address ?? i.customer_address}</p>
        <p>তারিখ: <DateBn v={i.invoice_date} /><br />অর্ডার: {i.order_no ?? "—"}<br />চালান: {i.challans.map((c: any) => c.challan_no).join(", ") || "—"}<br />শেষ তারিখ: <DateBn v={i.due_date} /></p>
      </div>
      <table><thead><tr><th>#</th><th>বিবরণ</th><th className="num">পরিমাণ</th><th className="num">দর</th><th className="num">মূল্য</th></tr></thead>
        <tbody>{i.lines.map((l: any, n: number) => <tr key={l.id}><td>{n + 1}</td><td>{l.description}</td><td><Qty v={l.qty} u={l.uom_name} /></td><td><Tk v={l.rate} /></td><td><Tk v={l.amount} /></td></tr>)}</tbody>
        <tfoot>
          <tr><td colSpan={4} className="right">উপমোট</td><td><Tk v={i.subtotal} /></td></tr>
          <tr><td colSpan={4} className="right">পরিবহন ভাড়া</td><td><Tk v={i.freight} /></td></tr>
          {Number(i.discount) > 0 && <tr><td colSpan={4} className="right">ছাড়</td><td>-<Tk v={i.discount} /></td></tr>}
          <tr><td colSpan={4} className="right">সর্বমোট</td><td><Tk v={i.total} /></td></tr>
          {i.allocations.map((al: any) => <tr key={al.id}><td colSpan={4} className="right">সমন্বয়: {al.source_no} (<DateBn v={al.alloc_date} />)</td><td>-<Tk v={al.amount} /></td></tr>)}
          <tr><td colSpan={4} className="right">বকেয়া</td><td><Tk v={i.outstanding} /></td></tr>
        </tfoot></table>
      <div className="sign"><div>গ্রাহকের স্বাক্ষর</div><div>হিসাবরক্ষক</div></div>
    </div>
  );
}
