"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { submitOrder } from "./actions";

type P = { id: number; name_bn: string; category: string; brand?: string; grade?: string; size?: string; description?: string; image_url?: string;
  public_price?: string | null; public_price_uom?: string | null; sale_uoms: { uom: string; name_bn: string }[] };

const bn = (s: string) => s.replace(/[0-9]/g, (d) => "০১২৩৪৫৬৭৮৯"[Number(d)]);

export default function OrderForm({ products }: { products: P[] }) {
  const router = useRouter();
  const [items, setItems] = useState<Record<number, { qty: string; uom: string }>>({});
  const [f, setF] = useState({ name: "", phone: "", address: "", preferredDate: "", note: "", website: "" });
  const [err, setErr] = useState<{ error?: string; fields?: Record<string, string> } | null>(null);
  const [busy, setBusy] = useState(false);
  const [cat, setCat] = useState<string>("");

  const cats = useMemo(() => Array.from(new Set(products.map((p) => p.category))), [products]);
  const shown = products.filter((p) => !cat || p.category === cat);
  const selected = Object.entries(items).filter(([, v]) => v.qty.trim() !== "");

  const setItem = (p: P, patch: Partial<{ qty: string; uom: string }>) =>
    setItems((s) => ({ ...s, [p.id]: { qty: s[p.id]?.qty ?? "", uom: s[p.id]?.uom ?? p.sale_uoms[0]?.uom, ...patch } }));

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null);
    const res = await submitOrder({ ...f, lines: selected.map(([id, v]) => ({ productId: Number(id), uom: v.uom, qty: v.qty })) });
    setBusy(false);
    if (res.ref) router.push(`/order/received?ref=${encodeURIComponent(res.ref)}`);
    else setErr(res);
  }

  return (
    <form onSubmit={onSubmit}>
      <div className="row" style={{ marginBottom: ".75rem" }}>
        <div><label htmlFor="cat">ক্যাটাগরি</label>
          <select id="cat" value={cat} onChange={(e) => setCat(e.target.value)}>
            <option value="">সব পণ্য</option>{cats.map((c) => <option key={c}>{c}</option>)}
          </select></div>
      </div>
      <div className="grid c2">
        {shown.map((p) => (
          <div className="card product" key={p.id} style={{ marginBottom: 0 }}>
            {p.image_url ? <img src={p.image_url} alt={p.name_bn} /> : <div className="ph" aria-hidden>🧱</div>}
            <div>
              <strong>{p.name_bn}</strong>
              <div className="muted">{[p.category, p.brand, p.grade, p.size].filter(Boolean).join(" · ")}</div>
              {p.description && <div className="muted">{p.description}</div>}
              <div style={{ margin: ".25rem 0" }}>
                {p.public_price ? <span className="badge ok">৳ {bn(String(Number(p.public_price)))} / {p.sale_uoms.find((u) => u.uom === p.public_price_uom)?.name_bn ?? p.public_price_uom}</span>
                  : <span className="badge">দর জানতে অর্ডার রিকোয়েস্ট দিন বা ফোন করুন</span>}
              </div>
              <div className="row">
                <div><label htmlFor={`q${p.id}`}>পরিমাণ</label>
                  <input id={`q${p.id}`} inputMode="decimal" placeholder="যেমন ২০০০" value={items[p.id]?.qty ?? ""} onChange={(e) => setItem(p, { qty: e.target.value })} /></div>
                <div style={{ flex: "0 1 110px" }}><label htmlFor={`u${p.id}`}>একক</label>
                  <select id={`u${p.id}`} value={items[p.id]?.uom ?? p.sale_uoms[0]?.uom} onChange={(e) => setItem(p, { uom: e.target.value })}>
                    {p.sale_uoms.map((u) => <option key={u.uom} value={u.uom}>{u.name_bn}</option>)}
                  </select></div>
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="card" style={{ marginTop: "1rem" }} id="details">
        <h2 style={{ marginTop: 0 }}>আপনার তথ্য {selected.length > 0 && <span className="badge info">{bn(String(selected.length))}টি পণ্য বাছাই</span>}</h2>
        <div className="grid c2">
          <div><label htmlFor="name">নাম *</label><input id="name" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoComplete="name" /></div>
          <div><label htmlFor="phone">মোবাইল নম্বর *</label><input id="phone" required inputMode="tel" placeholder="০১৭XXXXXXXX" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} autoComplete="tel" /></div>
          <div style={{ gridColumn: "1 / -1" }}><label htmlFor="address">ডেলিভারির ঠিকানা *</label><textarea id="address" required value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></div>
          <div><label htmlFor="date">পছন্দের ডেলিভারির তারিখ</label><input id="date" type="date" value={f.preferredDate} onChange={(e) => setF({ ...f, preferredDate: e.target.value })} /></div>
          <div><label htmlFor="note">মন্তব্য</label><input id="note" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></div>
          <div style={{ position: "absolute", left: "-9999px" }} aria-hidden><label>Website</label><input tabIndex={-1} autoComplete="off" value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} /></div>
        </div>
        {err?.error && <div className="alert err" role="alert">{err.error}{err.fields && <ul>{Object.values(err.fields).map((v) => <li key={v}>{v}</li>)}</ul>}</div>}
        <button className="btn" style={{ width: "100%", marginTop: ".75rem" }} disabled={busy}>{busy ? "পাঠানো হচ্ছে…" : "অর্ডার রিকোয়েস্ট পাঠান"}</button>
      </div>
    </form>
  );
}
