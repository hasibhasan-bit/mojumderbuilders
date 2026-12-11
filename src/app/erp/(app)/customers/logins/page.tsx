import Link from "next/link";
import { getPool } from "@/lib/db";
import { requireActor } from "@/lib/session";
import { can } from "@/lib/permissions";
import { AccountFilter, listAccounts } from "@/services/customerAccounts";
import { DateTimeBn, Denied, Empty, PageHead } from "@/components/ui";
import { toBnDigits } from "@/lib/bn";

export const dynamic = "force-dynamic";

const FILTERS: { key: AccountFilter; label: string; count: "total" | "active" | "disabled" | "default_password" | "unverified" }[] = [
  { key: "all", label: "সব", count: "total" },
  { key: "active", label: "চালু", count: "active" },
  { key: "disabled", label: "বন্ধ", count: "disabled" },
  { key: "default_password", label: "পাসওয়ার্ড বদলায়নি", count: "default_password" },
  { key: "unverified", label: "যাচাই হয়নি", count: "unverified" },
];

export default async function CustomerLogins({ searchParams }: { searchParams: Promise<{ q?: string; f?: string }> }) {
  const a = await requireActor();
  if (!can(a, "customer.view")) return <Denied message="গ্রাহক দেখার অনুমতি নেই" />;
  const sp = await searchParams;
  const filter = (FILTERS.find((f) => f.key === sp.f)?.key ?? "all") as AccountFilter;
  const { rows, counts } = await listAccounts(getPool(), a, { q: sp.q, filter });
  const href = (f: AccountFilter) => `/erp/customers/logins?f=${f}${sp.q ? `&q=${encodeURIComponent(sp.q)}` : ""}`;

  return (
    <>
      <PageHead title="গ্রাহক লগইন (ওয়েবসাইট)" back="/erp/customers" />
      <p className="muted" style={{ marginTop: 0 }}>
        এখানে যাঁরা ওয়েবসাইটে লগইন করেন তাঁদের সবার তালিকা। এঁদের রোল <b>গ্রাহক</b>: তাঁরা শুধু নিজের অর্ডার, ডেলিভারি, ইনভয়েস ও জমার হিসাব দেখতে পান, ERP-তে ঢুকতে পারেন না।
        লগইন চালু/বন্ধ, যাচাই বা পাসওয়ার্ড রিসেট করতে নামের উপর ক্লিক করুন।
      </p>
      <div className="card row" style={{ flexWrap: "wrap", gap: 8 }}>
        {FILTERS.map((f) => (
          <Link key={f.key} href={href(f.key)} className={f.key === filter ? "btn small" : "btn small secondary"}>
            {f.label} ({toBnDigits(String(counts[f.count]))})
          </Link>
        ))}
      </div>
      <form className="card row">
        <input type="hidden" name="f" value={filter} />
        <div><input name="q" defaultValue={sp.q} placeholder="নাম / মোবাইল" /></div>
        <button className="btn">খুঁজুন</button>
      </form>
      <div className="card table-wrap">{rows.length ? (
        <table>
          <thead><tr><th>নাম</th><th>মোবাইল</th><th>রোল</th><th>লগইন</th><th>যাচাই</th><th>পাসওয়ার্ড</th><th className="num">অর্ডার</th><th>শেষ লগইন</th><th>খুলেছেন</th></tr></thead>
          <tbody>{rows.map((r) => {
            const link = r.customer_id ? `/erp/customers/${r.customer_id}` : r.order_id ? `/erp/orders/${r.order_id}` : null;
            return (
              <tr key={r.id}>
                <td>
                  {link ? <Link href={link}>{r.name}</Link> : r.name}
                  {r.customer_code ? <div className="muted">{r.customer_code}</div> : <div className="muted">গ্রাহক রেকর্ড নেই</div>}
                </td>
                <td>{r.phone}</td>
                <td><span className="badge">গ্রাহক</span></td>
                <td>{r.disabled ? <span className="badge err">বন্ধ</span> : <span className="badge ok">চালু</span>}</td>
                <td>{r.verified ? <span className="badge info">যাচাইকৃত</span> : <span className="badge warn">যাচাই হয়নি</span>}</td>
                <td>{r.password_is_default ? <span className="badge warn">মোবাইল নম্বর</span> : "নিজের দেওয়া"}</td>
                <td className="num">{toBnDigits(String(r.orders))}</td>
                <td>{r.last_login_at ? <DateTimeBn v={r.last_login_at} /> : <span className="muted">কখনো না</span>}</td>
                <td>{r.created_by_name ?? <span className="muted">গ্রাহক নিজে</span>}<div className="muted"><DateTimeBn v={r.created_at} /></div></td>
              </tr>
            );
          })}</tbody>
        </table>
      ) : <Empty />}</div>
    </>
  );
}
