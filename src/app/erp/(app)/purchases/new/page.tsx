import { getPool } from "@/lib/db";
import { requireActor } from "@/lib/session";
import { plain } from "@/lib/page";
import { listSuppliers } from "@/services/purchasing";
import { unitsFor, productOptions } from "@/services/lookups";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import LinesInput from "@/components/LinesInput";
import { PageHead } from "@/components/ui";
import { poAction } from "../../../actions";

export default async function NewPO() {
  const a = await requireActor();
  const db = getPool();
  const [sup, units, products] = await Promise.all([listSuppliers(db, a), unitsFor(db, a), productOptions(db)]);
  return (
    <>
      <PageHead title="নতুন ক্রয় আদেশ" back="/erp/purchases" />
      <ActionForm action={poAction} className="card">
        <div className="grid c3">
          <div><label>সরবরাহকারী</label><select name="supplier_id" required>{sup.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
          <div><label>ইউনিট</label><select name="unit_id">{units.map((u) => <option key={u.id} value={u.id}>{u.code}</option>)}</select></div>
          <div><label>প্রত্যাশিত তারিখ</label><input type="date" name="expected_date" /></div>
        </div>
        <LinesInput products={plain(products) as any} withRate />
        <label>নোট</label><input name="notes" />
        <SubmitButton>ক্রয় আদেশ সংরক্ষণ</SubmitButton>
      </ActionForm>
    </>
  );
}
