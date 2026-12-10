import Link from "next/link";
import { getPool } from "@/lib/db";
import { requireActor } from "@/lib/session";
import { load } from "@/lib/page";
import { listImportBatches, TEMPLATES } from "@/services/imports";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { PageHead, Status, DateTimeBn, Denied, Empty } from "@/components/ui";
import { importUploadAction } from "../../actions";

export const dynamic = "force-dynamic";
export default async function Imports() {
  const a = await requireActor();
  const r = await load(() => listImportBatches(getPool(), a));
  if (r.error) return <Denied message={r.error} />;
  return (
    <>
      <PageHead title="পুরোনো ডেটা ইমপোর্ট (CSV / Excel)" />
      <div className="alert info">ক্রম: ১) পণ্য → ২) গ্রাহক ও সরবরাহকারী → ৩) প্রারম্ভিক স্টক → ৪) গ্রাহক/সরবরাহকারীর ব্যালান্স → ৫) নগদ/ব্যাংক। প্রতিটি ব্যাচ আপলোড → preview ও ত্রুটি যাচাই → অন্য একজনের অনুমোদন (Bookkeeper-এর control total মিলিয়ে) → পোস্ট।</div>
      <ActionForm action={importUploadAction} className="card">
        <div className="grid c3">
          <div><label>কী ইমপোর্ট করবেন</label><select name="kind">{Object.entries(TEMPLATES).map(([k, t]) => <option key={k} value={k}>{t.title}</option>)}</select></div>
          <div><label>ফাইল (.csv বা .xlsx, প্রথম সারি header)</label><input type="file" name="file" accept=".csv,.xlsx" required /></div>
          <div><label>কলাম mapping (ঐচ্ছিক JSON)</label><input name="mapping" placeholder='{"phone":"Mobile No"}' /></div>
        </div>
        <SubmitButton>আপলোড ও যাচাই</SubmitButton>
      </ActionForm>
      <div className="card"><h3 style={{ marginTop: 0 }}>Template ডাউনলোড</h3>
        <div className="row" style={{ alignItems: "start" }}>{Object.entries(TEMPLATES).map(([k, t]) => (
          <div key={k} className="card" style={{ marginBottom: 0 }}><a href={`/erp/import-files/template/${k}`}><strong>{t.title}</strong></a>
            <div className="muted">{t.fields.map((f) => f.label + (f.required ? "*" : "")).join(", ")}</div></div>))}</div></div>
      <div className="card table-wrap">{r.data!.length ? <table><thead><tr><th>#</th><th>ধরন</th><th>ফাইল</th><th className="num">সারি</th><th className="num">ত্রুটি</th><th className="num">ডুপ্লিকেট</th><th>অবস্থা</th><th>আপলোড</th></tr></thead>
        <tbody>{r.data!.map((b) => <tr key={b.id}><td><Link href={`/erp/imports/${b.id}`}>#{b.id}</Link></td><td>{TEMPLATES[b.kind as keyof typeof TEMPLATES]?.title}</td><td>{b.file_name}</td><td className="num">{b.row_count}</td><td className="num">{b.error_count}</td><td className="num">{b.duplicate_count}</td><td><Status s={b.status} /></td><td>{b.created_by_name} · <DateTimeBn v={b.created_at} /></td></tr>)}</tbody></table> : <Empty />}</div>
    </>
  );
}
