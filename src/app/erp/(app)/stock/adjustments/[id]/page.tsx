import { getPool } from "@/lib/db";
import { requireActor } from "@/lib/session";
import { can } from "@/lib/permissions";
import { load } from "@/lib/page";
import { getAdjustment } from "@/services/stock";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { PageHead, Status, Qty, Denied } from "@/components/ui";
import { approveAdjustmentAction } from "../../../../actions";

export default async function Adj({ params }: { params: Promise<{ id: string }> }) {
  const a = await requireActor();
  const { id } = await params;
  const r = await load(() => getAdjustment(getPool(), a, Number(id)));
  if (r.error) return <Denied message={r.error} />;
  const x = r.data!;
  return (
    <>
      <PageHead title={`${x.kind === "damage" ? "নষ্ট মাল" : "স্টক গণনা"} ${x.adj_no}`} back="/erp/stock/adjustments"><Status s={x.status} /></PageHead>
      <div className="card"><p>গুদাম: {x.warehouse_name} · কারণ: {x.reason}</p>
        <table><thead><tr><th>পণ্য</th>{x.kind === "count" && <th className="num">গণনাকৃত</th>}<th className="num">পরিবর্তন</th></tr></thead>
          <tbody>{x.lines.map((l: any) => <tr key={l.id}><td>{l.name_bn}</td>{x.kind === "count" && <td><Qty v={l.counted_base} u={l.base_uom} /></td>}<td><Qty v={l.qty_delta_base} u={l.base_uom} /></td></tr>)}</tbody></table>
        {x.status === "draft" && can(a, "stock.adjust.approve") && <ActionForm action={approveAdjustmentAction}><input type="hidden" name="id" value={x.id} /><SubmitButton confirm="অনুমোদন দিলে স্টক ও হিসাব বদলাবে।">অনুমোদন ও পোস্ট</SubmitButton></ActionForm>}
      </div>
    </>
  );
}
