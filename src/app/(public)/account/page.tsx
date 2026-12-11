import Link from "next/link";
import { getPool } from "@/lib/db";
import { requireCustomer } from "@/lib/customerSession";
import { toBnDigits } from "@/lib/bn";
import { getCustomerPanel } from "@/services/customerAccounts";
import { DateBn, Qty, Tk } from "@/components/ui";
import { customerLogoutAction } from "./actions";

const ORDER_BADGE: Record<string, string> = { request: "info", quoted: "warn", accepted: "info", confirmed: "ok", completed: "ok", cancelled: "err" };
const DELIVERY_BADGE: Record<string, string> = { not_started: "", partial: "warn", delivered: "ok" };
const METHOD_BN: Record<string, string> = { cash: "নগদ", bank: "ব্যাংক", mobile: "মোবাইল ব্যাংকিং", cheque: "চেক" };

/** positive = customer owes; negative = advance with us; zero = settled */
function BalanceNote({ v }: { v: string }) {
  const n = Number(v);
  if (n < 0) return <span className="badge ok">অগ্রিম জমা আছে</span>;
  if (n > 0) return <span className="badge warn">বাকি আছে</span>;
  return <span className="badge">কোনো বাকি নেই</span>;
}

export default async function CustomerPanel() {
  const me = await requireCustomer();
  const d = await getCustomerPanel(getPool(), me);
  return (
    <div className="sf-wrap sf-page">
      <div className="sf-panel-head">
        <div>
          <h1>আমার অ্যাকাউন্ট</h1>
          <div className="sf-sub">{me.name} · {toBnDigits(me.phone)}</div>
        </div>
        <div className="sf-header-actions">
          <Link href="/#order" className="sf-btn" style={{ width: "auto" }}>নতুন অর্ডার</Link>
          <Link href="/account/password" className="sf-btn outline">পাসওয়ার্ড বদলান</Link>
          <form action={customerLogoutAction}><button className="sf-btn outline">লগআউট</button></form>
        </div>
      </div>

      {me.passwordIsDefault && (
        <div className="alert warn">
          আপনার পাসওয়ার্ড এখন আপনার মোবাইল নম্বর। নম্বরটা অন্যরাও জানতে পারেন, তাই নিরাপত্তার জন্য <Link href="/account/password"><b>এখনই নিজের পাসওয়ার্ড দিন</b></Link>।
        </div>
      )}

      {!me.verified && (
        <div className="alert info">
          এখানে এই অ্যাকাউন্ট থেকে দেওয়া অর্ডারগুলো দেখাচ্ছে। এই নম্বরে আগে দেওয়া অর্ডার ও ইনভয়েস দেখাবে আমাদের কর্মী ফোনে আপনার সঙ্গে কথা বলে অ্যাকাউন্টটি যাচাই করার পর।
        </div>
      )}

      <div className="sf-stats">
        <div className="sf-card sf-stat"><span className="sf-sub">মোট অর্ডার</span><b>{toBnDigits(d.totals.orders)}</b></div>
        <div className="sf-card sf-stat"><span className="sf-sub">চলমান অর্ডার</span><b>{toBnDigits(d.totals.openOrders)}</b></div>
        {d.money ? <>
          <div className="sf-card sf-stat"><span className="sf-sub">মোট জমা</span><b><Tk v={d.money.totalPaid} /></b></div>
          <div className="sf-card sf-stat"><span className="sf-sub">বর্তমান ব্যালেন্স</span><b><Tk v={d.money.balance} /></b><BalanceNote v={d.money.balance} /></div>
        </> : <>
          <div className="sf-card sf-stat"><span className="sf-sub">ইনভয়েস</span><b>{toBnDigits(d.totals.invoices)}</b></div>
          <div className="sf-card sf-stat"><span className="sf-sub">ইনভয়েসে বাকি</span><b><Tk v={d.totals.outstanding} /></b></div>
        </>}
      </div>

      {d.money && (
        <div className="sf-card sf-order">
          <h2 className="sf-title" style={{ margin: "0 0 8px" }}>টাকার হিসাব</h2>
          <table className="sf-table sf-sum">
            <tbody>
              <tr><td>মোট জমা দিয়েছেন ({toBnDigits(d.money.receipts.length)}টি রসিদে)</td><td className="num"><Tk v={d.money.totalPaid} /></td></tr>
              <tr><td>মোট মালের বিল ({toBnDigits(d.totals.invoices)}টি ইনভয়েস)</td><td className="num"><Tk v={d.totals.billed} /></td></tr>
              <tr><td>বাকি (পাওনা)</td><td className="num"><Tk v={d.money.receivable} /></td></tr>
              <tr><td>অগ্রিম জমা (এখনো মাল যায়নি)</td><td className="num"><Tk v={d.money.advance} /></td></tr>
              <tr className="sf-sum-total"><td>বর্তমান ব্যালেন্স <BalanceNote v={d.money.balance} /></td><td className="num"><Tk v={d.money.balance} /></td></tr>
            </tbody>
          </table>
          <p className="sf-sub" style={{ margin: "8px 0 0" }}>ব্যালেন্স মাইনাস (−) মানে আপনার টাকা আমাদের কাছে অগ্রিম জমা আছে। মাল পৌঁছালে সেই দাম অগ্রিম থেকে কাটা হবে।</p>
        </div>
      )}

      <h2 className="sf-h2">আমার অর্ডার</h2>
      {d.orders.length === 0 ? (
        <div className="sf-card sf-order">এখনো কোনো অর্ডার নেই। <Link href="/#order">এখনই অর্ডার করুন</Link></div>
      ) : d.orders.map((o) => (
        <div key={o.id} className="sf-card sf-order">
          <div className="sf-order-top">
            <span className="sf-order-ref">{o.ref}</span>
            <span className="sf-sub">অর্ডারের তারিখ: <DateBn v={o.created_at} /></span>
          </div>
          <div className="sf-badges">
            <span className={`badge ${ORDER_BADGE[o.status] ?? ""}`}>{o.statusLabel}</span>
            <span className={`badge ${DELIVERY_BADGE[o.delivery_status] ?? ""}`}>{o.deliveryLabel}</span>
            {o.quote_total != null && <span className="badge">কোটেশন: <Tk v={o.quote_total} /></span>}
          </div>
          <ul>
            {o.lines.map((l: any, i: number) => (
              <li key={i}>{l.name_bn}: <Qty v={l.qty} u={l.uom} />
                {Number(l.delivered) > 0 && <span className="sf-sub"> (পৌঁছেছে <Qty v={l.delivered} u={l.uom} />)</span>}</li>
            ))}
          </ul>
          {o.deliveries.length > 0 && (
            <div className="sf-sub" style={{ marginTop: 8 }}>
              ডেলিভারি: {o.deliveries.map((c: any, i: number) => (
                <span key={c.id}>{i > 0 && " · "}চালান {c.challan_no}, <DateBn v={c.challan_date} />{c.reg_no ? ` (গাড়ি ${c.reg_no})` : ""}</span>
              ))}
            </div>
          )}
          {o.delivery_address && <div className="sf-sub" style={{ marginTop: 4 }}>ঠিকানা: {o.delivery_address}</div>}
        </div>
      ))}

      <h2 className="sf-h2">পৌঁছানো মাল</h2>
      {d.delivered.length === 0 ? (
        <div className="sf-card sf-order">এখনো কোনো মাল পাঠানো হয়নি।</div>
      ) : (
        <div className="sf-table-wrap" style={{ marginBottom: 24 }}>
          <table className="sf-table">
            <thead><tr><th>তারিখ</th><th>চালান</th><th>পণ্য</th><th className="num">পরিমাণ</th><th>অর্ডার</th></tr></thead>
            <tbody>
              {d.delivered.map((r: any, i: number) => (
                <tr key={i}><td><DateBn v={r.challan_date} /></td><td>{r.challan_no}</td><td>{r.name_bn}</td><td className="num"><Qty v={r.qty} u={r.uom} /></td><td>{r.ref}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2 className="sf-h2">আমার জমা (রসিদ)</h2>
      {!d.money ? (
        <div className="sf-card sf-order">অ্যাকাউন্ট যাচাই হলে এখানে আপনার জমা দেওয়া টাকার রসিদ দেখাবে।</div>
      ) : d.money.receipts.length === 0 ? (
        <div className="sf-card sf-order">এখনো কোনো টাকা জমা হয়নি।</div>
      ) : (
        <div className="sf-table-wrap" style={{ marginBottom: 24 }}>
          <table className="sf-table">
            <thead><tr><th>রসিদ নং</th><th>তারিখ</th><th>যেভাবে</th><th className="num">টাকা</th></tr></thead>
            <tbody>
              {d.money.receipts.map((r: any) => (
                <tr key={r.receipt_no}><td>{r.receipt_no}</td><td><DateBn v={r.receipt_date} /></td><td>{METHOD_BN[r.method] ?? r.method}{r.reference ? ` (${r.reference})` : ""}</td><td className="num"><Tk v={r.amount} /></td></tr>
              ))}
              <tr className="sf-sum-total"><td colSpan={3}>মোট জমা</td><td className="num"><Tk v={d.money.totalPaid} /></td></tr>
            </tbody>
          </table>
        </div>
      )}

      <h2 className="sf-h2">আমার ইনভয়েস</h2>
      {d.invoices.length === 0 ? (
        <div className="sf-card sf-order">এখনো কোনো ইনভয়েস হয়নি।</div>
      ) : (
        <div className="sf-table-wrap">
          <table className="sf-table">
            <thead><tr><th>ইনভয়েস</th><th>তারিখ</th><th>অর্ডার</th><th className="num">মোট</th><th className="num">পরিশোধ</th><th className="num">বাকি</th></tr></thead>
            <tbody>
              {d.invoices.map((i) => (
                <tr key={i.id}>
                  <td>{i.invoice_no}{i.status === "cancelled" && <> <span className="badge err">বাতিল</span></>}</td>
                  <td><DateBn v={i.invoice_date} /></td>
                  <td>{i.ref ?? "—"}</td>
                  <td className="num"><Tk v={i.total} /></td>
                  <td className="num"><Tk v={i.settled} /></td>
                  <td className="num">{i.status === "cancelled" ? "—" : <Tk v={i.outstanding} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="sf-sub" style={{ marginTop: 16 }}>কোনো তথ্য ভুল মনে হলে হটলাইনে ফোন করুন।</p>
    </div>
  );
}
