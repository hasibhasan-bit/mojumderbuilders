import Link from "next/link";
import { requireActor } from "@/lib/session";
import { can, Perm, ROLE_LABELS } from "@/lib/permissions";
import { logoutAction } from "../login/actions";

const NAV: { sec: string; items: { href: string; label: string; perm: Perm }[] }[] = [
  { sec: "বিক্রয়", items: [
    { href: "/erp", label: "ড্যাশবোর্ড", perm: "order.view" },
    { href: "/erp/orders", label: "অর্ডার", perm: "order.view" },
    { href: "/erp/orders/new", label: "নতুন অর্ডার এন্ট্রি", perm: "order.edit" },
    { href: "/erp/customers", label: "গ্রাহক", perm: "customer.view" },
    { href: "/erp/customers/logins", label: "গ্রাহক লগইন", perm: "customer.view" },
    { href: "/erp/invoices", label: "ইনভয়েস", perm: "order.view" },
    { href: "/erp/receipts", label: "টাকা গ্রহণ", perm: "receipt.create" },
  ] },
  { sec: "মজুদ ও ক্রয়", items: [
    { href: "/erp/stock", label: "স্টক", perm: "stock.view" },
    { href: "/erp/stock/movements", label: "স্টক মুভমেন্ট", perm: "stock.view" },
    { href: "/erp/stock/adjustments", label: "নষ্ট / গণনা", perm: "stock.view" },
    { href: "/erp/transfers", label: "ইউনিট স্থানান্তর", perm: "stock.view" },
    { href: "/erp/purchases", label: "ক্রয়", perm: "purchase.view" },
    { href: "/erp/suppliers", label: "সরবরাহকারী", perm: "purchase.view" },
    { href: "/erp/products", label: "পণ্য তালিকা", perm: "stock.view" },
  ] },
  { sec: "পরিবহন ও হিসাব", items: [
    { href: "/erp/fleet", label: "গাড়ি ও ট্রিপ", perm: "fleet.view" },
    { href: "/erp/accounts", label: "হিসাব / খতিয়ান", perm: "ledger.view" },
    { href: "/erp/reports", label: "রিপোর্ট", perm: "report.view" },
  ] },
  { sec: "সেটআপ", items: [
    { href: "/erp/imports", label: "ডেটা ইমপোর্ট", perm: "import.manage" },
    { href: "/erp/users", label: "ব্যবহারকারী", perm: "user.manage" },
    { href: "/erp/audit", label: "অডিট লগ", perm: "audit.view" },
  ] },
];

export default async function ErpLayout({ children }: { children: React.ReactNode }) {
  const actor = await requireActor();
  const nav = NAV.map((s) => ({ ...s, items: s.items.filter((i) => can(actor, i.perm)) })).filter((s) => s.items.length);
  return (
    <div className="shell">
      <aside className="side">
        <div style={{ padding: ".2rem .6rem .6rem", fontWeight: 700 }}>মজুমদার বিল্ডার্স</div>
        {nav.map((s) => (
          <div key={s.sec}><div className="sec">{s.sec}</div>{s.items.map((i) => <Link key={i.href} href={i.href}>{i.label}</Link>)}</div>
        ))}
        <div className="sec">ব্যবহারকারী</div>
        <div style={{ padding: "0 .6rem", fontSize: ".9rem" }}>{actor.fullName}<br /><span style={{ opacity: .7 }}>{ROLE_LABELS[actor.role]} · {actor.allUnits ? "সব ইউনিট" : actor.unitIds.map((u) => `MBM${u}`).join(", ")}</span></div>
        <form action={logoutAction} style={{ padding: ".6rem" }}><button className="btn secondary small">লগআউট</button></form>
      </aside>
      <div className="main">
        <details className="mobile-nav card">
          <summary>☰ মেনু — {actor.fullName}</summary>
          {nav.map((s) => <div key={s.sec}><div className="muted">{s.sec}</div>{s.items.map((i) => <div key={i.href}><Link href={i.href}>{i.label}</Link></div>)}</div>)}
          <form action={logoutAction}><button className="btn secondary small">লগআউট</button></form>
        </details>
        {children}
      </div>
    </div>
  );
}
