import Link from "next/link";
import { getPool, q } from "@/lib/db";
import { requireActor } from "@/lib/session";
import { can } from "@/lib/permissions";
import { load } from "@/lib/page";
import { D } from "@/lib/num";
import { fmtQty, toBnDigits } from "@/lib/bn";
import { getOrderDetail, formatRef, SOURCE_BN } from "@/services/orders";
import { accountForPhone } from "@/services/customerAccounts";
import { unitsFor, staffOptions, warehousesFor, cashAccounts, openTrips } from "@/services/lookups";
import { listVehicles, listDrivers } from "@/services/delivery";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { PageHead, Status, Tk, Qty, DateBn, DateTimeBn, Denied } from "@/components/ui";
import {
  updateOrderAction, quoteAction, acceptQuoteAction, confirmOrderAction, cancelOrderAction, createChallanAction, postChallanAction,
  cancelChallanAction, invoiceAction, receiptAction, allocateAction, salesReturnAction, noteAction, verifyCustomerAccountAction,
} from "../../../actions";

export const dynamic = "force-dynamic";

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const a = await requireActor();
  const { id } = await params;
  const db = getPool();
  const r = await load(() => getOrderDetail(db, a, Number(id)));
  if (r.error) return <Denied message={r.error} />;
  const d = r.data!;
  const o = d.order;
  const [units, staff, whs, accounts, trips, vehicles, drivers] = await Promise.all([
    unitsFor(db, a), staffOptions(db), warehousesFor(db, a), cashAccounts(db), openTrips(db, a), listVehicles(db), listDrivers(db),
  ]);
  const unitRates = o.unit_id ? await q(db, "select product_id, sale_rate, sale_uom from unit_products where unit_id=$1", [o.unit_id]) : [];
  const rateFor = (l: any) => { const ur = unitRates.find((u) => u.product_id === l.product_id && (!u.sale_uom || u.sale_uom === l.uom)); return ur?.sale_rate ? String(Number(ur.sale_rate)) : ""; };
  const openQuote = d.quotations.find((x: any) => x.status === "sent");
  const draftChallans = d.challans.filter((c: any) => c.status === "draft");
  const uninvoiced = d.challans.filter((c: any) => c.status === "posted");
  const openInvoices = d.invoices.filter((i: any) => D(i.outstanding).gt(0));
  const credits = d.customer ? await q(db,
    `select 'receipt' as type, id, receipt_no as no, amount - applied as unapplied, unit_id from customer_receipts where customer_id=$1 and amount > applied
     union all select 'credit_note', id, return_no, credit_amount - applied, unit_id from sales_returns where customer_id=$1 and status='posted' and credit_amount > applied`, [d.customer.id]) : [];
  const editable = ["request", "quoted", "accepted"].includes(o.status);
  const account = await accountForPhone(db, o.contact_phone);

  return (
    <>
      <PageHead title={`অর্ডার ${o.order_no}`} back="/erp/orders">
        <Status s={o.status} /> <Status s={o.delivery_status} kind="delivery" />
      </PageHead>

      <div className="grid c2">
        <div className="card">
          <div className="muted">রেফারেন্স {formatRef(o.public_ref)} · উৎস {SOURCE_BN[o.source]} · <DateTimeBn v={o.created_at} /></div>
          <h3>{o.contact_name} <span className="muted">{o.contact_phone}</span></h3>
          {d.customer ? <p>গ্রাহক: <Link href={`/erp/customers/${d.customer.id}`}>{d.customer.name} ({d.customer.code})</Link>
            {d.balances && <> · পাওনা <Tk v={d.balances.receivable} /> · অগ্রিম <Tk v={d.balances.advance} /></>}</p>
            : <p className="muted">গ্রাহক রেকর্ড এখনো যুক্ত হয়নি (নিশ্চিত করার সময় মোবাইল দিয়ে মিলিয়ে তৈরি হবে)।</p>}
          <p>হোয়াটসঅ্যাপ: {o.whatsapp_phone
              ? <><a href={`https://wa.me/88${o.whatsapp_phone}`} target="_blank" rel="noopener noreferrer">{o.whatsapp_phone}</a>{o.whatsapp_phone === o.contact_phone && <span className="muted"> (মোবাইল নম্বরই)</span>}</>
              : "—"}
            <br />গাড়ি: {o.transport_mode === "own" ? <span className="badge info">গ্রাহকের নিজস্ব গাড়ি</span>
              : o.transport_mode === "company" ? <span className="badge info">মজুমদার বিল্ডার্সের গাড়ি</span> : "—"}</p>
          <p>ঠিকানা: {o.delivery_address ?? "—"}<br />পছন্দের তারিখ: <DateBn v={o.preferred_date} /><br />ইউনিট: {d.unit?.name_bn ?? <span className="badge warn">নির্ধারিত নয়</span>}<br />দায়িত্বপ্রাপ্ত: {d.assignee?.full_name ?? "—"}<br />শেষ যোগাযোগ: <DateTimeBn v={o.last_contact_at} /> · পরবর্তী ফলোআপ: <DateTimeBn v={o.next_followup_at} /></p>
          {o.customer_note && <p className="alert info">গ্রাহকের মন্তব্য: {o.customer_note}</p>}
          {account && (
            <div className={`alert ${account.verified_at ? "ok" : "warn"}`}>
              <b>ওয়েবসাইট অ্যাকাউন্ট:</b> {account.name} ({account.phone}) · খোলা হয়েছে <DateBn v={account.created_at} />
              <br />
              {account.verified_at
                ? <>যাচাইকৃত: {account.verified_by_name ?? "—"}, <DateTimeBn v={account.verified_at} />। গ্রাহক এই নম্বরের সব অর্ডার ও ইনভয়েস দেখতে পান।</>
                : <>যাচাই হয়নি। গ্রাহক এখন শুধু অ্যাকাউন্ট থেকে দেওয়া অর্ডার দেখতে পান। ফোনে কথা বলে নিশ্চিত হলে যাচাই করুন, তখন এই নম্বরের সব অর্ডার ও ইনভয়েস দেখবেন।</>}
              {can(a, "customer.edit") && (
                <div style={{ marginTop: ".5rem" }}><ActionForm action={verifyCustomerAccountAction}>
                  <input type="hidden" name="account_id" value={account.id} />
                  <input type="hidden" name="verified" value={account.verified_at ? "0" : "1"} />
                  <SubmitButton className={`btn small${account.verified_at ? " secondary" : ""}`}>{account.verified_at ? "যাচাই বাতিল করুন" : "অ্যাকাউন্ট যাচাই করুন"}</SubmitButton>
                </ActionForm></div>
              )}
            </div>
          )}
        </div>
        {can(a, "order.edit") && (
          <ActionForm action={updateOrderAction} className="card">
            <h3 style={{ marginTop: 0 }}>ফলোআপ / দায়িত্ব</h3>
            <input type="hidden" name="order_id" value={o.id} />
            <div className="grid c2">
              {editable && can(a, "order.assign_unit") && <div><label>ইউনিট</label><select name="unit_id" defaultValue={o.unit_id ?? ""}><option value="">—</option>{units.map((u) => <option key={u.id} value={u.id}>{u.code}</option>)}</select></div>}
              <div><label>দায়িত্বপ্রাপ্ত কর্মী</label><select name="assigned_to" defaultValue={o.assigned_to ?? ""}><option value="">—</option>{staff.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}</select></div>
              <div><label>পরবর্তী ফলোআপ</label><input type="datetime-local" name="next_followup_at" /></div>
              <div><label>মাল কোন গাড়িতে যাবে</label><select name="transport_mode" defaultValue={o.transport_mode ?? ""}><option value="">— এখনো জানা নেই</option><option value="own">গ্রাহকের নিজস্ব গাড়ি</option><option value="company">মজুমদার বিল্ডার্সের গাড়ি</option></select></div>
              {!d.customer && d.customerMatches.length > 0 && <div><label>গ্রাহক মেলান</label><select name="customer_id"><option value="">—</option>{d.customerMatches.map((c: any) => <option key={c.id} value={c.id}>{c.name} ({c.code})</option>)}</select></div>}
              <div style={{ gridColumn: "1 / -1" }}><label>যোগাযোগের নোট</label><input name="contact_note" placeholder="যেমন: ফোন করেছি, বিকেলে জানাবেন" /></div>
            </div>
            <SubmitButton className="btn small">সংরক্ষণ</SubmitButton>
          </ActionForm>
        )}
      </div>

      <div className="card table-wrap">
        <h2 style={{ marginTop: 0 }}>আইটেম — অর্ডার / বরাদ্দ / পাঠানো / বাকি / ফেরত</h2>
        <table>
          <thead><tr><th>পণ্য</th><th className="num">অর্ডার</th><th className="num">দর</th><th className="num">মূল্য</th><th className="num">বরাদ্দ</th><th className="num">পাঠানো</th><th className="num">বাকি</th><th className="num">ফেরত</th><th className="num">ইনভয়েস</th></tr></thead>
          <tbody>{d.lines.map((l: any) => (
            <tr key={l.id}><td>{l.product_name}<div className="muted">{l.sku}</div></td>
              <td><Qty v={l.qty} u={l.uom_name} /></td><td><Tk v={l.rate} /></td><td><Tk v={l.amount} /></td>
              <td><Qty v={l.allocated_base} u={l.base_uom_name} /></td><td><Qty v={l.delivered_base} u={l.base_uom_name} /></td>
              <td><Qty v={l.remaining_base} u={l.base_uom_name} /></td><td><Qty v={l.returned_base} u={l.base_uom_name} /></td><td><Qty v={l.invoiced_base} u={l.base_uom_name} /></td></tr>
          ))}</tbody>
        </table>
      </div>

      {/* Quotation */}
      <div className="card">
        <h2 style={{ marginTop: 0 }}>কোটেশন</h2>
        {d.quotations.length > 0 && <div className="table-wrap"><table><thead><tr><th>নং</th><th>সংস্করণ</th><th>অবস্থা</th><th className="num">পরিবহন</th><th className="num">মোট</th><th>মেয়াদ</th><th></th></tr></thead>
          <tbody>{d.quotations.map((x: any) => <tr key={x.id}><td><Link href={`/erp/quotations/${x.id}`}>{x.quote_no}</Link></td><td>{toBnDigits(x.version)}</td><td><Status s={x.status} /></td><td><Tk v={x.transport_charge} /></td><td><Tk v={x.total} /></td><td><DateBn v={x.valid_until} /></td>
            <td>{x.status === "accepted" && <span className="muted">সম্মতি: {x.accepted_via}, <DateTimeBn v={x.accepted_at} /></span>}</td></tr>)}</tbody></table></div>}
        {openQuote && can(a, "order.quote") && (
          <ActionForm action={acceptQuoteAction} className="row">
            <input type="hidden" name="quotation_id" value={openQuote.id} />
            <div><label>গ্রাহক কীভাবে সম্মতি দিলেন</label><select name="via"><option value="phone">ফোনে</option><option value="counter">সরাসরি</option><option value="whatsapp">WhatsApp</option><option value="sms">SMS</option></select></div>
            <div><label>নোট</label><input name="note" /></div>
            <SubmitButton>{openQuote.quote_no}-এ সম্মতি রেকর্ড করুন</SubmitButton>
          </ActionForm>
        )}
        {editable && o.unit_id && can(a, "order.quote") && (
          <details open={d.quotations.length === 0}>
            <summary>{d.quotations.length ? "নতুন/সংশোধিত কোটেশন" : "কোটেশন তৈরি করুন"}</summary>
            <ActionForm action={quoteAction}>
              <input type="hidden" name="order_id" value={o.id} />
              {d.lines.map((l: any, i: number) => (
                <div className="row" key={l.id}>
                  <input type="hidden" name={`line_${i}_id`} value={l.id} />
                  <div style={{ flex: "2 1 200px" }}><label>{l.product_name}</label><div className="muted">একক: {l.uom_name}</div></div>
                  <div><label>পরিমাণ</label><input name={`line_${i}_qty`} defaultValue={String(Number(l.qty))} inputMode="decimal" /></div>
                  <div><label>দর / {l.uom_name}</label><input name={`line_${i}_rate`} defaultValue={l.rate ? String(Number(l.rate)) : rateFor(l)} inputMode="decimal" required /></div>
                </div>
              ))}
              <div className="grid c4">
                <div><label>পরিবহন খরচ</label><input name="transport_charge" inputMode="decimal" defaultValue="0" /></div>
                <div><label>ছাড়</label><input name="discount" inputMode="decimal" defaultValue="0" /></div>
                <div><label>মেয়াদ</label><input type="date" name="valid_until" /></div>
                <div><label>ডেলিভারির সম্ভাব্য সময়</label><input name="delivery_estimate" placeholder="যেমন: আগামীকাল সকাল" /></div>
              </div>
              <label>নোট</label><input name="notes" />
              <div className="muted">স্টক যাচাই: {d.lines.map((l: any) => l.product_name).join(", ")} — <Link href={`/erp/stock?unit=${o.unit_id}`}>ইউনিটের স্টক দেখুন</Link></div>
              <SubmitButton>কোটেশন সংরক্ষণ</SubmitButton>
            </ActionForm>
          </details>
        )}
        {editable && !o.unit_id && <p className="alert warn">কোটেশনের আগে উপরে ইউনিট নির্ধারণ করুন।</p>}
        {o.status === "accepted" && can(a, "order.confirm") && (
          <ActionForm action={confirmOrderAction} className="row" >
            <input type="hidden" name="order_id" value={o.id} />
            <div><label>যে গুদাম থেকে বরাদ্দ</label><select name="warehouse_id">{whs.filter((w) => w.unit_id === o.unit_id).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></div>
            <SubmitButton>অর্ডার নিশ্চিত করুন ও স্টক বরাদ্দ দিন</SubmitButton>
          </ActionForm>
        )}
      </div>

      {/* Challans */}
      <div className="card">
        <h2 style={{ marginTop: 0 }}>ডেলিভারি চালান</h2>
        {d.challans.length > 0 && <div className="table-wrap"><table><thead><tr><th>চালান</th><th>তারিখ</th><th>গাড়ি / ড্রাইভার / ট্রিপ</th><th className="num">পরিমাণ</th><th className="num">ভাড়া</th><th>অবস্থা</th><th></th></tr></thead>
          <tbody>{d.challans.map((c: any) => (
            <tr key={c.id}><td><Link href={`/erp/challans/${c.id}`}>{c.challan_no}</Link></td><td><DateBn v={c.challan_date} /></td><td>{c.reg_no ?? "—"} / {c.driver_name ?? "—"} / {c.trip_no ?? "—"}</td>
              <td className="num">{fmtQty(c.total_base)}</td><td><Tk v={c.freight_charge} /></td><td><Status s={c.status} /></td>
              <td>{c.status === "draft" && <div className="row">
                {can(a, "challan.post") && <ActionForm action={postChallanAction}><input type="hidden" name="challan_id" value={c.id} /><SubmitButton className="btn small" confirm="চালান পোস্ট করলে স্টক কমবে। নিশ্চিত?">পোস্ট</SubmitButton></ActionForm>}
                {can(a, "challan.create") && <ActionForm action={cancelChallanAction}><input type="hidden" name="challan_id" value={c.id} /><SubmitButton className="btn small secondary">বাতিল</SubmitButton></ActionForm>}
              </div>}</td></tr>
          ))}</tbody></table></div>}
        {o.status === "confirmed" && can(a, "challan.create") && (
          <details open={d.challans.length === 0}>
            <summary>নতুন চালান</summary>
            <ActionForm action={createChallanAction}>
              <input type="hidden" name="order_id" value={o.id} />
              {d.lines.map((l: any, i: number) => {
                const pend = d.challans.filter((c: any) => c.status === "draft").length ? "" : String(Number(D(l.remaining_base).div(l.factor)));
                return (
                  <div className="row" key={l.id}>
                    <input type="hidden" name={`line_${i}_id`} value={l.id} />
                    <div style={{ flex: "2 1 200px" }}><label>{l.product_name}</label><div className="muted">বাকি {fmtQty(D(l.remaining_base).div(l.factor))} {l.uom_name}</div></div>
                    <div><label>এই চালানে ({l.uom_name})</label><input name={`line_${i}_qty`} defaultValue={pend} inputMode="decimal" /></div>
                  </div>
                );
              })}
              <div className="grid c4">
                <div><label>ট্রিপ</label><select name="trip_id"><option value="">—</option>{trips.map((t) => <option key={t.id} value={t.id}>{t.trip_no} · {t.reg_no}</option>)}</select></div>
                <div><label>গাড়ি</label><select name="vehicle_id"><option value="">(ট্রিপ থেকে)</option>{vehicles.map((v) => <option key={v.id} value={v.id}>{v.reg_no}</option>)}</select></div>
                <div><label>ড্রাইভার</label><select name="driver_id"><option value="">(ট্রিপ থেকে)</option>{drivers.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></div>
                <div><label>ভাড়া (খালি = কোটেশনের আনুপাতিক)</label><input name="freight_charge" inputMode="decimal" /></div>
                <div><label>তারিখ</label><input type="date" name="challan_date" /></div>
                <div style={{ gridColumn: "span 2" }}><label>ডেলিভারির ঠিকানা</label><input name="delivery_address" defaultValue={o.delivery_address ?? ""} /></div>
              </div>
              <SubmitButton>খসড়া চালান তৈরি</SubmitButton>
            </ActionForm>
          </details>
        )}
      </div>

      {/* Invoices & money */}
      <div className="card">
        <h2 style={{ marginTop: 0 }}>ইনভয়েস ও টাকা</h2>
        {d.invoices.length > 0 && <div className="table-wrap"><table><thead><tr><th>ইনভয়েস</th><th>তারিখ</th><th className="num">মোট</th><th className="num">সমন্বিত</th><th className="num">বকেয়া</th></tr></thead>
          <tbody>{d.invoices.map((i: any) => <tr key={i.id}><td><Link href={`/erp/invoices/${i.id}`}>{i.invoice_no}</Link></td><td><DateBn v={i.invoice_date} /></td><td><Tk v={i.total} /></td><td><Tk v={i.settled} /></td><td><Tk v={i.outstanding} /></td></tr>)}</tbody></table></div>}
        {uninvoiced.length > 0 && can(a, "invoice.create") && (
          <ActionForm action={invoiceAction} className="row">
            <input type="hidden" name="order_id" value={o.id} />
            <div style={{ flex: "2 1 260px" }}><label>ইনভয়েস হয়নি এমন পোস্ট করা চালান</label>
              {uninvoiced.map((c: any) => <label key={c.id} style={{ color: "inherit" }}><input type="checkbox" name="challan_ids" value={c.id} defaultChecked style={{ width: "auto", minHeight: 0 }} /> {c.challan_no}</label>)}
              <span className="muted">(আগে ইনভয়েস হওয়া চালান স্বয়ংক্রিয়ভাবে বাদ যায়)</span></div>
            <div><label>ছাড়</label><input name="discount" defaultValue="0" inputMode="decimal" /></div>
            <div><label>পরিশোধের শেষ তারিখ</label><input type="date" name="due_date" /></div>
            <SubmitButton>ইনভয়েস তৈরি ও পোস্ট</SubmitButton>
          </ActionForm>
        )}
        {d.customer && o.unit_id && can(a, "receipt.create") && (
          <details><summary>টাকা গ্রহণ (অগ্রিম বা বিল বাবদ)</summary>
            <ActionForm action={receiptAction} idempotent resetOnSuccess>
              <input type="hidden" name="customer_id" value={d.customer.id} /><input type="hidden" name="unit_id" value={o.unit_id} />
              <div className="grid c4">
                <div><label>টাকা</label><input name="amount" inputMode="decimal" required /></div>
                <div><label>হিসাব</label><select name="account_id">{accounts.map((x) => <option key={x.id} value={x.id}>{x.name_bn}</option>)}</select></div>
                <div><label>রেফারেন্স (চেক/ট্রানজেকশন)</label><input name="reference" /></div>
                <div><label>ইনভয়েসে সমন্বয়</label><select name="apply_invoice_id"><option value="">— অগ্রিম হিসেবে রাখুন —</option>{openInvoices.map((i: any) => <option key={i.id} value={i.id}>{i.invoice_no} (বকেয়া {i.outstanding})</option>)}</select></div>
                <div><label>সমন্বয়ের পরিমাণ</label><input name="apply_amount" inputMode="decimal" /></div>
              </div>
              <SubmitButton>রসিদ সংরক্ষণ</SubmitButton>
            </ActionForm>
          </details>
        )}
        {credits.length > 0 && openInvoices.length > 0 && can(a, "receipt.allocate") && (
          <details open><summary>জমা / অগ্রিম ইনভয়েসে সমন্বয়</summary>
            {credits.map((c: any) => (
              <ActionForm key={`${c.type}${c.id}`} action={allocateAction} className="row">
                <input type="hidden" name="source_type" value={c.type} /><input type="hidden" name="source_id" value={c.id} />
                <div style={{ flex: "2 1 200px" }}><label>{c.type === "receipt" ? "রসিদ" : "ক্রেডিট নোট"} {c.no}</label><div>অসমন্বিত <Tk v={c.unapplied} /></div></div>
                <div><label>ইনভয়েস</label><select name="invoice_id">{openInvoices.map((i: any) => <option key={i.id} value={i.id}>{i.invoice_no} (বকেয়া {i.outstanding})</option>)}</select></div>
                <div><label>পরিমাণ</label><input name="amount" inputMode="decimal" defaultValue={String(Math.min(Number(c.unapplied), Number(openInvoices[0].outstanding)))} /></div>
                <SubmitButton className="btn small">সমন্বয়</SubmitButton>
              </ActionForm>
            ))}
          </details>
        )}
      </div>

      {/* Returns & cancel */}
      <div className="grid c2">
        {d.lines.some((l: any) => D(l.delivered_base).gt(l.returned_base)) && can(a, "sales_return.create") && (
          <ActionForm action={salesReturnAction} className="card">
            <h3 style={{ marginTop: 0 }}>বিক্রয় ফেরত</h3>
            <input type="hidden" name="order_id" value={o.id} />
            {d.lines.map((l: any, i: number) => (
              <div className="row" key={l.id}><input type="hidden" name={`line_${i}_id`} value={l.id} />
                <div><label>{l.product_name} ({l.uom_name})</label><input name={`line_${i}_qty`} inputMode="decimal" placeholder="ফেরতের পরিমাণ" /></div></div>
            ))}
            <label>কারণ</label><input name="reason" required />
            <p className="muted">ইনভয়েস হওয়া পরিমাণের জন্য গ্রাহকের নামে ক্রেডিট নোট তৈরি হবে, যা ইনভয়েসে সমন্বয় করা যাবে।</p>
            <SubmitButton className="btn secondary">ফেরত পোস্ট</SubmitButton>
          </ActionForm>
        )}
        {!["completed", "cancelled"].includes(o.status) && can(a, "order.cancel") && (
          <ActionForm action={cancelOrderAction} className="card">
            <h3 style={{ marginTop: 0 }}>{o.delivery_status === "not_started" ? "অর্ডার বাতিল" : "বাকি অংশ বন্ধ করুন"}</h3>
            <input type="hidden" name="order_id" value={o.id} />
            <label>কারণ</label><input name="reason" required />
            <SubmitButton className="btn danger" confirm="নিশ্চিত? অব্যবহৃত বরাদ্দ ছেড়ে দেওয়া হবে।">বাতিল / বন্ধ</SubmitButton>
          </ActionForm>
        )}
      </div>

      <div className="card">
        <h2 style={{ marginTop: 0 }}>ইতিহাস</h2>
        <ActionForm action={noteAction} className="row" resetOnSuccess>
          <input type="hidden" name="order_id" value={o.id} />
          <div><input name="note" placeholder="নোট যোগ করুন" /></div><SubmitButton className="btn small">যোগ</SubmitButton>
        </ActionForm>
        <ul>{d.events.map((e: any) => <li key={e.id}><span className="muted"><DateTimeBn v={e.at} /> · {e.full_name ?? "ওয়েবসাইট"}:</span> {e.message}</li>)}</ul>
      </div>
    </>
  );
}
