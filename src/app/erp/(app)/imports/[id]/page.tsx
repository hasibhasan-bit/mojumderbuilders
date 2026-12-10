import { getPool } from "@/lib/db";
import { requireActor } from "@/lib/session";
import { can } from "@/lib/permissions";
import { load } from "@/lib/page";
import { getImportBatch, TEMPLATES } from "@/services/imports";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { PageHead, Status, Denied, Tk, Qty } from "@/components/ui";
import { importApproveAction, importPostAction, importRejectAction, importRowAction } from "../../../actions";

export const dynamic = "force-dynamic";
export default async function Batch({ params }: { params: Promise<{ id: string }> }) {
  const a = await requireActor();
  const { id } = await params;
  const r = await load(() => getImportBatch(getPool(), a, Number(id)));
  if (r.error) return <Denied message={r.error} />;
  const b = r.data!;
  const t = TEMPLATES[b.kind as keyof typeof TEMPLATES];
  const sum = b.summary ?? { byUnit: {}, total: {} };
  const needsQty = b.kind === "opening_stock";
  const needsAmt = ["opening_customer_balances", "opening_supplier_balances", "opening_cash"].includes(b.kind);
  return (
    <>
      <PageHead title={`ইমপোর্ট #${b.id} — ${t.title}`} back="/erp/imports"><Status s={b.status} /></PageHead>
      <div className="card">
        <p>{b.file_name} · {b.row_count} সারি · <span className="badge err">{b.error_count} ত্রুটি</span> <span className="badge warn">{b.duplicate_count} ডুপ্লিকেট</span> · আপলোড: {b.created_by_name}{b.approved_by_name ? ` · অনুমোদন: ${b.approved_by_name}` : ""}</p>
        {(b.error_count > 0 || b.duplicate_count > 0) && <a className="btn secondary small" href={`/erp/import-files/errors/${b.id}`}>ত্রুটি রিপোর্ট (CSV)</a>}
        <h3>মিলিয়ে দেখার সারাংশ (শুধু "তৈরি" সারি)</h3>
        <table><thead><tr><th>ইউনিট</th><th className="num">সারি</th>{needsQty && <><th className="num">মোট পরিমাণ</th><th className="num">মোট মূল্য</th></>}{needsAmt && <th className="num">মোট ব্যালান্স</th>}</tr></thead>
          <tbody>{Object.entries(sum.byUnit ?? {}).map(([u, s]: any) => <tr key={u}><td>{u}</td><td className="num">{s.rows}</td>{needsQty && <><td><Qty v={s.qty} /></td><td><Tk v={s.value} /></td></>}{needsAmt && <td><Tk v={s.amount} /></td>}</tr>)}</tbody>
          <tfoot><tr><td>মোট</td><td className="num">{sum.total?.rows}</td>{needsQty && <><td><Qty v={sum.total?.qty} /></td><td><Tk v={sum.total?.value} /></td></>}{needsAmt && <td><Tk v={sum.total?.amount} /></td>}</tr></tfoot></table>
      </div>
      {b.status === "validated" && can(a, "import.approve") && (
        <ActionForm action={importApproveAction} className="card">
          <h3 style={{ marginTop: 0 }}>অনুমোদন</h3>
          <input type="hidden" name="id" value={b.id} />
          {needsQty && <div className="grid c2"><div><label>Bookkeeper অনুযায়ী মোট পরিমাণ</label><input name="total_qty" inputMode="decimal" required /></div><div><label>Bookkeeper অনুযায়ী মোট মূল্য</label><input name="total_value" inputMode="decimal" required /></div></div>}
          {needsAmt && <div><label>Bookkeeper অনুযায়ী মোট ব্যালান্স</label><input name="total_amount" inputMode="decimal" required /></div>}
          <p className="muted">যিনি আপলোড করেছেন তিনি নিজে অনুমোদন দিতে পারবেন না (মালিক ছাড়া)। Control total না মিললে অনুমোদন হবে না।</p>
          <SubmitButton>অনুমোদন</SubmitButton>
        </ActionForm>
      )}
      {b.status === "approved" && can(a, "import.approve") && (
        <ActionForm action={importPostAction} className="card"><input type="hidden" name="id" value={b.id} /><SubmitButton confirm="পোস্ট করলে স্টক/হিসাবে এন্ট্রি হবে। নিশ্চিত?">পোস্ট করুন</SubmitButton></ActionForm>
      )}
      {["validated", "approved"].includes(b.status) && can(a, "import.approve") && (
        <ActionForm action={importRejectAction}><input type="hidden" name="id" value={b.id} /><SubmitButton className="btn danger small">ব্যাচ বাতিল</SubmitButton></ActionForm>
      )}
      <div className="card table-wrap"><h3 style={{ marginTop: 0 }}>Preview</h3>
        <table><thead><tr><th>সারি</th>{t.fields.map((f) => <th key={f.key}>{f.label}</th>)}<th>ত্রুটি / ডুপ্লিকেট</th><th>কাজ</th></tr></thead>
          <tbody>{b.rows.slice(0, 500).map((row: any) => (
            <tr key={row.id} style={{ background: row.errors.length ? "#fde7e5" : row.duplicate_of ? "#fdf0dc" : undefined }}>
              <td>{row.row_no}</td>{t.fields.map((f) => <td key={f.key}>{String(row.data?.[f.key] ?? "")}</td>)}
              <td>{row.errors.join("; ")}{row.duplicate_of ? ` ${row.duplicate_of}` : ""}</td>
              <td>{b.status === "validated" ? <ActionForm action={importRowAction}><input type="hidden" name="batch_id" value={b.id} /><input type="hidden" name="row_id" value={row.id} /><input type="hidden" name="action" value={row.action === "create" ? "skip" : "create"} /><SubmitButton className="btn small secondary">{row.action === "create" ? "তৈরি ✓ (বাদ দিন)" : "বাদ (তৈরি করুন)"}</SubmitButton></ActionForm> : row.action}</td>
            </tr>))}</tbody></table>
        {b.rows.length > 500 && <p className="muted">প্রথম ৫০০ সারি দেখানো হচ্ছে।</p>}
      </div>
    </>
  );
}
