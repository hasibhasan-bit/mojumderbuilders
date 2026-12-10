import { getPool } from "@/lib/db";
import { requireActor } from "@/lib/session";
import { allUnits } from "@/services/lookups";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import CustomerFields from "@/components/CustomerFields";
import { PageHead } from "@/components/ui";
import { customerAction } from "../../../actions";

export default async function NewCustomer() {
  await requireActor();
  const units = await allUnits(getPool());
  return (
    <>
      <PageHead title="নতুন গ্রাহক" back="/erp/customers" />
      <ActionForm action={customerAction} className="card"><CustomerFields units={units} /><SubmitButton>সংরক্ষণ</SubmitButton></ActionForm>
    </>
  );
}
