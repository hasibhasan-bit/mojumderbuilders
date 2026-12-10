import { getPool, maybeOne, q } from "@/lib/db";
import { requireActor } from "@/lib/session";
import { load } from "@/lib/page";
import { loadOrderForActor } from "@/services/orders";
import { NotFoundError } from "@/lib/errors";
import Letterhead from "@/components/Letterhead";
import PrintButton from "@/components/PrintButton";
import { Tk, Qty, DateBn, Denied } from "@/components/ui";

export default async function QuotePrint({ params }: { params: Promise<{ id: string }> }) {
  const a = await requireActor();
  const { id } = await params;
  const db = getPool();
  const r = await load(async () => {
    const qt = await maybeOne(db, "select * from quotations where id=$1", [Number(id)]);
    if (!qt) throw new NotFoundError();
    const o = await loadOrderForActor(db, a, qt.order_id);
    const unit = await maybeOne(db, "select name_bn from units where id=$1", [o.unit_id]);
    const lines = await q(db, "select ql.*, p.name_bn, u.name_bn as uom_name from quotation_lines ql join products p on p.id=ql.product_id join uoms u on u.code=ql.uom where quotation_id=$1 order by ql.id", [qt.id]);
    return { qt, o, unit, lines };
  });
  if (r.error) return <Denied message={r.error} />;
  const { qt, o, unit, lines } = r.data!;
  return (
    <div className="doc">
      <PrintButton />
      <Letterhead title="কোটেশন" no={qt.quote_no} unit={unit?.name_bn} />
      <p>প্রতি: <strong>{o.contact_name}</strong>, {o.contact_phone}<br />ঠিকানা: {o.delivery_address}<br />অর্ডার: {o.order_no} · তারিখ: <DateBn v={qt.created_at} /> · মেয়াদ: <DateBn v={qt.valid_until} /></p>
      <table><thead><tr><th>#</th><th>পণ্য</th><th className="num">পরিমাণ</th><th className="num">দর</th><th className="num">মূল্য</th></tr></thead>
        <tbody>{lines.map((l, i) => <tr key={l.id}><td>{i + 1}</td><td>{l.name_bn}</td><td><Qty v={l.qty} u={l.uom_name} /></td><td><Tk v={l.rate} /></td><td><Tk v={l.amount} /></td></tr>)}</tbody>
        <tfoot>
          <tr><td colSpan={4} className="right">উপমোট</td><td><Tk v={qt.subtotal} /></td></tr>
          <tr><td colSpan={4} className="right">পরিবহন খরচ</td><td><Tk v={qt.transport_charge} /></td></tr>
          {Number(qt.discount) > 0 && <tr><td colSpan={4} className="right">ছাড়</td><td>-<Tk v={qt.discount} /></td></tr>}
          <tr><td colSpan={4} className="right">সর্বমোট</td><td><Tk v={qt.total} /></td></tr>
        </tfoot></table>
      {qt.delivery_estimate && <p>সম্ভাব্য ডেলিভারি: {qt.delivery_estimate}</p>}
      {qt.notes && <p>{qt.notes}</p>}
      <p className="muted">দর স্টক ও বাজার পরিস্থিতি সাপেক্ষে মেয়াদের মধ্যে প্রযোজ্য। সম্মতির পর অর্ডার নিশ্চিত করা হবে।</p>
      <div className="sign"><div>গ্রাহকের স্বাক্ষর</div><div>মজুমদার বিল্ডার্সের পক্ষে</div></div>
    </div>
  );
}
