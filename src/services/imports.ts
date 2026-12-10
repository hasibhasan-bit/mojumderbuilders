import ExcelJS from "exceljs";
import { Db, maybeOne, one, q } from "@/lib/db";
import { D, money, qty } from "@/lib/num";
import { Actor, requirePerm } from "@/lib/permissions";
import { AppError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { normalizePhone } from "@/lib/phone";
import { parseNumberInput } from "@/lib/bn";
import { audit } from "@/lib/audit";
import { upsertProduct } from "./catalog";
import { createCustomer } from "./customers";
import { createSupplier } from "./purchasing";
import { postOpeningCash, postOpeningCustomerBalance, postOpeningStock, postOpeningSupplierBalance } from "./opening";

export type ImportKind = "products" | "customers" | "suppliers" | "opening_stock" | "opening_customer_balances" | "opening_supplier_balances" | "opening_cash";

interface Field { key: string; label: string; required?: boolean; aliases: string[]; type?: "text" | "number" | "phone" | "bool" }

/** Configurable templates. Header matching is case/space-insensitive and accepts Bangla aliases; a mapping can override. */
export const TEMPLATES: Record<ImportKind, { title: string; fields: Field[]; sample: string[][] }> = {
  products: {
    title: "পণ্য",
    fields: [
      { key: "sku", label: "SKU", required: true, aliases: ["sku", "code", "item code", "কোড"] },
      { key: "name_bn", label: "নাম (বাংলা)", required: true, aliases: ["name_bn", "name", "item name", "পণ্যের নাম", "নাম"] },
      { key: "name_en", label: "Name (English)", aliases: ["name_en", "english name"] },
      { key: "category", label: "ক্যাটাগরি", required: true, aliases: ["category", "group", "ক্যাটাগরি", "গ্রুপ"] },
      { key: "brand", label: "ব্র্যান্ড", aliases: ["brand", "ব্র্যান্ড", "কোম্পানি"] },
      { key: "grade", label: "গ্রেড", aliases: ["grade", "গ্রেড"] },
      { key: "size", label: "সাইজ", aliases: ["size", "সাইজ"] },
      { key: "base_uom", label: "মূল একক (pcs/bag/kg/ton/cft)", required: true, aliases: ["base_uom", "unit", "uom", "একক"] },
      { key: "conversions", label: "রূপান্তর (যেমন ton=1000)", aliases: ["conversions", "রূপান্তর"] },
      { key: "is_public", label: "ওয়েবসাইটে দেখাবে (yes/no)", aliases: ["is_public", "public", "ওয়েবসাইট"], type: "bool" },
      { key: "description", label: "বিবরণ", aliases: ["description", "বিবরণ"] },
    ],
    sample: [["sku", "name_bn", "category", "brand", "grade", "size", "base_uom", "conversions", "is_public"], ["ROD-60-10", "বিএসআরএম রড ১০মিমি", "রড", "BSRM", "60 Grade", "10mm", "kg", "ton=1000", "yes"]],
  },
  customers: {
    title: "গ্রাহক",
    fields: [
      { key: "name", label: "নাম", required: true, aliases: ["name", "customer", "customer name", "নাম", "গ্রাহকের নাম"] },
      { key: "phone", label: "মোবাইল", required: true, aliases: ["phone", "mobile", "মোবাইল", "ফোন"], type: "phone" },
      { key: "alt_phone", label: "বিকল্প মোবাইল", aliases: ["alt_phone", "phone2", "বিকল্প মোবাইল"], type: "phone" },
      { key: "address", label: "ঠিকানা", aliases: ["address", "ঠিকানা"] },
      { key: "area", label: "এলাকা", aliases: ["area", "এলাকা"] },
      { key: "credit_limit", label: "ক্রেডিট সীমা", aliases: ["credit_limit", "credit limit", "ক্রেডিট সীমা"], type: "number" },
    ],
    sample: [["name", "phone", "address", "area", "credit_limit"], ["করিম ট্রেডার্স", "০১৭১২৩৪৫৬৭৮", "হাজীগঞ্জ বাজার", "হাজীগঞ্জ", "50000"]],
  },
  suppliers: {
    title: "সরবরাহকারী",
    fields: [
      { key: "name", label: "নাম", required: true, aliases: ["name", "supplier", "নাম"] },
      { key: "phone", label: "মোবাইল", aliases: ["phone", "mobile", "মোবাইল"], type: "phone" },
      { key: "address", label: "ঠিকানা", aliases: ["address", "ঠিকানা"] },
    ],
    sample: [["name", "phone", "address"], ["BSRM ডিলার, চাঁদপুর", "01811111111", "চাঁদপুর"]],
  },
  opening_stock: {
    title: "প্রারম্ভিক স্টক",
    fields: [
      { key: "unit_code", label: "ইউনিট (MBM1..MBM4)", required: true, aliases: ["unit_code", "unit", "ইউনিট"] },
      { key: "sku", label: "SKU", required: true, aliases: ["sku", "code", "কোড"] },
      { key: "qty", label: "পরিমাণ (মূল এককে)", required: true, aliases: ["qty", "quantity", "পরিমাণ"], type: "number" },
      { key: "unit_cost", label: "একক cost", required: true, aliases: ["unit_cost", "cost", "rate", "দর"], type: "number" },
    ],
    sample: [["unit_code", "sku", "qty", "unit_cost"], ["MBM2", "BRK-1", "50000", "9.50"]],
  },
  opening_customer_balances: {
    title: "গ্রাহকের প্রারম্ভিক ব্যালান্স",
    fields: [
      { key: "phone", label: "মোবাইল", required: true, aliases: ["phone", "mobile", "মোবাইল"], type: "phone" },
      { key: "unit_code", label: "ইউনিট", required: true, aliases: ["unit_code", "unit", "ইউনিট"] },
      { key: "balance", label: "ব্যালান্স (+ পাওনা, − অগ্রিম)", required: true, aliases: ["balance", "amount", "ব্যালান্স"], type: "number" },
    ],
    sample: [["phone", "unit_code", "balance"], ["01712345678", "MBM3", "12500"], ["01812345678", "MBM3", "-3000"]],
  },
  opening_supplier_balances: {
    title: "সরবরাহকারীর প্রারম্ভিক ব্যালান্স",
    fields: [
      { key: "supplier", label: "সরবরাহকারীর নাম বা কোড", required: true, aliases: ["supplier", "name", "code", "সরবরাহকারী"] },
      { key: "unit_code", label: "ইউনিট", required: true, aliases: ["unit_code", "unit", "ইউনিট"] },
      { key: "balance", label: "ব্যালান্স (+ দেনা, − অগ্রিম)", required: true, aliases: ["balance", "amount", "ব্যালান্স"], type: "number" },
    ],
    sample: [["supplier", "unit_code", "balance"], ["BSRM ডিলার, চাঁদপুর", "MBM3", "250000"]],
  },
  opening_cash: {
    title: "প্রারম্ভিক নগদ/ব্যাংক",
    fields: [
      { key: "unit_code", label: "ইউনিট", required: true, aliases: ["unit_code", "unit", "ইউনিট"] },
      { key: "account", label: "হিসাব (cash/bank/mobile_bank)", required: true, aliases: ["account", "হিসাব"] },
      { key: "amount", label: "টাকা", required: true, aliases: ["amount", "টাকা"], type: "number" },
    ],
    sample: [["unit_code", "account", "amount"], ["MBM1", "cash", "35000"]],
  },
};

const norm = (s: string) => s.toString().trim().toLowerCase().replace(/[\s_-]+/g, " ");

// ───────────── File parsing ─────────────

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", inQ = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQ) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') inQ = false;
      else cell += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  return rows;
}

export async function parseFile(fileName: string, buf: Buffer): Promise<string[][]> {
  if (/\.xlsx$/i.test(fileName)) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as any);
    const ws = wb.worksheets[0];
    const rows: string[][] = [];
    ws.eachRow({ includeEmpty: false }, (r) => {
      const vals = (r.values as any[]).slice(1).map((v) => (v == null ? "" : typeof v === "object" && "text" in v ? String(v.text) : typeof v === "object" && "result" in v ? String(v.result) : String(v)));
      rows.push(vals);
    });
    return rows;
  }
  if (/\.(csv|txt)$/i.test(fileName)) return parseCsv(buf.toString("utf8"));
  throw new ValidationError("শুধু .csv বা .xlsx ফাইল");
}

export function templateCsv(kind: ImportKind): string {
  return "﻿" + TEMPLATES[kind].sample.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(",")).join("\n") + "\n";
}

// ───────────── Validation ─────────────

function mapRow(kind: ImportKind, header: string[], row: string[], mapping: Record<string, string>) {
  const out: Record<string, string> = {};
  const nh = header.map(norm);
  for (const f of TEMPLATES[kind].fields) {
    const want = mapping[f.key] ? [norm(mapping[f.key])] : [norm(f.key), ...f.aliases.map(norm)];
    const idx = nh.findIndex((h) => want.includes(h));
    out[f.key] = idx >= 0 ? (row[idx] ?? "").toString().trim() : "";
  }
  return out;
}

async function validateRows(db: Db, kind: ImportKind, rows: Record<string, string>[]) {
  const units = new Map((await q(db, "select id, code from units")).map((u) => [u.code.toUpperCase(), u.id]));
  const uoms = new Set((await q(db, "select code from uoms")).map((u) => u.code));
  const seen = new Map<string, number>();
  const out: { data: any; errors: string[]; duplicateOf: string | null }[] = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i], errors: string[] = [], data: any = {};
    let dupKey: string | null = null, duplicateOf: string | null = null;
    for (const f of TEMPLATES[kind].fields) {
      const v = r[f.key];
      if (f.required && !v) { errors.push(`${f.label} নেই`); continue; }
      if (!v) { data[f.key] = null; continue; }
      if (f.type === "number") {
        const n = parseNumberInput(v);
        if (n === null) errors.push(`${f.label} সংখ্যা নয়: "${v}"`); else data[f.key] = n;
      } else if (f.type === "phone") {
        const p = normalizePhone(v);
        if (!p) errors.push(`${f.label} সঠিক নয়: "${v}"`); else data[f.key] = p;
      } else if (f.type === "bool") data[f.key] = /^(1|y|yes|true|হ্যাঁ|হা)$/i.test(v);
      else data[f.key] = v;
    }
    if (data.unit_code !== undefined && data.unit_code !== null) {
      const id = units.get(String(data.unit_code).toUpperCase().replace(/\s/g, ""));
      if (!id) errors.push(`ইউনিট "${data.unit_code}" নেই`); else data.unit_id = id;
    }
    switch (kind) {
      case "products":
        if (data.base_uom && !uoms.has(data.base_uom)) errors.push(`একক "${data.base_uom}" সমর্থিত নয়`);
        data.conversion_list = [];
        for (const part of String(data.conversions ?? "").split(/[;|]/).map((s) => s.trim()).filter(Boolean)) {
          const [u, f] = part.split("=").map((s) => s.trim());
          if (!uoms.has(u) || parseNumberInput(f) === null || D(parseNumberInput(f)!).lte(0)) errors.push(`রূপান্তর "${part}" সঠিক নয়`);
          else data.conversion_list.push({ uom: u, factor: parseNumberInput(f) });
        }
        dupKey = data.sku?.toUpperCase();
        if (dupKey && (await maybeOne(db, "select id from products where upper(sku)=$1", [dupKey]))) duplicateOf = `পণ্য SKU ${data.sku} আগে থেকেই আছে`;
        break;
      case "customers":
        dupKey = data.phone;
        if (dupKey) { const c = await maybeOne(db, "select code, name from customers where phone=$1 or alt_phone=$1", [dupKey]); if (c) duplicateOf = `গ্রাহক ${c.code} (${c.name}) একই মোবাইল`; }
        break;
      case "suppliers":
        dupKey = (data.phone ?? data.name?.toLowerCase()) || null;
        if (data.name) { const s = await maybeOne(db, "select code from suppliers where lower(name)=lower($1) or (phone is not null and phone=$2)", [data.name, data.phone ?? "-"]); if (s) duplicateOf = `সরবরাহকারী ${s.code} আগে থেকেই আছে`; }
        break;
      case "opening_stock": {
        const p = data.sku ? await maybeOne(db, "select id from products where upper(sku)=upper($1)", [data.sku]) : null;
        if (data.sku && !p) errors.push(`SKU "${data.sku}" পাওয়া যায়নি (আগে পণ্য import করুন)`);
        if (p) data.product_id = p.id;
        if (data.qty && D(data.qty).lte(0)) errors.push("পরিমাণ শূন্যের বেশি হতে হবে");
        if (data.unit_cost && D(data.unit_cost).lt(0)) errors.push("cost ঋণাত্মক");
        dupKey = `${data.unit_code}|${String(data.sku).toUpperCase()}`;
        break;
      }
      case "opening_customer_balances": {
        const c = data.phone ? await maybeOne(db, "select id from customers where phone=$1", [data.phone]) : null;
        if (data.phone && !c) errors.push("এই মোবাইলের গ্রাহক নেই (আগে গ্রাহক import করুন)");
        if (c) data.customer_id = c.id;
        if (data.balance && D(data.balance).eq(0)) errors.push("শূন্য ব্যালান্স");
        dupKey = `${data.unit_code}|${data.phone}`;
        break;
      }
      case "opening_supplier_balances": {
        const s = data.supplier ? await maybeOne(db, "select id from suppliers where lower(name)=lower($1) or code=$1", [data.supplier]) : null;
        if (data.supplier && !s) errors.push("সরবরাহকারী পাওয়া যায়নি");
        if (s) data.supplier_id = s.id;
        dupKey = `${data.unit_code}|${String(data.supplier).toLowerCase()}`;
        break;
      }
      case "opening_cash": {
        const a = data.account ? await maybeOne(db, "select id from accounts where is_cash_like and (system_key=$1 or code=$1)", [data.account]) : null;
        if (data.account && !a) errors.push("হিসাব cash/bank/mobile_bank হতে হবে");
        if (a) data.account_id = a.id;
        dupKey = `${data.unit_code}|${data.account}`;
        break;
      }
    }
    if (dupKey) {
      if (seen.has(dupKey)) duplicateOf = duplicateOf ?? `ফাইলের ${seen.get(dupKey)} নম্বর সারির সাথে ডুপ্লিকেট`;
      else seen.set(dupKey, i + 2);
    }
    out.push({ data, errors, duplicateOf });
  }
  return out;
}

function summarise(kind: ImportKind, rows: { data: any; errors: string[]; action: string }[]) {
  const ok = rows.filter((r) => !r.errors.length && r.action === "create");
  const byUnit: Record<string, { rows: number; qty: string; value: string; amount: string }> = {};
  for (const r of ok) {
    const u = r.data.unit_code ?? "-";
    const s = (byUnit[u] ??= { rows: 0, qty: "0", value: "0", amount: "0" });
    s.rows++;
    if (kind === "opening_stock") { s.qty = qty(D(s.qty).plus(r.data.qty)); s.value = money(D(s.value).plus(D(r.data.qty).mul(r.data.unit_cost))); }
    if (kind === "opening_customer_balances" || kind === "opening_supplier_balances") s.amount = money(D(s.amount).plus(r.data.balance));
    if (kind === "opening_cash") s.amount = money(D(s.amount).plus(r.data.amount));
  }
  const total = Object.values(byUnit).reduce((a, s) => ({ rows: a.rows + s.rows, qty: qty(D(a.qty).plus(s.qty)), value: money(D(a.value).plus(s.value)), amount: money(D(a.amount).plus(s.amount)) }), { rows: 0, qty: "0", value: "0", amount: "0" });
  return { byUnit, total };
}

export async function createImportBatch(db: Db, actor: Actor, kind: ImportKind, fileName: string, buf: Buffer, mapping: Record<string, string> = {}) {
  requirePerm(actor, "import.manage");
  if (!TEMPLATES[kind]) throw new ValidationError("import-এর ধরন সঠিক নয়");
  const table = await parseFile(fileName, buf);
  if (table.length < 2) throw new ValidationError("ফাইলে header ও অন্তত একটি সারি থাকতে হবে");
  if (table.length > 20001) throw new ValidationError("একবারে সর্বোচ্চ ২০,০০০ সারি");
  const [header, ...body] = table;
  const missing = TEMPLATES[kind].fields.filter((f) => f.required && !header.map(norm).some((h) => (mapping[f.key] ? [norm(mapping[f.key])] : [norm(f.key), ...f.aliases.map(norm)]).includes(h)));
  if (missing.length) throw new ValidationError(`প্রয়োজনীয় কলাম পাওয়া যায়নি: ${missing.map((m) => m.label).join(", ")}। Mapping দিন বা template ব্যবহার করুন।`);
  const mapped = body.map((r) => mapRow(kind, header, r, mapping));
  const validated = await validateRows(db, kind, mapped);
  const rows = validated.map((v) => ({ ...v, action: v.duplicateOf ? "skip" : "create" }));
  const summary = summarise(kind, rows);
  const b = await one(db,
    "insert into import_batches(kind, file_name, mapping, row_count, error_count, duplicate_count, summary, created_by) values ($1,$2,$3,$4,$5,$6,$7,$8) returning *",
    [kind, fileName, JSON.stringify(mapping), rows.length, rows.filter((r) => r.errors.length).length, rows.filter((r) => r.duplicateOf).length, JSON.stringify(summary), actor.id]);
  for (let i = 0; i < rows.length; i++) {
    await db.query("insert into import_rows(batch_id, row_no, raw, data, errors, duplicate_of, action) values ($1,$2,$3,$4,$5,$6,$7)",
      [b.id, i + 2, JSON.stringify(body[i]), JSON.stringify(rows[i].data), JSON.stringify(rows[i].errors), rows[i].duplicateOf, rows[i].action]);
  }
  await audit(db, { userId: actor.id, action: "upload", entity: "import_batch", entityId: b.id, data: { kind, fileName, rows: rows.length } });
  return b;
}

export async function getImportBatch(db: Db, actor: Actor, id: number) {
  requirePerm(actor, "import.manage");
  const b = await maybeOne(db, "select b.*, u.full_name as created_by_name, a.full_name as approved_by_name from import_batches b left join users u on u.id=b.created_by left join users a on a.id=b.approved_by where b.id=$1", [id]);
  if (!b) throw new NotFoundError();
  b.rows = await q(db, "select * from import_rows where batch_id=$1 order by row_no", [id]);
  return b;
}

export async function listImportBatches(db: Db, actor: Actor) {
  requirePerm(actor, "import.manage");
  return q(db, "select b.*, u.full_name as created_by_name from import_batches b left join users u on u.id=b.created_by order by id desc limit 100");
}

export async function setRowAction(db: Db, actor: Actor, batchId: number, rowId: number, action: "create" | "skip") {
  requirePerm(actor, "import.manage");
  const b = await one(db, "select * from import_batches where id=$1 for update", [batchId]);
  if (b.status !== "validated") throw new AppError("অনুমোদনের পর সারি বদলানো যায় না");
  await db.query("update import_rows set action=$3 where id=$2 and batch_id=$1", [batchId, rowId, action]);
}

/**
 * Approve: requires import.approve, a different person than the uploader (owner excepted), no error rows
 * left as "create", and — for opening balances — control totals that match the file (reconciliation with Bookkeeper).
 */
export async function approveImportBatch(db: Db, actor: Actor, id: number, control: { totalQty?: string; totalValue?: string; totalAmount?: string } = {}) {
  requirePerm(actor, "import.approve");
  const b = await maybeOne(db, "select * from import_batches where id=$1 for update", [id]);
  if (!b) throw new NotFoundError();
  if (b.status !== "validated") throw new AppError("এই ব্যাচ অনুমোদনযোগ্য অবস্থায় নেই");
  if (b.created_by === actor.id && actor.role !== "owner") throw new ForbiddenError("নিজের আপলোড নিজে অনুমোদন করা যায় না");
  const bad = await one(db, "select count(*)::int n from import_rows where batch_id=$1 and action='create' and jsonb_array_length(errors) > 0", [id]);
  if (bad.n) throw new ValidationError(`${bad.n}টি ত্রুটিপূর্ণ সারি আছে — ঠিক করে আবার আপলোড করুন অথবা "বাদ দিন" করুন`);
  const rows = await q(db, "select data, errors, action from import_rows where batch_id=$1", [id]);
  const summary = summarise(b.kind, rows as any);
  const t = summary.total;
  const mism: string[] = [];
  if (b.kind === "opening_stock") {
    if (control.totalQty === undefined || control.totalValue === undefined) throw new ValidationError("Bookkeeper থেকে মোট পরিমাণ ও মোট মূল্য (control total) দিন");
    if (!D(control.totalQty).eq(t.qty)) mism.push(`পরিমাণ: ফাইল ${t.qty}, control ${control.totalQty}`);
    if (!D(control.totalValue).eq(t.value)) mism.push(`মূল্য: ফাইল ${t.value}, control ${control.totalValue}`);
  }
  if (["opening_customer_balances", "opening_supplier_balances", "opening_cash"].includes(b.kind)) {
    if (control.totalAmount === undefined) throw new ValidationError("Bookkeeper থেকে মোট ব্যালান্স (control total) দিন");
    if (!D(control.totalAmount).eq(t.amount)) mism.push(`মোট: ফাইল ${t.amount}, control ${control.totalAmount}`);
  }
  if (mism.length) throw new ValidationError(`Control total মিলছে না — ${mism.join("; ")}`);
  await db.query("update import_batches set status='approved', approved_by=$2, approved_at=now(), summary=$3 where id=$1", [id, actor.id, JSON.stringify({ ...summary, control })]);
  await audit(db, { userId: actor.id, action: "approve", entity: "import_batch", entityId: id, data: control });
}

export async function rejectImportBatch(db: Db, actor: Actor, id: number) {
  requirePerm(actor, "import.approve");
  const b = await one(db, "select * from import_batches where id=$1 for update", [id]);
  if (b.status === "posted") throw new AppError("পোস্ট করা ব্যাচ বাতিল করা যায় না");
  await db.query("update import_batches set status='rejected' where id=$1", [id]);
  await audit(db, { userId: actor.id, action: "reject", entity: "import_batch", entityId: id });
}

/** Post an approved batch in one transaction (all rows or nothing). */
export async function postImportBatch(db: Db, actor: Actor, id: number) {
  requirePerm(actor, "import.approve");
  const b = await maybeOne(db, "select * from import_batches where id=$1 for update", [id]);
  if (!b) throw new NotFoundError();
  if (b.status === "posted") return { alreadyPosted: true, created: 0 };
  if (b.status !== "approved") throw new AppError("আগে অনুমোদন করুন");
  const rows = await q(db, "select * from import_rows where batch_id=$1 and action='create' order by row_no", [id]);
  const catCache = new Map<string, number>(), brandCache = new Map<string, number>();
  let created = 0;
  for (const r of rows) {
    const d = r.data;
    const ref = `import:${id}:${r.row_no}`;
    switch (b.kind as ImportKind) {
      case "products": {
        let cat = catCache.get(d.category);
        if (!cat) { cat = (await one(db, "insert into categories(name_bn) values ($1) on conflict (name_bn) do update set name_bn=excluded.name_bn returning id", [d.category])).id as number; catCache.set(d.category, cat); }
        let brand: number | null = null;
        if (d.brand) { brand = brandCache.get(d.brand) ?? (await one(db, "insert into brands(name) values ($1) on conflict (name) do update set name=excluded.name returning id", [d.brand])).id; brandCache.set(d.brand, brand!); }
        await upsertProduct(db, { ...actor, role: "owner" } as Actor, { sku: d.sku, name_bn: d.name_bn, name_en: d.name_en, category_id: cat, brand_id: brand, grade: d.grade, size: d.size, base_uom: d.base_uom, description: d.description, is_public: d.is_public ?? true, conversions: d.conversion_list });
        break;
      }
      case "customers": await createCustomer(db, null, { name: d.name, phone: d.phone, alt_phone: d.alt_phone, address: d.address, area: d.area, credit_limit: d.credit_limit }); break;
      case "suppliers": await createSupplier(db, null, { name: d.name, phone: d.phone, address: d.address }); break;
      case "opening_stock": {
        const wh = await one(db, "select id from warehouses where unit_id=$1 order by id limit 1", [d.unit_id]);
        await postOpeningStock(db, actor, { warehouseId: wh.id, productId: d.product_id, qtyBase: d.qty, unitCost: d.unit_cost, ref });
        break;
      }
      case "opening_customer_balances": await postOpeningCustomerBalance(db, actor, { customerId: d.customer_id, unitId: d.unit_id, amount: d.balance, ref }); break;
      case "opening_supplier_balances": await postOpeningSupplierBalance(db, actor, { supplierId: d.supplier_id, unitId: d.unit_id, amount: d.balance, ref }); break;
      case "opening_cash": await postOpeningCash(db, actor, { accountId: d.account_id, unitId: d.unit_id, amount: d.amount, ref }); break;
    }
    created++;
  }
  await db.query("update import_batches set status='posted', posted_at=now() where id=$1", [id]);
  await audit(db, { userId: actor.id, action: "post", entity: "import_batch", entityId: id, data: { created } });
  return { alreadyPosted: false, created };
}

/** Error report as CSV for the uploader to fix in Excel. */
export async function errorReportCsv(db: Db, actor: Actor, id: number): Promise<string> {
  const b = await getImportBatch(db, actor, id);
  const lines = [["row", "errors", "duplicate", "raw"].join(",")];
  for (const r of b.rows) {
    if (!r.errors.length && !r.duplicate_of) continue;
    const esc = (s: string) => `"${String(s).replace(/"/g, '""')}"`;
    lines.push([r.row_no, esc(r.errors.join("; ")), esc(r.duplicate_of ?? ""), esc(r.raw.join(" | "))].join(","));
  }
  return "﻿" + lines.join("\n") + "\n";
}
