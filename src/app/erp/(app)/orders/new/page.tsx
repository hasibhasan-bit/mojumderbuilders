import { getPool } from "@/lib/db";
import { requireActor } from "@/lib/session";
import { unitsFor, productOptions } from "@/services/lookups";
import { searchCustomers } from "@/services/customers";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import LinesInput from "@/components/LinesInput";
import { PageHead } from "@/components/ui";
import { createOrderAction } from "../../../actions";
import { plain } from "@/lib/page";

export const dynamic = "force-dynamic";

export default async function NewOrder({ searchParams }: { searchParams: Promise<{ customer?: string }> }) {
  const a = await requireActor();
  const db = getPool();
  const sp = await searchParams;
  const [units, products, customers] = await Promise.all([unitsFor(db, a), productOptions(db), searchCustomers(db, a, "")]);
  return (
    <>
      <PageHead title="নতুন অর্ডার এন্ট্রি (ফোন / কাউন্টার / WhatsApp)" back="/erp/orders" />
      <ActionForm action={createOrderAction} className="card">
        <div className="grid c3">
          <div><label>উৎস</label><select name="source" defaultValue="phone"><option value="phone">ফোন</option><option value="counter">কাউন্টার</option><option value="whatsapp">WhatsApp</option><option value="website">ওয়েবসাইট (ম্যানুয়াল)</option></select></div>
          <div><label>ইউনিট</label><select name="unit_id" required>{units.map((u) => <option key={u.id} value={u.id}>{u.name_bn}</option>)}</select></div>
          <div><label>পুরোনো গ্রাহক (ঐচ্ছিক)</label><select name="customer_id" defaultValue={sp.customer ?? ""}><option value="">— নতুন / তালিকায় নেই —</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.phone}</option>)}</select></div>
          <div><label>নাম</label><input name="contact_name" /></div>
          <div><label>মোবাইল</label><input name="contact_phone" inputMode="tel" /></div>
          <div className="shrink"><label><input type="checkbox" name="new_customer" value="1" style={{ width: "auto", minHeight: 0 }} /> নতুন গ্রাহক হিসেবে সংরক্ষণ</label></div>
          <div style={{ gridColumn: "1 / -1" }}><label>ডেলিভারির ঠিকানা</label><input name="delivery_address" /></div>
          <div><label>পছন্দের তারিখ</label><input type="date" name="preferred_date" /></div>
          <div><label>পরবর্তী ফলোআপ</label><input type="datetime-local" name="next_followup_at" /></div>
          <div><label>মন্তব্য</label><input name="note" /></div>
        </div>
        <h3>আইটেম</h3>
        <LinesInput products={plain(products) as any} withRate />
        <p className="muted">দর এখানে দিলে খসড়া হিসেবে থাকবে; চূড়ান্ত দর কোটেশনে নির্ধারিত হবে।</p>
        <SubmitButton>অর্ডার সংরক্ষণ</SubmitButton>
      </ActionForm>
    </>
  );
}
