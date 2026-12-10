"use client";
import { useState } from "react";
import { checkStatus } from "../actions";

const bn = (s: any) => String(s ?? "").replace(/[0-9]/g, (d) => "০১২৩৪৫৬৭৮৯"[Number(d)]);
const fmtQ = (v: any) => bn(String(Number(Number(v ?? 0).toFixed(3))));

export default function TrackForm({ initialRef }: { initialRef: string }) {
  const [ref, setRef] = useState(initialRef);
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<any>(null);
  return (
    <>
      <form className="card" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setRes(await checkStatus(ref, phone)); setBusy(false); }}>
        <div className="grid c2">
          <div><label htmlFor="ref">রেফারেন্স নম্বর</label><input id="ref" required value={ref} onChange={(e) => setRef(e.target.value)} placeholder="MB-XXXX-XXXX" autoCapitalize="characters" /></div>
          <div><label htmlFor="ph">মোবাইল নম্বর</label><input id="ph" required inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
        </div>
        <button className="btn" style={{ marginTop: ".75rem" }} disabled={busy}>{busy ? "খোঁজা হচ্ছে…" : "অবস্থা দেখুন"}</button>
      </form>
      {res?.error && <div className="alert err">{res.error}</div>}
      {res?.result && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>{res.result.ref}</h2>
          <p><span className="badge info">{res.result.statusLabel}</span> <span className="badge">{res.result.deliveryLabel}</span></p>
          {res.result.quoteTotal && <p>কোটেশনের মোট: ৳ {bn(Number(res.result.quoteTotal).toLocaleString("en-IN"))}</p>}
          <table><thead><tr><th>পণ্য</th><th className="num">অর্ডার</th><th className="num">পাঠানো হয়েছে</th></tr></thead>
            <tbody>{res.result.lines.map((l: any, i: number) => <tr key={i}><td>{l.name_bn}</td><td className="num">{fmtQ(l.qty)} {l.uom}</td><td className="num">{fmtQ(l.delivered)} {l.uom}</td></tr>)}</tbody></table>
        </div>
      )}
    </>
  );
}
