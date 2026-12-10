import { getPool } from "@/lib/db";
import { requireActor } from "@/lib/session";
import { can, canUnit } from "@/lib/permissions";
import { load } from "@/lib/page";
import { D } from "@/lib/num";
import { getTransfer } from "@/services/stock";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { PageHead, Status, Qty, Denied } from "@/components/ui";
import { dispatchTransferAction, receiveTransferAction } from "../../../actions";

export default async function TransferPage({ params }: { params: Promise<{ id: string }> }) {
  const a = await requireActor();
  const { id } = await params;
  const r = await load(() => getTransfer(getPool(), a, Number(id)));
  if (r.error) return <Denied message={r.error} />;
  const t = r.data!;
  return (
    <>
      <PageHead title={`স্থানান্তর ${t.transfer_no}`} back="/erp/transfers"><Status s={t.status} /></PageHead>
      <div className="card table-wrap"><p>{t.from_name} → {t.to_name}</p>
        <table><thead><tr><th>পণ্য</th><th className="num">পরিমাণ</th><th className="num">প্রেরিত</th><th className="num">গৃহীত</th><th className="num">পথে</th></tr></thead>
          <tbody>{t.lines.map((l: any) => <tr key={l.id}><td>{l.name_bn}</td><td><Qty v={l.qty_base} u={l.base_uom} /></td><td><Qty v={l.sent_base} /></td><td><Qty v={l.received_base} /></td><td><strong><Qty v={l.in_transit} /></strong></td></tr>)}</tbody></table>
      </div>
      {t.status === "draft" && can(a, "stock.transfer.send") && canUnit(a, t.from_unit_id) && (
        <ActionForm action={dispatchTransferAction} className="card"><input type="hidden" name="transfer_id" value={t.id} /><SubmitButton confirm="প্রেরণ করলে উৎসের স্টক কমবে।">ধাপ ১: উৎস থেকে প্রেরণ</SubmitButton></ActionForm>
      )}
      {["in_transit", "partially_received"].includes(t.status) && can(a, "stock.transfer.receive") && canUnit(a, t.to_unit_id) && (
        <ActionForm action={receiveTransferAction} className="card" idempotent>
          <h3 style={{ marginTop: 0 }}>ধাপ ২: গন্তব্যে গ্রহণ</h3>
          <input type="hidden" name="transfer_id" value={t.id} />
          {t.lines.filter((l: any) => D(l.in_transit).gt(0)).map((l: any, i: number) => (
            <div className="row" key={l.id}><input type="hidden" name={`line_${i}_id`} value={l.id} /><div><label>{l.name_bn} ({l.base_uom})</label><input name={`line_${i}_qty`} defaultValue={String(Number(l.in_transit))} inputMode="decimal" /></div></div>
          ))}
          <SubmitButton>গ্রহণ রেকর্ড</SubmitButton>
        </ActionForm>
      )}
    </>
  );
}
