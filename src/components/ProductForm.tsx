import { ActionForm, SubmitButton } from "./ActionForm";
import { productAction } from "@/app/erp/actions";

export default function ProductForm({ p, cats, brands, uoms, units }: { p?: any; cats: any[]; brands: any[]; uoms: any[]; units: any[] }) {
  const conv = (p?.uoms ?? []).filter((u: any) => u.uom !== p?.base_uom);
  const rows = [...conv, {}, {}];
  return (
    <ActionForm action={productAction} className="card">
      {p && <input type="hidden" name="id" value={p.id} />}
      <div className="grid c3">
        <div><label>SKU *</label><input name="sku" required defaultValue={p?.sku} /></div>
        <div><label>নাম (বাংলা) *</label><input name="name_bn" required defaultValue={p?.name_bn} /></div>
        <div><label>Name (English)</label><input name="name_en" defaultValue={p?.name_en ?? ""} /></div>
        <div><label>ক্যাটাগরি</label><select name="category_id" defaultValue={p?.category_id}>{cats.map((c) => <option key={c.id} value={c.id}>{c.name_bn}</option>)}</select></div>
        <div><label>ব্র্যান্ড</label><select name="brand_id" defaultValue={p?.brand_id ?? ""}><option value="">—</option>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></div>
        <div><label>নতুন ব্র্যান্ড</label><input name="brand_new" placeholder="তালিকায় না থাকলে" /></div>
        <div><label>গ্রেড</label><input name="grade" defaultValue={p?.grade ?? ""} /></div>
        <div><label>সাইজ</label><input name="size" defaultValue={p?.size ?? ""} /></div>
        <div><label>মূল একক (স্টক এই এককে)</label><select name="base_uom" defaultValue={p?.base_uom ?? "pcs"}>{uoms.map((u) => <option key={u.code} value={u.code}>{u.name_bn} ({u.code})</option>)}</select></div>
        <div style={{ gridColumn: "1 / -1" }}><label>বিবরণ</label><input name="description" defaultValue={p?.description ?? ""} /></div>
        <div><label>ছবির URL</label><input name="image_url" defaultValue={p?.image_url ?? ""} /></div>
        <div className="shrink"><label><input type="checkbox" name="is_public" defaultChecked={p ? p.is_public : true} style={{ width: "auto", minHeight: 0 }} /> ওয়েবসাইটে দেখাবে</label>
          <label><input type="checkbox" name="show_price" defaultChecked={p?.show_price} style={{ width: "auto", minHeight: 0 }} /> দাম প্রকাশ করবে</label></div>
        <div><label>প্রকাশিত দর</label><input name="public_price" inputMode="decimal" defaultValue={p?.public_price ? String(Number(p.public_price)) : ""} /></div>
        <div><label>প্রকাশিত দরের একক</label><select name="public_price_uom" defaultValue={p?.public_price_uom ?? ""}><option value="">—</option>{uoms.map((u) => <option key={u.code} value={u.code}>{u.code}</option>)}</select></div>
      </div>
      <h3>অনুমোদিত একক রূপান্তর</h3>
      <p className="muted">যেমন রডের মূল একক kg হলে: ton = 1000। এখানে না থাকা এককে অর্ডার/ক্রয় করা যাবে না।</p>
      {rows.map((c: any, i: number) => (
        <div className="row" key={i}>
          <div><label>একক</label><select name={`line_${i}_uom`} defaultValue={c.uom ?? ""}><option value="">—</option>{uoms.map((u) => <option key={u.code} value={u.code}>{u.code}</option>)}</select></div>
          <div><label>১ একক = কত মূল একক</label><input name={`line_${i}_factor`} inputMode="decimal" defaultValue={c.factor ? String(Number(c.factor)) : ""} /></div>
        </div>
      ))}
      <h3>ইউনিটভিত্তিক বিক্রয়দর (কোটেশনের ডিফল্ট, গোপন)</h3>
      {units.map((u, i) => {
        const ur = (p?.unit_rates ?? []).find((x: any) => x.unit_id === u.id);
        const k = 100 + i;
        return (
          <div className="row" key={u.id}>
            <input type="hidden" name={`line_${k}_unit`} value={u.id} />
            <div><label>{u.code}</label><input name={`line_${k}_rate`} inputMode="decimal" defaultValue={ur?.sale_rate ? String(Number(ur.sale_rate)) : ""} /></div>
            <div><label>একক</label><select name={`line_${k}_rate_uom`} defaultValue={ur?.sale_uom ?? ""}><option value="">—</option>{uoms.map((x) => <option key={x.code} value={x.code}>{x.code}</option>)}</select></div>
          </div>
        );
      })}
      <SubmitButton>সংরক্ষণ</SubmitButton>
    </ActionForm>
  );
}
