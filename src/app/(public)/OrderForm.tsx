"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { submitOrder } from "./actions";
import { categoryImage, isPackshot, productImage } from "./images";

type P = { id: number; name_bn: string; category: string; brand?: string; grade?: string; size?: string; description?: string; image_url?: string;
  public_price?: string | null; public_price_uom?: string | null; sale_uoms: { uom: string; name_bn: string }[] };

const bn = (s: string) => s.replace(/[0-9]/g, (d) => "০১২৩৪৫৬৭৮৯"[Number(d)]);
const taka = (v: string | number) => bn(Number(v).toLocaleString("en-IN", { maximumFractionDigits: 2 }));
const uomName = (p: P, uom?: string | null) => p.sale_uoms.find((u) => u.uom === uom)?.name_bn ?? uom ?? "";

function Img({ src, alt }: { src: string | null; alt: string }) {
  if (!src) return <div className="sf-img sf-ph" aria-hidden>🧱</div>;
  return <img className={`sf-img${isPackshot(src) ? " pack" : ""}`} src={src} alt={alt} loading="lazy" />;
}

export default function OrderForm({ products, me }: { products: P[]; me: { name: string; phone: string } | null }) {
  const router = useRouter();
  const [items, setItems] = useState<Record<number, { qty: string; uom: string }>>({});
  const [f, setF] = useState({
    name: me?.name ?? "", phone: me?.phone ?? "", address: "", preferredDate: "", note: "", website: "",
    phoneIsWhatsapp: false, whatsappPhone: "",
  });
  const [makeAccount, setMakeAccount] = useState(false);
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<{ error?: string; fields?: Record<string, string> } | null>(null);
  const [busy, setBusy] = useState(false);
  const [cat, setCat] = useState<string>("");

  const cats = useMemo(() => {
    const m = new Map<string, P[]>();
    for (const p of products) m.set(p.category, [...(m.get(p.category) ?? []), p]);
    return Array.from(m, ([name, list]) => {
      const priced = list.filter((p) => p.public_price).sort((a, b) => Number(a.public_price) - Number(b.public_price));
      return { name, image: categoryImage(name) ?? productImage(list[0]), from: priced[0] ?? null };
    });
  }, [products]);
  const popular = useMemo(() => [...products].sort((a, b) => Number(!!b.public_price) - Number(!!a.public_price)).slice(0, 6), [products]);
  const shown = products.filter((p) => !cat || p.category === cat);
  const selected = Object.entries(items).filter(([, v]) => v.qty.trim() !== "");

  const setItem = (p: P, patch: Partial<{ qty: string; uom: string }>) =>
    setItems((s) => ({ ...s, [p.id]: { qty: s[p.id]?.qty ?? "", uom: s[p.id]?.uom ?? p.sale_uoms[0]?.uom, ...patch } }));

  const pickCategory = (name: string) => {
    setCat(name);
    document.getElementById("order")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const orderProduct = (p: P) => {
    setCat("");
    setTimeout(() => {
      document.getElementById(`prod-${p.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      (document.getElementById(`q${p.id}`) as HTMLInputElement | null)?.focus({ preventScroll: true });
    }, 50);
  };

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null);
    const res = await submitOrder({
      ...f, password: !me && makeAccount ? password : undefined,
      lines: selected.map(([id, v]) => ({ productId: Number(id), uom: v.uom, qty: v.qty })),
    });
    setBusy(false);
    if (res.ref) router.push(`/order/received?ref=${encodeURIComponent(res.ref)}`);
    else setErr(res);
  }

  return (
    <>
      <section id="products" className="sf-section">
        <h2 className="sf-h2">পণ্যের ধরন</h2>
        <div className="sf-grid cats">
          {cats.map((c) => (
            <button type="button" key={c.name} className="sf-card sf-cat" onClick={() => pickCategory(c.name)}>
              <Img src={c.image} alt={c.name} />
              <div className="sf-body">
                <div className="sf-title">{c.name}</div>
                <div className="sf-sub">
                  {c.from ? <>শুরু <span className="sf-price sm">৳{taka(c.from.public_price!)}</span> প্রতি {uomName(c.from, c.from.public_price_uom)}</>
                    : "দর জানতে অর্ডার দিন বা ফোন করুন"}
                </div>
              </div>
            </button>
          ))}
        </div>
      </section>

      {popular.length > 0 && (
        <section className="sf-section">
          <h2 className="sf-h2">জনপ্রিয় পণ্য</h2>
          <div className="sf-grid">
            {popular.map((p) => (
              <article key={p.id} className="sf-card sf-pop">
                <Img src={productImage(p)} alt={p.name_bn} />
                <div className="sf-body">
                  <div className="sf-title sm">{p.name_bn}</div>
                  {p.public_price ? <>
                    <div className="sf-sub">প্রতি {uomName(p, p.public_price_uom)}</div>
                    <div className="sf-price">৳{taka(p.public_price)}</div>
                  </> : <>
                    <div className="sf-sub">{[p.brand, p.grade, p.size].filter(Boolean).join(" · ") || p.category}</div>
                    <div className="sf-price ask">দর জানতে অর্ডার দিন</div>
                  </>}
                  <button type="button" className="sf-btn" onClick={() => orderProduct(p)}>অর্ডার করুন</button>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      <section id="order" className="sf-section">
        <h2 className="sf-h2">অর্ডার করুন</h2>
        <p className="sf-lead">পণ্যের পরিমাণ লিখুন, তারপর নিচে আপনার তথ্য দিয়ে অর্ডার রিকোয়েস্ট পাঠান। আমাদের কর্মী দর ও পরিবহন খরচ যাচাই করে ফোন করবেন। এখন কোনো অগ্রিম টাকা লাগবে না।</p>
        <form onSubmit={onSubmit}>
          <div className="sf-chips" role="group" aria-label="পণ্যের ধরন বাছুন">
            <button type="button" className={`sf-chip${!cat ? " on" : ""}`} aria-pressed={!cat} onClick={() => setCat("")}>সব পণ্য</button>
            {cats.map((c) => (
              <button type="button" key={c.name} className={`sf-chip${cat === c.name ? " on" : ""}`} aria-pressed={cat === c.name} onClick={() => setCat(c.name)}>{c.name}</button>
            ))}
          </div>

          <div className="sf-grid items">
            {shown.map((p) => {
              const picked = (items[p.id]?.qty ?? "").trim() !== "";
              return (
                <div className={`sf-card sf-item${picked ? " picked" : ""}`} key={p.id} id={`prod-${p.id}`}>
                  <Img src={productImage(p)} alt={p.name_bn} />
                  <div className="sf-body">
                    <div className="sf-title sm">{p.name_bn}</div>
                    <div className="sf-sub">{[p.category, p.brand, p.grade, p.size].filter(Boolean).join(" · ")}</div>
                    {p.description && <div className="sf-sub">{p.description}</div>}
                    {p.public_price
                      ? <div className="sf-price sm">৳{taka(p.public_price)} <span className="sf-sub">/ {uomName(p, p.public_price_uom)}</span></div>
                      : <div className="sf-sub ask">দর জানতে অর্ডার রিকোয়েস্ট দিন বা ফোন করুন</div>}
                    <div className="sf-qty">
                      <div><label htmlFor={`q${p.id}`}>পরিমাণ</label>
                        <input id={`q${p.id}`} inputMode="decimal" placeholder="যেমন ২০০০" value={items[p.id]?.qty ?? ""} onChange={(e) => setItem(p, { qty: e.target.value })} /></div>
                      <div><label htmlFor={`u${p.id}`}>একক</label>
                        <select id={`u${p.id}`} value={items[p.id]?.uom ?? p.sale_uoms[0]?.uom} onChange={(e) => setItem(p, { uom: e.target.value })}>
                          {p.sale_uoms.map((u) => <option key={u.uom} value={u.uom}>{u.name_bn}</option>)}
                        </select></div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="sf-card sf-form" id="details">
            <h3 className="sf-title">আপনার তথ্য {selected.length > 0 && <span className="badge info">{bn(String(selected.length))}টি পণ্য বাছাই</span>}</h3>
            <div className="grid c2">
              <div><label htmlFor="name">নাম *</label><input id="name" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoComplete="name" /></div>
              <div><label htmlFor="phone">মোবাইল নম্বর *</label><input id="phone" required inputMode="tel" placeholder="০১৭XXXXXXXX" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} autoComplete="tel" />
                <label className="sf-check">
                  <input type="checkbox" checked={f.phoneIsWhatsapp} onChange={(e) => setF({ ...f, phoneIsWhatsapp: e.target.checked })} />
                  <span>এই নম্বরটাই আমার হোয়াটসঅ্যাপ নম্বর</span>
                </label>
              </div>
              {!f.phoneIsWhatsapp && (
                <div><label htmlFor="whatsapp">হোয়াটসঅ্যাপ নম্বর *</label>
                  <input id="whatsapp" required inputMode="tel" placeholder="০১৭XXXXXXXX" value={f.whatsappPhone} onChange={(e) => setF({ ...f, whatsappPhone: e.target.value })} />
                  <div className="sf-sub">মোবাইল নম্বর হোয়াটসঅ্যাপে না থাকলে আপনার হোয়াটসঅ্যাপ নম্বর লিখুন</div>
                </div>
              )}
              <div style={{ gridColumn: "1 / -1" }}><label htmlFor="address">ডেলিভারির ঠিকানা *</label><textarea id="address" required value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></div>
              <div><label htmlFor="date">পছন্দের ডেলিভারির তারিখ</label><input id="date" type="date" value={f.preferredDate} onChange={(e) => setF({ ...f, preferredDate: e.target.value })} /></div>
              <div><label htmlFor="note">মন্তব্য</label><input id="note" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></div>
              {me ? (
                <div className="sf-sub" style={{ gridColumn: "1 / -1" }}>আপনি লগইন করা আছেন। এই অর্ডারটা <Link href="/account">আপনার অ্যাকাউন্টে</Link> দেখা যাবে।</div>
              ) : (
                <div style={{ gridColumn: "1 / -1" }}>
                  <label className="sf-check">
                    <input type="checkbox" checked={makeAccount} onChange={(e) => setMakeAccount(e.target.checked)} />
                    <span>এই তথ্য দিয়ে একটা অ্যাকাউন্ট খুলুন (পরে অর্ডারের অবস্থা দেখতে পারবেন)</span>
                  </label>
                  {makeAccount && (
                    <div style={{ maxWidth: 360 }}>
                      <label htmlFor="acct-pass">পাসওয়ার্ড দিন (অন্তত ৬ অক্ষর) *</label>
                      <input id="acct-pass" type="password" autoComplete="new-password" minLength={6} required value={password} onChange={(e) => setPassword(e.target.value)} />
                    </div>
                  )}
                  <div className="sf-sub">আগেই অ্যাকাউন্ট আছে? <Link href="/account/login?next=/%23order">লগইন করুন</Link></div>
                </div>
              )}
              <div style={{ position: "absolute", left: "-9999px" }} aria-hidden><label>Website</label><input tabIndex={-1} autoComplete="off" value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} /></div>
            </div>
            {err?.error && <div className="alert err" role="alert">{err.error}{err.fields && <ul>{Object.values(err.fields).map((v) => <li key={v}>{v}</li>)}</ul>}</div>}
            <button className="sf-btn big" disabled={busy}>{busy ? "পাঠানো হচ্ছে…" : "অর্ডার রিকোয়েস্ট পাঠান"}</button>
          </div>
        </form>
      </section>
    </>
  );
}
