import Link from "next/link";
import { getPool } from "@/lib/db";
import { requireActor } from "@/lib/session";
import { searchCustomers } from "@/services/customers";
import { PageHead, Tk, Empty } from "@/components/ui";

export const dynamic = "force-dynamic";
export default async function Customers({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const a = await requireActor();
  const sp = await searchParams;
  const rows = await searchCustomers(getPool(), a, sp.q);
  return (
    <>
      <PageHead title="গ্রাহক"><Link className="btn secondary" href="/erp/customers/logins">গ্রাহক লগইন তালিকা</Link> <Link className="btn" href="/erp/customers/new">+ নতুন গ্রাহক</Link></PageHead>
      <form className="card row"><div><input name="q" defaultValue={sp.q} placeholder="নাম / কোড / মোবাইল" /></div><button className="btn">খুঁজুন</button></form>
      <div className="card table-wrap">{rows.length ? (
        <table><thead><tr><th>কোড</th><th>নাম</th><th>মোবাইল</th><th>এলাকা</th><th className="num">ক্রেডিট সীমা</th><th className="num">পাওনা</th><th className="num">অগ্রিম</th></tr></thead>
          <tbody>{rows.map((c) => <tr key={c.id}><td>{c.code}</td><td><Link href={`/erp/customers/${c.id}`}>{c.name}</Link></td><td>{c.phone}</td><td>{c.area ?? "—"}</td><td><Tk v={c.credit_limit} /></td><td><Tk v={c.receivable} /></td><td><Tk v={c.advance} /></td></tr>)}</tbody></table>
      ) : <Empty />}</div>
      <p className="muted">তালিকার পাওনা/অগ্রিম সব ইউনিটের সমষ্টি; প্রোফাইলে আপনার অনুমোদিত ইউনিটের হিসাব দেখায়।</p>
    </>
  );
}
