import Link from "next/link";
import { getPool } from "@/lib/db";
import { requireActor } from "@/lib/session";
import { stockMovements } from "@/services/stock";
import { PageHead, Qty, Tk, DateTimeBn, Empty } from "@/components/ui";

const TYPE_BN: Record<string, string> = { opening: "প্রারম্ভিক", purchase_receipt: "ক্রয় গ্রহণ", purchase_return: "ক্রয় ফেরত", sales_dispatch: "বিক্রয় চালান", sales_return: "বিক্রয় ফেরত", transfer_out: "স্থানান্তর প্রেরণ", transfer_in: "স্থানান্তর গ্রহণ", damage: "নষ্ট", adjustment: "গণনা সমন্বয়" };

export const dynamic = "force-dynamic";
export default async function Movements({ searchParams }: { searchParams: Promise<{ product?: string; warehouse?: string }> }) {
  const a = await requireActor();
  const sp = await searchParams;
  const rows = await stockMovements(getPool(), a, { productId: sp.product ? Number(sp.product) : undefined, warehouseId: sp.warehouse ? Number(sp.warehouse) : undefined });
  return (
    <>
      <PageHead title="স্টক মুভমেন্ট" back="/erp/stock" />
      <div className="card table-wrap">{rows.length ? (
        <table><thead><tr><th>সময়</th><th>গুদাম</th><th>পণ্য</th><th>ধরন</th><th className="num">পরিমাণ</th><th className="num">পরে হাতে</th><th className="num">cost</th><th>মূল ডকুমেন্ট</th></tr></thead>
          <tbody>{rows.map((m) => <tr key={m.id}><td><DateTimeBn v={m.at} /></td><td>{m.unit_code}</td><td>{m.product_name}</td><td>{TYPE_BN[m.movement_type]}</td><td><Qty v={m.qty_base} /></td><td><Qty v={m.balance_after} /></td><td><Tk v={m.value} /></td>
            <td>{m.doc_link ? <Link href={m.doc_link}>{m.doc_no}</Link> : m.doc_no}</td></tr>)}</tbody></table>
      ) : <Empty />}</div>
    </>
  );
}
