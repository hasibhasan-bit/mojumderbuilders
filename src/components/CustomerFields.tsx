export default function CustomerFields({ c, units }: { c?: any; units: any[] }) {
  return (
    <div className="grid c3">
      <div><label>নাম *</label><input name="name" required defaultValue={c?.name} /></div>
      <div><label>মোবাইল *</label><input name="phone" required inputMode="tel" defaultValue={c?.phone} /></div>
      <div><label>বিকল্প মোবাইল</label><input name="alt_phone" inputMode="tel" defaultValue={c?.alt_phone ?? ""} /></div>
      <div style={{ gridColumn: "span 2" }}><label>ঠিকানা</label><input name="address" defaultValue={c?.address ?? ""} /></div>
      <div><label>এলাকা</label><input name="area" defaultValue={c?.area ?? ""} /></div>
      <div><label>ক্রেডিট সীমা (৳)</label><input name="credit_limit" inputMode="decimal" defaultValue={c ? String(Number(c.credit_limit)) : "0"} /></div>
      <div><label>প্রধান ইউনিট</label><select name="home_unit_id" defaultValue={c?.home_unit_id ?? ""}><option value="">—</option>{units.map((u) => <option key={u.id} value={u.id}>{u.code}</option>)}</select></div>
      <div><label>নোট</label><input name="notes" defaultValue={c?.notes ?? ""} /></div>
    </div>
  );
}
