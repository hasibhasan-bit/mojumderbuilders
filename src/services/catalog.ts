import { Db, maybeOne, one, q } from "@/lib/db";
import { D, qty } from "@/lib/num";
import { Actor, requirePerm } from "@/lib/permissions";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { audit } from "@/lib/audit";

/** Public catalog: only public, active products; never internal rates, costs or stock. */
export async function listPublicProducts(db: Db) {
  return q(
    db,
    `select p.id, p.sku, p.name_bn, p.name_en, p.grade, p.size, p.description, p.image_url, p.base_uom,
            c.name_bn as category, c.id as category_id, b.name as brand,
            case when p.show_price then p.public_price end as public_price,
            case when p.show_price then p.public_price_uom end as public_price_uom,
            coalesce((select json_agg(json_build_object('uom', pu.uom, 'name_bn', u.name_bn) order by pu.factor)
                        from product_uoms pu join uoms u on u.code=pu.uom
                       where pu.product_id=p.id and pu.allow_sale), '[]') as sale_uoms
       from products p join categories c on c.id=p.category_id left join brands b on b.id=p.brand_id
      where p.is_public and p.active
      order by c.sort, c.name_bn, p.name_bn`,
  );
}

export async function listCategories(db: Db) {
  return q(db, "select * from categories order by sort, name_bn");
}

/** Convert a quantity in `uom` to the product's base unit, only via an approved conversion rule. */
export async function toBase(db: Db, productId: number, uom: string, quantity: string, purpose: "sale" | "purchase" = "sale") {
  const r = await maybeOne<{ factor: string; allow_sale: boolean; allow_purchase: boolean }>(
    db, "select factor, allow_sale, allow_purchase from product_uoms where product_id=$1 and uom=$2", [productId, uom]);
  if (!r || (purpose === "sale" ? !r.allow_sale : !r.allow_purchase)) {
    throw new ValidationError(`এই পণ্যের জন্য "${uom}" একক অনুমোদিত নয়`);
  }
  const qn = D(quantity);
  if (!qn.isFinite() || qn.lte(0)) throw new ValidationError("পরিমাণ শূন্যের বেশি হতে হবে");
  return { factor: r.factor, qtyBase: qty(qn.mul(r.factor)) };
}

export async function getProduct(db: Db, id: number) {
  const p = await maybeOne(db, `select p.*, c.name_bn as category, b.name as brand from products p join categories c on c.id=p.category_id left join brands b on b.id=p.brand_id where p.id=$1`, [id]);
  if (!p) throw new NotFoundError("পণ্য পাওয়া যায়নি");
  p.uoms = await q(db, "select pu.*, u.name_bn from product_uoms pu join uoms u on u.code=pu.uom where product_id=$1 order by factor", [id]);
  p.unit_rates = await q(db, "select up.*, un.code as unit_code from unit_products up join units un on un.id=up.unit_id where product_id=$1 order by unit_id", [id]);
  return p;
}

export async function listProducts(db: Db) {
  return q(db, `select p.*, c.name_bn as category, b.name as brand from products p join categories c on c.id=p.category_id left join brands b on b.id=p.brand_id order by c.sort, p.name_bn`);
}

export interface ProductInput {
  sku: string; name_bn: string; name_en?: string | null; category_id: number; brand_id?: number | null;
  grade?: string | null; size?: string | null; base_uom: string; description?: string | null; image_url?: string | null;
  is_public?: boolean; show_price?: boolean; public_price?: string | null; public_price_uom?: string | null;
  conversions?: { uom: string; factor: string }[];
}

export async function upsertProduct(db: Db, actor: Actor, input: ProductInput, id?: number) {
  requirePerm(actor, "catalog.manage");
  if (!input.sku?.trim() || !input.name_bn?.trim()) throw new ValidationError("SKU ও নাম দরকার");
  const vals = [
    input.sku.trim(), input.name_bn.trim(), input.name_en ?? null, input.category_id, input.brand_id ?? null,
    input.grade ?? null, input.size ?? null, input.base_uom, input.description ?? null, input.image_url ?? null,
    input.is_public ?? true, input.show_price ?? false, input.public_price ?? null, input.public_price_uom ?? null,
  ];
  let pid: number;
  if (id) {
    await db.query(
      `update products set sku=$1,name_bn=$2,name_en=$3,category_id=$4,brand_id=$5,grade=$6,size=$7,base_uom=$8,description=$9,image_url=$10,
              is_public=$11,show_price=$12,public_price=$13,public_price_uom=$14 where id=$15`, [...vals, id]);
    pid = id;
  } else {
    pid = (await one(db,
      `insert into products(sku,name_bn,name_en,category_id,brand_id,grade,size,base_uom,description,image_url,is_public,show_price,public_price,public_price_uom)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) returning id`, vals)).id;
  }
  await db.query("insert into product_uoms(product_id, uom, factor) values ($1,$2,1) on conflict (product_id,uom) do update set factor=1", [pid, input.base_uom]);
  for (const c of input.conversions ?? []) {
    if (c.uom === input.base_uom) continue;
    if (D(c.factor).lte(0)) throw new ValidationError("রূপান্তর factor শূন্যের বেশি হতে হবে");
    await db.query("insert into product_uoms(product_id, uom, factor) values ($1,$2,$3) on conflict (product_id,uom) do update set factor=excluded.factor", [pid, c.uom, c.factor]);
  }
  await audit(db, { userId: actor.id, action: id ? "update" : "create", entity: "product", entityId: pid, data: input });
  return pid;
}
