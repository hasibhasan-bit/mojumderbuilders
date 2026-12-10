import Link from "next/link";
import { getPool } from "@/lib/db";
import { requireActor } from "@/lib/session";
import { can } from "@/lib/permissions";
import { listVehicles, listDrivers, tripReport } from "@/services/delivery";
import { unitsFor } from "@/services/lookups";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { PageHead, Tk, DateBn, Status, Empty } from "@/components/ui";
import { vehicleAction, driverAction, tripAction } from "../../actions";
import { D } from "@/lib/num";

export const dynamic = "force-dynamic";
export default async function Fleet({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const a = await requireActor();
  const sp = await searchParams;
  const db = getPool();
  const [vehicles, drivers, trips, units] = await Promise.all([listVehicles(db), listDrivers(db), tripReport(db, a, sp), unitsFor(db, a)]);
  return (
    <>
      <PageHead title="গাড়ি, ড্রাইভার ও ট্রিপ" />
      {can(a, "fleet.manage") && (
        <div className="grid c3">
          <ActionForm action={tripAction} className="card"><h3 style={{ marginTop: 0 }}>নতুন ট্রিপ</h3>
            <label>গাড়ি</label><select name="vehicle_id">{vehicles.map((v) => <option key={v.id} value={v.id}>{v.reg_no} · {v.name}</option>)}</select>
            <label>ড্রাইভার</label><select name="driver_id"><option value="">—</option>{drivers.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
            <label>ইউনিট</label><select name="unit_id">{units.map((u) => <option key={u.id} value={u.id}>{u.code}</option>)}</select>
            <label>তারিখ</label><input type="date" name="trip_date" />
            <SubmitButton>ট্রিপ খুলুন</SubmitButton></ActionForm>
          <ActionForm action={vehicleAction} className="card" resetOnSuccess><h3 style={{ marginTop: 0 }}>গাড়ি যোগ</h3>
            <label>রেজিস্ট্রেশন নং</label><input name="reg_no" required /><label>নাম</label><input name="name" placeholder="যেমন ট্রাক ১" /><label>ধরন</label><input name="kind" placeholder="ট্রাক / পিকআপ / ট্রলি" />
            <label>প্রধান ইউনিট</label><select name="unit_id"><option value="">—</option>{units.map((u) => <option key={u.id} value={u.id}>{u.code}</option>)}</select>
            <SubmitButton className="btn secondary">যোগ</SubmitButton></ActionForm>
          <ActionForm action={driverAction} className="card" resetOnSuccess><h3 style={{ marginTop: 0 }}>ড্রাইভার যোগ</h3>
            <label>নাম</label><input name="name" required /><label>মোবাইল</label><input name="phone" />
            <SubmitButton className="btn secondary">যোগ</SubmitButton>
            <p className="muted">{vehicles.length} গাড়ি · {drivers.length} ড্রাইভার</p></ActionForm>
        </div>
      )}
      <form className="card row"><div><label>থেকে</label><input type="date" name="from" defaultValue={sp.from} /></div><div><label>পর্যন্ত</label><input type="date" name="to" defaultValue={sp.to} /></div><button className="btn">দেখুন</button></form>
      <div className="card table-wrap"><h3 style={{ marginTop: 0 }}>ট্রিপভিত্তিক আয়-খরচ</h3>
        {trips.length ? <table><thead><tr><th>ট্রিপ</th><th>তারিখ</th><th>ইউনিট</th><th>গাড়ি / ড্রাইভার</th><th className="num">চালান</th><th className="num">ভাড়া আয়</th><th className="num">জ্বালানি</th><th className="num">শ্রম</th><th className="num">মোট খরচ</th><th className="num">নিট</th><th></th></tr></thead>
          <tbody>{trips.map((t) => <tr key={t.id}><td><Link href={`/erp/fleet/trips/${t.id}`}>{t.trip_no}</Link></td><td><DateBn v={t.trip_date} /></td><td>{t.unit_code}</td><td>{t.reg_no} / {t.driver_name ?? "—"}</td><td className="num">{t.challans}</td>
            <td><Tk v={t.freight_income} /></td><td><Tk v={t.fuel} /></td><td><Tk v={t.labor} /></td><td><Tk v={t.expenses} /></td><td><Tk v={D(t.freight_income).minus(t.expenses).toFixed(2)} /></td><td><Status s={t.status} /></td></tr>)}</tbody></table> : <Empty />}</div>
    </>
  );
}
