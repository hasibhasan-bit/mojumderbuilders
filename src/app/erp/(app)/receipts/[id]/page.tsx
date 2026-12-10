import { getPool } from "@/lib/db";
import { requireActor } from "@/lib/session";
import { load } from "@/lib/page";
import { getReceipt } from "@/services/billing";
import Letterhead from "@/components/Letterhead";
import PrintButton from "@/components/PrintButton";
import { DateBn, Denied, Tk } from "@/components/ui";

export default async function ReceiptPrint({ params }: { params: Promise<{ id: string }> }) {
  const a = await requireActor();
  const { id } = await params;
  const r = await load(() => getReceipt(getPool(), a, Number(id)));
  if (r.error) return <Denied message={r.error} />;
  const x = r.data!;
  return (
    <div className="doc">
      <PrintButton />
      <Letterhead title="টাকা গ্রহণের রসিদ" no={x.receipt_no} unit={x.unit_name} />
      <p>তারিখ: <DateBn v={x.receipt_date} /></p>
      <p style={{ fontSize: "1.1rem" }}>জনাব/জনাবা <strong>{x.customer_name}</strong> ({x.customer_code}, {x.customer_phone}) এর নিকট হইতে <strong><Tk v={x.amount} /></strong> গ্রহণ করা হইল।</p>
      <p>মাধ্যম: {x.account_name}{x.reference ? ` · রেফারেন্স: ${x.reference}` : ""}{x.note ? ` · ${x.note}` : ""}</p>
      {x.allocations.length > 0 ? (
        <table><thead><tr><th>ইনভয়েস</th><th className="num">সমন্বয়</th></tr></thead>
          <tbody>{x.allocations.map((al: any) => <tr key={al.id}><td>{al.invoice_no}</td><td><Tk v={al.amount} /></td></tr>)}</tbody></table>
      ) : null}
      <p>অগ্রিম হিসেবে জমা (অসমন্বিত): <Tk v={x.unapplied} /></p>
      <div className="sign"><div>প্রদানকারী</div><div>গ্রহণকারী: {x.received_by}</div></div>
    </div>
  );
}
