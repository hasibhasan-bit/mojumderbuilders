import Link from "next/link";
import { getPool } from "@/lib/db";
import { requireActor } from "@/lib/session";
import { listReceipts } from "@/services/billing";
import { searchCustomers } from "@/services/customers";
import { unitsFor, cashAccounts } from "@/services/lookups";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { PageHead, Tk, DateBn, Empty } from "@/components/ui";
import { receiptAction } from "../../actions";

export const dynamic = "force-dynamic";
export default async function Receipts() {
  const a = await requireActor();
  const db = getPool();
  const [rows, customers, units, accounts] = await Promise.all([listReceipts(db, a), searchCustomers(db, a, ""), unitsFor(db, a), cashAccounts(db)]);
  return (
    <>
      <PageHead title="টাকা গ্রহণ / গ্রাহকের অগ্রিম" />
      <ActionForm action={receiptAction} className="card" idempotent resetOnSuccess>
        <h3 style={{ marginTop: 0 }}>নতুন রসিদ (অগ্রিম বা বকেয়া আদায়)</h3>
        <div className="grid c4">
          <div><label>গ্রাহক</label><select name="customer_id" required>{customers.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.phone}</option>)}</select></div>
          <div><label>ইউনিট</label><select name="unit_id">{units.map((u) => <option key={u.id} value={u.id}>{u.code}</option>)}</select></div>
          <div><label>টাকা</label><input name="amount" inputMode="decimal" required /></div>
          <div><label>হিসাব</label><select name="account_id">{accounts.map((x) => <option key={x.id} value={x.id}>{x.name_bn}</option>)}</select></div>
          <div><label>রেফারেন্স</label><input name="reference" /></div>
          <div><label>তারিখ</label><input type="date" name="receipt_date" /></div>
          <div style={{ gridColumn: "span 2" }}><label>নোট</label><input name="note" /></div>
        </div>
        <p className="muted">টাকা প্রথমে গ্রাহকের জমা/অগ্রিমে যায়; অর্ডার পাতা বা গ্রাহক প্রোফাইল থেকে নির্দিষ্ট ইনভয়েসে সমন্বয় করুন।</p>
        <SubmitButton>রসিদ সংরক্ষণ</SubmitButton>
      </ActionForm>
      <div className="card table-wrap">{rows.length ? (
        <table><thead><tr><th>রসিদ</th><th>তারিখ</th><th>গ্রাহক</th><th>ইউনিট</th><th className="num">টাকা</th><th className="num">অসমন্বিত</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.id}><td><Link href={`/erp/receipts/${r.id}`}>{r.receipt_no}</Link></td><td><DateBn v={r.receipt_date} /></td><td><Link href={`/erp/customers/${r.customer_id}`}>{r.customer_name}</Link></td><td>{r.unit_code}</td><td><Tk v={r.amount} /></td><td><Tk v={r.unapplied} /></td></tr>)}</tbody></table>
      ) : <Empty />}</div>
    </>
  );
}
