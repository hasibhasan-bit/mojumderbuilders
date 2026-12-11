import Link from "next/link";
import { getPool } from "@/lib/db";
import { requireActor } from "@/lib/session";
import { can } from "@/lib/permissions";
import { load } from "@/lib/page";
import { D } from "@/lib/num";
import { getCustomerProfile } from "@/services/customers";
import { allUnits } from "@/services/lookups";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import CustomerFields from "@/components/CustomerFields";
import { PageHead, Tk, DateBn, DateTimeBn, Status, Denied, Empty } from "@/components/ui";
import { customerAction, allocateAction } from "../../../actions";
import WebsiteAccessCard from "@/components/WebsiteAccessCard";
import { accountForPhone } from "@/services/customerAccounts";

export const dynamic = "force-dynamic";
export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const a = await requireActor();
  const { id } = await params;
  const db = getPool();
  const r = await load(() => getCustomerProfile(db, a, Number(id)));
  if (r.error) return <Denied message={r.error} />;
  const p = r.data!;
  const units = await allUnits(db);
  const webAccount = await accountForPhone(db, p.customer.phone);
  const open = p.invoices.filter((i: any) => D(i.outstanding).gt(0));
  const credits = p.receipts.filter((x: any) => D(x.unapplied).gt(0));
  let bal = D(0);
  return (
    <>
      <PageHead title={`${p.customer.name} (${p.customer.code})`} back="/erp/customers">
        <Link className="btn" href={`/erp/orders/new?customer=${p.customer.id}`}>+ অর্ডার</Link>
      </PageHead>
      <div className="grid c4" style={{ marginBottom: "1rem" }}>
        <div className="stat"><div className="l">পাওনা (ইনভয়েস বাবদ)</div><div className="v"><Tk v={p.balances.receivable} /></div></div>
        <div className="stat"><div className="l">অগ্রিম / জমা</div><div className="v"><Tk v={p.balances.advance} /></div></div>
        <div className="stat"><div className="l">নিট</div><div className="v"><Tk v={D(p.balances.receivable).minus(p.balances.advance).toFixed(2)} /></div></div>
        <div className="stat"><div className="l">ক্রেডিট সীমা</div><div className="v"><Tk v={p.customer.credit_limit} /></div></div>
      </div>
      <WebsiteAccessCard account={webAccount} phone={p.customer.phone} name={p.customer.name} canEdit={can(a, "customer.edit")} />
      {p.followups.length > 0 && <div className="alert info">ফলোআপ: {p.followups.map((f: any) => <span key={f.id}><Link href={`/erp/orders/${f.id}`}>{f.order_no}</Link> (<DateTimeBn v={f.next_followup_at} />) </span>)}</div>}
      {can(a, "customer.edit") && <details className="card"><summary>যোগাযোগ ও ঠিকানা সম্পাদনা</summary>
        <ActionForm action={customerAction}><input type="hidden" name="id" value={p.customer.id} /><CustomerFields c={p.customer} units={units} /><SubmitButton>সংরক্ষণ</SubmitButton></ActionForm></details>}
      {credits.length > 0 && open.length > 0 && can(a, "receipt.allocate") && (
        <div className="card"><h3 style={{ marginTop: 0 }}>অগ্রিম → ইনভয়েস সমন্বয়</h3>
          {credits.map((c: any) => (
            <ActionForm key={c.id} action={allocateAction} className="row">
              <input type="hidden" name="source_type" value="receipt" /><input type="hidden" name="source_id" value={c.id} />
              <div><label>{c.receipt_no} ({c.unit_code})</label><div>অসমন্বিত <Tk v={c.unapplied} /></div></div>
              <div><label>ইনভয়েস</label><select name="invoice_id">{open.map((i: any) => <option key={i.id} value={i.id}>{i.invoice_no} · বকেয়া {i.outstanding}</option>)}</select></div>
              <div><label>পরিমাণ</label><input name="amount" inputMode="decimal" /></div>
              <SubmitButton className="btn small">সমন্বয়</SubmitButton>
            </ActionForm>
          ))}
        </div>
      )}
      <div className="grid c2">
        <div className="card table-wrap"><h3 style={{ marginTop: 0 }}>বিক্রির ইতিহাস (অর্ডার)</h3>
          {p.orders.length ? <table><tbody>{p.orders.map((o: any) => <tr key={o.id}><td><Link href={`/erp/orders/${o.id}`}>{o.order_no}</Link></td><td>{o.unit_code}</td><td><Status s={o.status} /></td><td><DateBn v={o.created_at} /></td></tr>)}</tbody></table> : <Empty />}</div>
        <div className="card table-wrap"><h3 style={{ marginTop: 0 }}>ইনভয়েস</h3>
          {p.invoices.length ? <table><thead><tr><th>নং</th><th>তারিখ</th><th className="num">মোট</th><th className="num">বকেয়া</th></tr></thead><tbody>{p.invoices.map((i: any) => <tr key={i.id}><td><Link href={`/erp/invoices/${i.id}`}>{i.invoice_no}</Link></td><td><DateBn v={i.invoice_date} /></td><td><Tk v={i.total} /></td><td><Tk v={i.outstanding} /></td></tr>)}</tbody></table> : <Empty />}</div>
      </div>
      <div className="card table-wrap"><h3 style={{ marginTop: 0 }}>গ্রাহক খতিয়ান (পাওনা − অগ্রিম)</h3>
        {p.ledger.length ? <table><thead><tr><th>তারিখ</th><th>এন্ট্রি</th><th>বিবরণ</th><th>হিসাব</th><th className="num">ডেবিট</th><th className="num">ক্রেডিট</th><th className="num">নিট ব্যালান্স</th></tr></thead>
          <tbody>{p.ledger.map((l: any, i: number) => { bal = bal.plus(l.debit).minus(l.credit); return <tr key={i}><td><DateBn v={l.entry_date} /></td><td>{l.entry_no}</td><td>{l.memo}</td><td>{l.system_key === "ar" ? "পাওনা" : "অগ্রিম"}</td><td><Tk v={l.debit} /></td><td><Tk v={l.credit} /></td><td><Tk v={bal.toFixed(2)} /></td></tr>; })}</tbody></table> : <Empty />}
      </div>
    </>
  );
}
