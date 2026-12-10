import Link from "next/link";
import { getPool } from "@/lib/db";
import { requireActor } from "@/lib/session";
import { listInvoices } from "@/services/billing";
import { PageHead, Tk, DateBn, Empty } from "@/components/ui";

export const dynamic = "force-dynamic";
export default async function Invoices({ searchParams }: { searchParams: Promise<{ open?: string }> }) {
  const a = await requireActor();
  const sp = await searchParams;
  const rows = await listInvoices(getPool(), a, { openOnly: sp.open === "1" });
  return (
    <>
      <PageHead title="ইনভয়েস"><Link className="btn secondary" href={sp.open === "1" ? "/erp/invoices" : "/erp/invoices?open=1"}>{sp.open === "1" ? "সব দেখুন" : "শুধু বকেয়া"}</Link></PageHead>
      <div className="card table-wrap">{rows.length ? (
        <table><thead><tr><th>ইনভয়েস</th><th>তারিখ</th><th>গ্রাহক</th><th>ইউনিট</th><th className="num">মোট</th><th className="num">সমন্বিত</th><th className="num">বকেয়া</th></tr></thead>
          <tbody>{rows.map((i) => <tr key={i.id}><td><Link href={`/erp/invoices/${i.id}`}>{i.invoice_no}</Link></td><td><DateBn v={i.invoice_date} /></td><td><Link href={`/erp/customers/${i.customer_id}`}>{i.customer_name}</Link></td><td>{i.unit_code}</td><td><Tk v={i.total} /></td><td><Tk v={i.settled} /></td><td><Tk v={i.outstanding} /></td></tr>)}</tbody></table>
      ) : <Empty />}</div>
    </>
  );
}
