import Link from "next/link";
import { getPool } from "@/lib/db";
import { requireActor } from "@/lib/session";
import { can } from "@/lib/permissions";
import { load } from "@/lib/page";
import { getTrip } from "@/services/delivery";
import { cashAccounts } from "@/services/lookups";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { PageHead, Tk, DateBn, Status, Denied, Empty } from "@/components/ui";
import { tripExpenseAction, closeTripAction } from "../../../../actions";

const EXP_BN: Record<string, string> = { fuel: "জ্বালানি", labor: "শ্রমিক", toll: "টোল", maintenance: "মেরামত", other: "অন্যান্য" };
export default async function Trip({ params }: { params: Promise<{ id: string }> }) {
  const a = await requireActor();
  const { id } = await params;
  const db = getPool();
  const r = await load(() => getTrip(db, a, Number(id)));
  if (r.error) return <Denied message={r.error} />;
  const t = r.data!;
  const accounts = await cashAccounts(db);
  return (
    <>
      <PageHead title={`ট্রিপ ${t.trip_no}`} back="/erp/fleet"><Status s={t.status} /></PageHead>
      <div className="card"><p>{t.reg_no} · {t.driver_name ?? "—"} · {t.unit_code} · <DateBn v={t.trip_date} /></p>
        <h3>চালান</h3>{t.challans.length ? <ul>{t.challans.map((c: any) => <li key={c.id}><Link href={`/erp/challans/${c.id}`}>{c.challan_no}</Link> ({c.order_no}) — ভাড়া <Tk v={c.freight_charge} /> <Status s={c.status} /></li>)}</ul> : <Empty />}
        <h3>সরাসরি খরচ</h3>{t.expenses.length ? <ul>{t.expenses.map((e: any) => <li key={e.id}>{EXP_BN[e.expense_type]}: <Tk v={e.amount} /> ({e.account_name}) {e.note}</li>)}</ul> : <Empty />}
      </div>
      {can(a, "fleet.expense") && (
        <ActionForm action={tripExpenseAction} className="card row" resetOnSuccess>
          <input type="hidden" name="trip_id" value={t.id} />
          <div><label>খরচের ধরন</label><select name="type">{Object.entries(EXP_BN).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
          <div><label>টাকা</label><input name="amount" inputMode="decimal" required /></div>
          <div><label>পরিশোধ</label><select name="account_id">{accounts.map((x) => <option key={x.id} value={x.id}>{x.name_bn}</option>)}</select></div>
          <div><label>নোট</label><input name="note" /></div><SubmitButton>খরচ যোগ</SubmitButton>
        </ActionForm>
      )}
      {t.status === "open" && can(a, "fleet.manage") && <ActionForm action={closeTripAction}><input type="hidden" name="trip_id" value={t.id} /><SubmitButton className="btn secondary">ট্রিপ বন্ধ</SubmitButton></ActionForm>}
    </>
  );
}
