import { getPool, q } from "@/lib/db";
import { requireActor } from "@/lib/session";
import { requirePerm, unitScope } from "@/lib/permissions";
import { load } from "@/lib/page";
import { PageHead, DateTimeBn, Denied } from "@/components/ui";

export const dynamic = "force-dynamic";
export default async function Audit({ searchParams }: { searchParams: Promise<{ entity?: string; id?: string }> }) {
  const a = await requireActor();
  const sp = await searchParams;
  const r = await load(async () => {
    requirePerm(a, "audit.view");
    return q(getPool(),
      `select l.*, u.full_name from audit_log l left join users u on u.id=l.user_id
        where ($1::smallint[] is null or l.unit_id is null or l.unit_id = any($1)) and ($2::text is null or l.entity=$2) and ($3::text is null or l.entity_id=$3)
        order by l.id desc limit 300`, [unitScope(a), sp.entity || null, sp.id || null]);
  });
  if (r.error) return <Denied message={r.error} />;
  return (
    <>
      <PageHead title="অডিট লগ — কে, কখন, কী" />
      <form className="card row"><div><label>Entity</label><input name="entity" defaultValue={sp.entity} placeholder="order / invoice / customer…" /></div><div><label>ID</label><input name="id" defaultValue={sp.id} /></div><button className="btn">ফিল্টার</button></form>
      <div className="card table-wrap"><table><thead><tr><th>সময়</th><th>ব্যবহারকারী</th><th>কাজ</th><th>বিষয়</th><th>ইউনিট</th><th>বিস্তারিত</th><th>IP</th></tr></thead>
        <tbody>{r.data!.map((l) => <tr key={l.id}><td><DateTimeBn v={l.at} /></td><td>{l.full_name ?? "সিস্টেম/ওয়েবসাইট"}</td><td>{l.action}</td><td>{l.entity} #{l.entity_id}</td><td>{l.unit_id ? `MBM${l.unit_id}` : "—"}</td>
          <td><details><summary className="muted">JSON</summary><pre style={{ whiteSpace: "pre-wrap", fontSize: ".8rem", maxWidth: 480 }}>{JSON.stringify(l.data, null, 1)}</pre></details></td><td className="muted">{l.ip}</td></tr>)}</tbody></table></div>
    </>
  );
}
