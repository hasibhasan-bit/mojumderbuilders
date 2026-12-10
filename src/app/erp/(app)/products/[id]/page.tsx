import { getPool } from "@/lib/db";
import { requireActor } from "@/lib/session";
import { load, plain } from "@/lib/page";
import { getProduct } from "@/services/catalog";
import { categories, brands, uomList, allUnits } from "@/services/lookups";
import ProductForm from "@/components/ProductForm";
import { PageHead, Denied } from "@/components/ui";

export default async function EditProduct({ params }: { params: Promise<{ id: string }> }) {
  await requireActor();
  const { id } = await params;
  const db = getPool();
  const r = await load(() => getProduct(db, Number(id)));
  if (r.error) return <Denied message={r.error} />;
  const [c, b, u, un] = await Promise.all([categories(db), brands(db), uomList(db), allUnits(db)]);
  return <><PageHead title={r.data!.name_bn} back="/erp/products" /><ProductForm p={plain(r.data)} cats={c} brands={b} uoms={u} units={un} /></>;
}
