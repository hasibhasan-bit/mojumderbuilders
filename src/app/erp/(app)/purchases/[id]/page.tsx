import Link from "next/link";
import { getPool } from "@/lib/db";
import { requireActor } from "@/lib/session";
import { can } from "@/lib/permissions";
import { load } from "@/lib/page";
import { D } from "@/lib/num";
import { getPurchaseOrder } from "@/services/purchasing";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { PageHead, Status, Qty, Tk, DateBn, Denied } from "@/components/ui";
import { receiveAction, billAction } from "../../../actions";

export const dynamic = "force-dynamic";
export default async function PO({ params }: { params: Promise<{ id: string }> }) {
  const a = await requireActor();
  const { id } = await params;
  const r = await load(() => getPurchaseOrder(getPool(), a, Number(id)));
  if (r.error) return <Denied message={r.error} />;
  const po = r.data!;
  const unbilled = po.grn_lines.filter((l: any) => D(l.unbilled).gt(0));
  return (
    <>
      <PageHead title={`ক্রয় আদেশ ${po.po_no}`} back="/erp/purchases"><Status s={po.status} /></PageHead>
      <div className="card table-wrap"><p><Link href={`/erp/suppliers/${po.supplier_id}`}>{po.supplier_name}</Link> · {po.unit_code} · {po.warehouse_name} · <DateBn v={po.po_date} /></p>
        <table><thead><tr><th>পণ্য</th><th className="num">অর্ডার</th><th className="num">দর</th><th className="num">মূল্য</th><th className="num">গৃহীত (মূল একক)</th><th className="num">বাকি</th></tr></thead>
          <tbody>{po.lines.map((l: any) => <tr key={l.id}><td>{l.product_name}</td><td><Qty v={l.qty} u={l.uom_name} /></td><td><Tk v={l.rate} /></td><td><Tk v={l.amount} /></td><td><Qty v={l.received_base} /></td><td><Qty v={l.pending_qty} u={l.uom_name} /></td></tr>)}</tbody></table>
      </div>
      {can(a, "purchase.receive") && !["received", "closed", "cancelled"].includes(po.status) && (
        <ActionForm action={receiveAction} className="card">
          <h3 style={{ marginTop: 0 }}>মাল গ্রহণ (আংশিক হতে পারে)</h3>
          <input type="hidden" name="po_id" value={po.id} />
          {po.lines.filter((l: any) => D(l.pending_qty).gt(0)).map((l: any, i: number) => (
            <div className="row" key={l.id}><input type="hidden" name={`line_${i}_id`} value={l.id} /><div><label>{l.product_name} ({l.uom_name}) — বাকি {Number(l.pending_qty)}</label><input name={`line_${i}_qty`} inputMode="decimal" /></div></div>
          ))}
          <div className="grid c2"><div><label>তারিখ</label><input type="date" name="receipt_date" /></div><div><label>গাড়ি / চালান নোট</label><input name="vehicle_note" /></div></div>
          <SubmitButton>গ্রহণ পোস্ট</SubmitButton>
        </ActionForm>
      )}
      {can(a, "purchase.bill") && unbilled.length > 0 && (
        <ActionForm action={billAction} className="card">
          <h3 style={{ marginTop: 0 }}>সরবরাহকারীর বিল এন্ট্রি</h3>
          <input type="hidden" name="supplier_id" value={po.supplier_id} /><input type="hidden" name="unit_id" value={po.unit_id} />
          {unbilled.map((l: any, i: number) => (
            <div className="row" key={l.id}><input type="hidden" name={`line_${i}_id`} value={l.id} />
              <div style={{ flex: "2 1 200px" }}><label>{l.grn_no} · {l.product_name}</label><div className="muted">বিল বাকি {Number(l.unbilled)} (মূল একক), গৃহীত দর {Number(l.unit_cost)}</div></div>
              <div><label>পরিমাণ (মূল একক)</label><input name={`line_${i}_qty`} defaultValue={String(Number(l.unbilled))} inputMode="decimal" /></div>
              <div><label>বিলের দর (মূল এককে)</label><input name={`line_${i}_rate`} defaultValue={String(Number(l.unit_cost))} inputMode="decimal" /></div></div>
          ))}
          <div className="grid c4"><div><label>সরবরাহকারীর বিল নং</label><input name="supplier_ref" /></div><div><label>বিলের তারিখ</label><input type="date" name="bill_date" /></div><div><label>পরিশোধের শেষ তারিখ</label><input type="date" name="due_date" /></div>
            <div><label>অন্যান্য চার্জ</label><input name="charge_amount" inputMode="decimal" /></div><div><label>চার্জের বিবরণ</label><input name="charge_desc" /></div></div>
          <SubmitButton>বিল পোস্ট</SubmitButton>
        </ActionForm>
      )}
    </>
  );
}
