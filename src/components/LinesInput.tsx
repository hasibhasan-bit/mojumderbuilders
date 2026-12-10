"use client";
import { useState } from "react";

type Prod = { id: number; name_bn: string; sku: string; base_uom: string; uoms: { uom: string; factor: string }[] };

/** Repeating product lines → inputs named line_<i>_product / _uom / _qty / _rate. */
export default function LinesInput({ products, withRate = false, withUom = true, qtyLabel = "পরিমাণ", initialRows = 1 }:
  { products: Prod[]; withRate?: boolean; withUom?: boolean; qtyLabel?: string; initialRows?: number }) {
  const [rows, setRows] = useState(() => Array.from({ length: initialRows }, (_, i) => ({ key: i, product: "", uom: "" })));
  const byId = new Map(products.map((p) => [String(p.id), p]));
  return (
    <div>
      {rows.map((r, i) => {
        const p = byId.get(r.product);
        return (
          <div className="row" key={r.key} style={{ marginBottom: ".4rem" }}>
            <div style={{ flex: "2 1 220px" }}>
              <label>পণ্য</label>
              <select name={`line_${i}_product`} value={r.product} onChange={(e) => setRows(rows.map((x, j) => j === i ? { ...x, product: e.target.value, uom: byId.get(e.target.value)?.uoms[0]?.uom ?? "" } : x))}>
                <option value="">— বাছাই করুন —</option>
                {products.map((p) => <option key={p.id} value={p.id}>{p.name_bn} ({p.sku})</option>)}
              </select>
            </div>
            {withUom && <div style={{ flex: "0 1 110px" }}>
              <label>একক</label>
              <select name={`line_${i}_uom`} value={r.uom} onChange={(e) => setRows(rows.map((x, j) => j === i ? { ...x, uom: e.target.value } : x))}>
                {(p?.uoms ?? []).map((u) => <option key={u.uom} value={u.uom}>{u.uom}{Number(u.factor) !== 1 ? ` (=${Number(u.factor)} ${p?.base_uom})` : ""}</option>)}
              </select>
            </div>}
            <div style={{ flex: "1 1 110px" }}><label>{qtyLabel}{!withUom && p ? ` (${p.base_uom})` : ""}</label><input name={`line_${i}_qty`} inputMode="decimal" /></div>
            {withRate && <div style={{ flex: "1 1 110px" }}><label>দর (প্রতি একক)</label><input name={`line_${i}_rate`} inputMode="decimal" /></div>}
          </div>
        );
      })}
      <button type="button" className="btn secondary small" onClick={() => setRows([...rows, { key: Date.now(), product: "", uom: "" }])}>+ আরেকটি লাইন</button>
    </div>
  );
}
