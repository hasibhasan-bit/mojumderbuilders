import { Db, q } from "@/lib/db";
import { Actor, unitScope } from "@/lib/permissions";

export const unitsFor = (db: Db, a: Actor) => q(db, "select * from units where ($1::smallint[] is null or id = any($1)) order by id", [unitScope(a)]);
export const allUnits = (db: Db) => q(db, "select * from units order by id");
export const warehousesFor = (db: Db, a: Actor) => q(db, "select w.*, u.code as unit_code from warehouses w join units u on u.id=w.unit_id where w.active and ($1::smallint[] is null or w.unit_id = any($1)) order by w.id", [unitScope(a)]);
export const allWarehouses = (db: Db) => q(db, "select w.*, u.code as unit_code from warehouses w join units u on u.id=w.unit_id where w.active order by w.id");
export const productOptions = (db: Db) => q(db,
  `select p.id, p.name_bn, p.sku, p.base_uom, coalesce(json_agg(json_build_object('uom', pu.uom, 'factor', pu.factor) order by pu.factor) filter (where pu.uom is not null), '[]') as uoms
     from products p left join product_uoms pu on pu.product_id=p.id where p.active group by p.id order by p.name_bn`);
export const staffOptions = (db: Db) => q(db, "select id, full_name, role from users where active order by full_name");
export const cashAccounts = (db: Db) => q(db, "select id, code, name_bn, system_key from accounts where is_cash_like and active order by code");
export const categories = (db: Db) => q(db, "select * from categories order by sort, name_bn");
export const brands = (db: Db) => q(db, "select * from brands order by name");
export const uomList = (db: Db) => q(db, "select * from uoms order by code");
export const openTrips = (db: Db, a: Actor) => q(db, "select t.id, t.trip_no, t.trip_date, v.reg_no from trips t join vehicles v on v.id=t.vehicle_id where t.status='open' and ($1::smallint[] is null or t.unit_id = any($1)) order by t.id desc", [unitScope(a)]);
