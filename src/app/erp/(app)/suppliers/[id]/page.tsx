import Link from "next/link";
import { getPool, q } from "@/lib/db";
import { requireActor } from "@/lib/session";
import { can } from "@/lib/permissions";
import { load } from "@/lib/page";
import { D } from "@/lib/num";
import { getSupplierProfile } from "@/services/purchasing";
import { unitsFor, cashAccounts, productOptions } from "@/services/lookups";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { PageHead, Tk, DateBn, Status, Denied, Empty } from "@/components/ui";
import { supplierPaymentAction, billAllocateAction, supplierAdjAction, supplierRateAction, purchaseReturnAction } from "../../../actions";

export const dynamic = "force-dynamic";
export default async function SupplierPage({ params }: { params: Promise<{ id: string }> }) {
  const a = await requireActor();
  const { id } = await params;
  const db = getPool();
  const r = await load(() => getSupplierProfile(db, a, Number(id)));
  if (r.error) return <Denied message={r.error} />;
  const p = r.data!;
  const [units, accounts, products, rules] = await Promise.all([unitsFor(db, a), cashAccounts(db), productOptions(db), q(db, "select * from posting_rules order by txn_type")]);
  const openBills = p.bills.filter((b: any) => D(b.outstanding).gt(0));
  const unapplied = p.payments.filter((x: any) => D(x.unapplied).gt(0));
  let bal = D(0);
  return (
    <>
      <PageHead title={`${p.supplier.name} (${p.supplier.code})`} back="/erp/suppliers" />
      <div className="grid c3" style={{ marginBottom: "1rem" }}>
        <div className="stat"><div className="l">দেনা</div><div className="v"><Tk v={p.balances.payable} /></div></div>
        <div className="stat"><div className="l">অগ্রিম / ডেবিট নোট</div><div className="v"><Tk v={p.balances.advance} /></div></div>
        <div className="stat"><div className="l">নিট দেনা</div><div className="v"><Tk v={D(p.balances.payable).minus(p.balances.advance).toFixed(2)} /></div></div>
      </div>
      <div className="grid c2">
        {can(a, "supplier.pay") && (
          <ActionForm action={supplierPaymentAction} className="card" idempotent resetOnSuccess>
            <h3 style={{ marginTop: 0 }}>পরিশোধ / অগ্রিম</h3>
            <input type="hidden" name="supplier_id" value={p.supplier.id} />
            <div className="grid c2">
              <div><label>ইউনিট</label><select name="unit_id">{units.map((u) => <option key={u.id} value={u.id}>{u.code}</option>)}</select></div>
              <div><label>টাকা</label><input name="amount" inputMode="decimal" required /></div>
              <div><label>হিসাব</label><select name="account_id">{accounts.map((x) => <option key={x.id} value={x.id}>{x.name_bn}</option>)}</select></div>
              <div><label>রেফারেন্স</label><input name="reference" /></div>
              <div><label>বিলে সমন্বয়</label><select name="apply_bill_id"><option value="">— অগ্রিম —</option>{openBills.map((b: any) => <option key={b.id} value={b.id}>{b.bill_no} (বকেয়া {b.outstanding})</option>)}</select></div>
              <div><label>সমন্বয়ের পরিমাণ</label><input name="apply_amount" inputMode="decimal" /></div>
            </div>
            <SubmitButton>পরিশোধ রেকর্ড</SubmitButton>
          </ActionForm>
        )}
        {can(a, "purchase.bill") && (
          <ActionForm action={supplierAdjAction} className="card" resetOnSuccess>
            <h3 style={{ marginTop: 0 }}>Freight / ডিলার কমিশন / রিবেট</h3>
            <input type="hidden" name="supplier_id" value={p.supplier.id} />
            <div className="grid c2">
              <div><label>ধরন</label><select name="txn_type">{rules.map((x) => <option key={x.txn_type} value={x.txn_type}>{x.description}{x.provisional ? " (provisional)" : ""}</option>)}</select></div>
              <div><label>ইউনিট</label><select name="unit_id">{units.map((u) => <option key={u.id} value={u.id}>{u.code}</option>)}</select></div>
              <div><label>টাকা</label><input name="amount" inputMode="decimal" required /></div>
              <div><label>রেফারেন্স ডকুমেন্ট</label><input name="reference_doc" /></div>
            </div>
            <label>বিবরণ</label><input name="description" />
            <SubmitButton>পোস্ট</SubmitButton>
          </ActionForm>
        )}
      </div>
      {unapplied.length > 0 && openBills.length > 0 && can(a, "supplier.pay") && (
        <div className="card"><h3 style={{ marginTop: 0 }}>অগ্রিম → বিল সমন্বয়</h3>
          {unapplied.map((x: any) => (
            <ActionForm key={x.id} action={billAllocateAction} className="row">
              <input type="hidden" name="source_type" value="payment" /><input type="hidden" name="source_id" value={x.id} />
              <div><label>{x.payment_no}</label><div>অসমন্বিত <Tk v={x.unapplied} /></div></div>
              <div><label>বিল</label><select name="bill_id">{openBills.filter((b: any) => b.unit_id === x.unit_id).map((b: any) => <option key={b.id} value={b.id}>{b.bill_no} (বকেয়া {b.outstanding})</option>)}</select></div>
              <div><label>পরিমাণ</label><input name="amount" inputMode="decimal" /></div><SubmitButton className="btn small">সমন্বয়</SubmitButton>
            </ActionForm>
          ))}
        </div>
      )}
      <div className="grid c2">
        <div className="card table-wrap"><h3 style={{ marginTop: 0 }}>দরের ইতিহাস</h3>
          {can(a, "purchase.view") && <ActionForm action={supplierRateAction} className="row" resetOnSuccess><input type="hidden" name="supplier_id" value={p.supplier.id} />
            <div><label>পণ্য</label><select name="product_id">{products.map((x: any) => <option key={x.id} value={x.id}>{x.name_bn}</option>)}</select></div>
            <div><label>একক</label><input name="uom" placeholder="kg / ton / bag" /></div><div><label>দর</label><input name="rate" inputMode="decimal" /></div><SubmitButton className="btn small">যোগ</SubmitButton></ActionForm>}
          {p.rates.length ? <table><tbody>{p.rates.map((x: any) => <tr key={x.id}><td><DateBn v={x.effective_date} /></td><td>{x.product_name}</td><td><Tk v={x.rate} /> / {x.uom}</td><td className="muted">{x.source}</td></tr>)}</tbody></table> : <Empty />}</div>
        <div className="card table-wrap"><h3 style={{ marginTop: 0 }}>ক্রয় ও বিল</h3>
          {p.orders.map((o: any) => <div key={o.id}><Link href={`/erp/purchases/${o.id}`}>{o.po_no}</Link> · {o.unit_code} · <Tk v={o.total} /> <Status s={o.status} /></div>)}
          <table><thead><tr><th>বিল</th><th>তারিখ</th><th className="num">মোট</th><th className="num">বকেয়া</th></tr></thead><tbody>{p.bills.map((b: any) => <tr key={b.id}><td>{b.bill_no}<div className="muted">{b.supplier_ref}</div></td><td><DateBn v={b.bill_date} /></td><td><Tk v={b.total} /></td><td><Tk v={b.outstanding} /></td></tr>)}</tbody></table></div>
      </div>
      {can(a, "purchase.receive") && (
        <details className="card"><summary>সরবরাহকারীকে মাল ফেরত</summary>
          <ActionForm action={purchaseReturnAction} className="row">
            <input type="hidden" name="supplier_id" value={p.supplier.id} />
            <div><label>ইউনিট</label><select name="unit_id">{units.map((u) => <option key={u.id} value={u.id}>{u.code}</option>)}</select></div>
            <div><label>পণ্য</label><select name="product_id">{products.map((x: any) => <option key={x.id} value={x.id}>{x.name_bn} ({x.base_uom})</option>)}</select></div>
            <div><label>পরিমাণ (মূল একক)</label><input name="qty" inputMode="decimal" /></div><div><label>দর (মূল একক)</label><input name="rate" inputMode="decimal" /></div>
            <div><label>কারণ</label><input name="reason" required /></div><SubmitButton className="btn secondary">ফেরত পোস্ট</SubmitButton>
          </ActionForm></details>
      )}
      <div className="card table-wrap"><h3 style={{ marginTop: 0 }}>সরবরাহকারী খতিয়ান</h3>
        {p.ledger.length ? <table><thead><tr><th>তারিখ</th><th>এন্ট্রি</th><th>বিবরণ</th><th className="num">ডেবিট</th><th className="num">ক্রেডিট</th><th className="num">নিট দেনা</th></tr></thead>
          <tbody>{p.ledger.map((l: any, i: number) => { bal = bal.plus(l.credit).minus(l.debit); return <tr key={i}><td><DateBn v={l.entry_date} /></td><td>{l.entry_no}</td><td>{l.memo}</td><td><Tk v={l.debit} /></td><td><Tk v={l.credit} /></td><td><Tk v={bal.toFixed(2)} /></td></tr>; })}</tbody></table> : <Empty />}</div>
    </>
  );
}
