import { getPool } from "@/lib/db";
import { requireActor } from "@/lib/session";
import { load } from "@/lib/page";
import { ROLE_LABELS } from "@/lib/permissions";
import { listUsers } from "@/services/users";
import { allUnits } from "@/services/lookups";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { PageHead, Denied } from "@/components/ui";
import { userAction } from "../../actions";

export const dynamic = "force-dynamic";
export default async function Users() {
  const a = await requireActor();
  const r = await load(() => listUsers(getPool(), a));
  if (r.error) return <Denied message={r.error} />;
  const units = await allUnits(getPool());
  const UnitBoxes = ({ sel = [] as string[] }) => <div className="row">{units.map((u) => <label key={u.id} style={{ color: "inherit", flex: "0 0 auto" }}><input type="checkbox" name="units" value={u.id} defaultChecked={sel.includes(u.code)} style={{ width: "auto", minHeight: 0 }} /> {u.code}</label>)}</div>;
  const RoleSel = ({ v }: { v?: string }) => <select name="role" defaultValue={v ?? "sales"}>{Object.entries(ROLE_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>;
  return (
    <>
      <PageHead title="ব্যবহারকারী ও ভূমিকা" />
      <ActionForm action={userAction} className="card" resetOnSuccess>
        <h3 style={{ marginTop: 0 }}>নতুন ব্যবহারকারী</h3>
        <div className="grid c4"><div><label>ইউজারনেম</label><input name="username" required /></div><div><label>পুরো নাম</label><input name="full_name" required /></div>
          <div><label>পাসওয়ার্ড (১০+ অক্ষর)</label><input name="password" type="password" required minLength={10} /></div><div><label>ভূমিকা</label><RoleSel /></div></div>
        <label>ইউনিট (মালিক সব ইউনিট দেখেন)</label><UnitBoxes />
        <SubmitButton>তৈরি করুন</SubmitButton>
      </ActionForm>
      {r.data!.map((u) => (
        <details className="card" key={u.id}><summary>{u.full_name} ({u.username}) — {ROLE_LABELS[u.role as keyof typeof ROLE_LABELS]} · {u.units.join(", ") || "—"} {!u.active && <span className="badge err">নিষ্ক্রিয়</span>}</summary>
          <ActionForm action={userAction}>
            <input type="hidden" name="id" value={u.id} />
            <div className="grid c3"><div><label>ভূমিকা</label><RoleSel v={u.role} /></div><div><label>নতুন পাসওয়ার্ড (খালি = অপরিবর্তিত)</label><input name="password" type="password" /></div>
              <div><label><input type="checkbox" name="active" defaultChecked={u.active} style={{ width: "auto", minHeight: 0 }} /> সক্রিয়</label></div></div>
            <UnitBoxes sel={u.units} />
            <SubmitButton className="btn small">হালনাগাদ</SubmitButton>
          </ActionForm>
        </details>
      ))}
    </>
  );
}
