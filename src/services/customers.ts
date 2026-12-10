import { Db, maybeOne, one, q } from "@/lib/db";
import { Actor, requirePerm, unitScope } from "@/lib/permissions";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { normalizePhone } from "@/lib/phone";
import { nextDocNo } from "@/lib/numbering";
import { audit } from "@/lib/audit";

export interface CustomerInput {
  name: string; phone: string; alt_phone?: string | null; address?: string | null; area?: string | null;
  credit_limit?: string | null; home_unit_id?: number | null; notes?: string | null;
}

export async function createCustomer(db: Db, actor: Actor | null, input: CustomerInput) {
  if (actor) requirePerm(actor, "customer.edit");
  const phone = normalizePhone(input.phone);
  if (!phone) throw new ValidationError("সঠিক মোবাইল নম্বর দিন");
  const alt = input.alt_phone ? normalizePhone(input.alt_phone) : null;
  if (input.alt_phone && !alt) throw new ValidationError("বিকল্প মোবাইল নম্বর সঠিক নয়");
  if (!input.name?.trim()) throw new ValidationError("নাম দরকার");
  const code = await nextDocNo(db, "C");
  const c = await one(db,
    `insert into customers(code,name,phone,alt_phone,address,area,credit_limit,home_unit_id,notes,created_by)
     values ($1,$2,$3,$4,$5,$6,coalesce($7,0),$8,$9,$10) returning *`,
    [code, input.name.trim(), phone, alt, input.address ?? null, input.area ?? null, input.credit_limit ?? null, input.home_unit_id ?? null, input.notes ?? null, actor?.id ?? null]);
  await audit(db, { userId: actor?.id, action: "create", entity: "customer", entityId: c.id, data: c });
  return c;
}

export async function updateCustomer(db: Db, actor: Actor, id: number, input: CustomerInput) {
  requirePerm(actor, "customer.edit");
  const phone = normalizePhone(input.phone);
  if (!phone) throw new ValidationError("সঠিক মোবাইল নম্বর দিন");
  const before = await maybeOne(db, "select * from customers where id=$1 for update", [id]);
  if (!before) throw new NotFoundError();
  const c = await one(db,
    `update customers set name=$2, phone=$3, alt_phone=$4, address=$5, area=$6, credit_limit=coalesce($7,0), home_unit_id=$8, notes=$9 where id=$1 returning *`,
    [id, input.name.trim(), phone, input.alt_phone ? normalizePhone(input.alt_phone) : null, input.address ?? null, input.area ?? null, input.credit_limit ?? null, input.home_unit_id ?? null, input.notes ?? null]);
  await audit(db, { userId: actor.id, action: "update", entity: "customer", entityId: id, data: { before, after: c } });
  return c;
}

export async function findCustomersByPhone(db: Db, phone: string) {
  const p = normalizePhone(phone);
  if (!p) return [];
  return q(db, "select * from customers where phone=$1 or alt_phone=$1 order by id", [p]);
}

export async function searchCustomers(db: Db, actor: Actor, term?: string) {
  requirePerm(actor, "customer.view");
  const t = (term ?? "").trim();
  const phone = normalizePhone(t);
  return q(db,
    `select c.*,
        coalesce((select sum(jl.debit - jl.credit) from journal_lines jl join accounts a on a.id=jl.account_id where a.system_key='ar' and jl.customer_id=c.id),0) as receivable,
        coalesce((select sum(jl.credit - jl.debit) from journal_lines jl join accounts a on a.id=jl.account_id where a.system_key='customer_advance' and jl.customer_id=c.id),0) as advance
       from customers c
      where ($1 = '' or c.name ilike '%' || $1 || '%' or c.code ilike $1 || '%' or c.phone = $2)
      order by c.name limit 200`, [t, phone ?? "-"]);
}

/** Balances across the units the actor may see. */
export async function customerBalances(db: Db, actor: Actor, customerId: number) {
  const scope = unitScope(actor);
  const r = await one(db,
    `select
       coalesce(sum(case when a.system_key='ar' then jl.debit - jl.credit end),0) as receivable,
       coalesce(sum(case when a.system_key='customer_advance' then jl.credit - jl.debit end),0) as advance
     from journal_lines jl join accounts a on a.id=jl.account_id
     where jl.customer_id=$1 and ($2::smallint[] is null or jl.unit_id = any($2))`, [customerId, scope]);
  return { receivable: r.receivable as string, advance: r.advance as string };
}

export async function getCustomerProfile(db: Db, actor: Actor, id: number) {
  requirePerm(actor, "customer.view");
  const c = await maybeOne(db, "select * from customers where id=$1", [id]);
  if (!c) throw new NotFoundError("গ্রাহক পাওয়া যায়নি");
  const scope = unitScope(actor);
  const balances = await customerBalances(db, actor, id);
  const orders = await q(db,
    `select o.*, u.code as unit_code from orders o left join units u on u.id=o.unit_id
      where o.customer_id=$1 and ($2::smallint[] is null or o.unit_id = any($2)) order by o.created_at desc limit 100`, [id, scope]);
  const invoices = await q(db,
    `select i.*, u.code as unit_code, i.total - i.settled as outstanding from invoices i join units u on u.id=i.unit_id
      where i.customer_id=$1 and ($2::smallint[] is null or i.unit_id = any($2)) order by i.invoice_date desc, i.id desc limit 100`, [id, scope]);
  const receipts = await q(db,
    `select r.*, u.code as unit_code, r.amount - r.applied as unapplied from customer_receipts r join units u on u.id=r.unit_id
      where r.customer_id=$1 and ($2::smallint[] is null or r.unit_id = any($2)) order by r.receipt_date desc, r.id desc limit 100`, [id, scope]);
  const allocations = await q(db,
    `select ca.*, i.invoice_no,
            case ca.source_type when 'receipt' then (select receipt_no from customer_receipts where id=ca.source_id)
                                when 'credit_note' then (select return_no from sales_returns where id=ca.source_id) else 'OPENING' end as source_no
       from customer_allocations ca join invoices i on i.id=ca.invoice_id
      where ca.customer_id=$1 and ($2::smallint[] is null or i.unit_id = any($2)) order by ca.id desc`, [id, scope]);
  const followups = await q(db,
    `select id, order_no, next_followup_at, status from orders where customer_id=$1 and next_followup_at is not null
        and status not in ('completed','cancelled') and ($2::smallint[] is null or unit_id = any($2)) order by next_followup_at`, [id, scope]);
  const ledger = await q(db,
    `select je.entry_date, je.entry_no, je.source_type, je.memo, a.system_key, jl.debit, jl.credit, jl.unit_id
       from journal_lines jl join journal_entries je on je.id=jl.entry_id join accounts a on a.id=jl.account_id
      where jl.customer_id=$1 and a.system_key in ('ar','customer_advance') and ($2::smallint[] is null or jl.unit_id = any($2))
      order by je.entry_date, je.id`, [id, scope]);
  return { customer: c, balances, orders, invoices, receipts, allocations, followups, ledger };
}
