import { getPool } from "@/lib/db";
import { requireActor } from "@/lib/session";
import { categories, brands, uomList, allUnits } from "@/services/lookups";
import ProductForm from "@/components/ProductForm";
import { PageHead } from "@/components/ui";

export default async function NewProduct() {
  await requireActor();
  const db = getPool();
  const [c, b, u, un] = await Promise.all([categories(db), brands(db), uomList(db), allUnits(db)]);
  return <><PageHead title="নতুন পণ্য" back="/erp/products" /><ProductForm cats={c} brands={b} uoms={u} units={un} /></>;
}
