import { Db, q, one } from "@/lib/db";
import { D, money } from "@/lib/num";
import { fmtTk, toBnDigits } from "@/lib/bn";
import { Actor, requirePerm, unitScope } from "@/lib/permissions";

const defRange = (f: { from?: string; to?: string }) => ({ from: f.from || "1900-01-01", to: f.to || "2999-12-31" });

/** Sales, COGS and gross margin by unit, from the ledger (so returns and discounts are included). */
export async function salesAndMarginByUnit(db: Db, actor: Actor, f: { from?: string; to?: string } = {}) {
  requirePerm(actor, "report.view");
  const r = defRange(f);
  return q(db,
    `select u.id as unit_id, u.code, u.name_bn,
            coalesce(sum(case when a.system_key='sales' then jl.credit - jl.debit end),0) as sales,
            coalesce(sum(case when a.system_key='sales_returns' then jl.debit - jl.credit end),0) as returns,
            coalesce(sum(case when a.system_key='sales_discount' then jl.debit - jl.credit end),0) as discount,
            coalesce(sum(case when a.system_key='freight_income' then jl.credit - jl.debit end),0) as freight_income,
            coalesce(sum(case when a.system_key='cogs' then jl.debit - jl.credit end),0) as cogs
       from units u
       left join journal_lines jl on jl.unit_id=u.id and jl.entry_id in (select id from journal_entries where entry_date between $2 and $3)
       left join accounts a on a.id=jl.account_id
      where ($1::smallint[] is null or u.id = any($1))
      group by u.id order by u.id`, [unitScope(actor), r.from, r.to]).then((rows) => rows.map((x) => {
        const net = D(x.sales).minus(x.returns).minus(x.discount);
        const gm = net.minus(x.cogs);
        return { ...x, net_sales: money(net), gross_margin: money(gm), margin_pct: net.gt(0) ? gm.div(net).mul(100).toFixed(1) : null };
      }));
}

export async function stockValuation(db: Db, actor: Actor) {
  requirePerm(actor, "report.view");
  const rows = await q(db,
    `select u.code as unit_code, w.name as warehouse_name, p.name_bn, p.sku, p.base_uom, b.on_hand, b.allocated, b.avg_cost, b.stock_value
       from stock_balances b join warehouses w on w.id=b.warehouse_id join units u on u.id=w.unit_id join products p on p.id=b.product_id
      where ($1::smallint[] is null or u.id = any($1)) and (b.on_hand <> 0 or b.stock_value <> 0) order by u.id, p.name_bn`, [unitScope(actor)]);
  const gl = await q(db,
    `select jl.unit_id, sum(jl.debit - jl.credit) as bal from journal_lines jl join accounts a on a.id=jl.account_id
      where a.system_key='inventory' and ($1::smallint[] is null or jl.unit_id = any($1)) group by jl.unit_id`, [unitScope(actor)]);
  return { rows, gl };
}

export async function cashBankBook(db: Db, actor: Actor, f: { accountId?: number; unitId?: number; from?: string; to?: string } = {}) {
  requirePerm(actor, "ledger.view");
  const r = defRange(f);
  const scope = unitScope(actor);
  const opening = await one(db,
    `select coalesce(sum(jl.debit - jl.credit),0) as bal from journal_lines jl join journal_entries je on je.id=jl.entry_id join accounts a on a.id=jl.account_id
      where a.is_cash_like and ($1::int is null or a.id=$1) and ($2::smallint is null or jl.unit_id=$2) and ($3::smallint[] is null or jl.unit_id=any($3)) and je.entry_date < $4`,
    [f.accountId ?? null, f.unitId ?? null, scope, r.from]);
  const rows = await q(db,
    `select je.entry_date, je.entry_no, je.source_type, je.source_id, je.memo, a.name_bn as account_name, u.code as unit_code, jl.debit, jl.credit
       from journal_lines jl join journal_entries je on je.id=jl.entry_id join accounts a on a.id=jl.account_id join units u on u.id=jl.unit_id
      where a.is_cash_like and ($1::int is null or a.id=$1) and ($2::smallint is null or jl.unit_id=$2) and ($3::smallint[] is null or jl.unit_id=any($3))
        and je.entry_date between $4 and $5 order by je.entry_date, je.id`, [f.accountId ?? null, f.unitId ?? null, scope, r.from, r.to]);
  let bal = D(opening.bal);
  return { opening: money(opening.bal), rows: rows.map((x) => ({ ...x, balance: money((bal = bal.plus(x.debit).minus(x.credit))) })), closing: money(bal) };
}

export async function cashPositions(db: Db, actor: Actor) {
  requirePerm(actor, "ledger.view");
  return q(db,
    `select u.code as unit_code, a.name_bn as account_name, coalesce(sum(jl.debit - jl.credit),0) as balance
       from journal_lines jl join accounts a on a.id=jl.account_id join units u on u.id=jl.unit_id
      where a.is_cash_like and ($1::smallint[] is null or jl.unit_id=any($1)) group by u.id, u.code, a.id, a.name_bn order by u.id, a.id`, [unitScope(actor)]);
}

/** Customer receivable ageing by invoice date (open invoices), less unapplied advances shown separately. */
export async function receivablesAgeing(db: Db, actor: Actor) {
  requirePerm(actor, "report.view");
  return q(db,
    `select c.id, c.code, c.name, c.phone, u.code as unit_code,
            sum(case when current_date - i.invoice_date <= 30 then i.total - i.settled else 0 end) as d0_30,
            sum(case when current_date - i.invoice_date between 31 and 60 then i.total - i.settled else 0 end) as d31_60,
            sum(case when current_date - i.invoice_date between 61 and 90 then i.total - i.settled else 0 end) as d61_90,
            sum(case when current_date - i.invoice_date > 90 then i.total - i.settled else 0 end) as d90_plus,
            sum(i.total - i.settled) as total,
            (select coalesce(sum(r.amount - r.applied),0) from customer_receipts r where r.customer_id=c.id and r.unit_id=i.unit_id) +
            (select coalesce(sum(s.credit_amount - s.applied),0) from sales_returns s where s.customer_id=c.id and s.unit_id=i.unit_id and s.status='posted') as unapplied_credit
       from invoices i join customers c on c.id=i.customer_id join units u on u.id=i.unit_id
      where i.status='posted' and i.total > i.settled and ($1::smallint[] is null or i.unit_id=any($1))
      group by c.id, u.code, i.unit_id order by total desc`, [unitScope(actor)]);
}

export async function payablesAgeing(db: Db, actor: Actor) {
  requirePerm(actor, "report.view");
  return q(db,
    `select s.id, s.code, s.name, u.code as unit_code,
            sum(case when current_date - b.bill_date <= 30 then b.total - b.settled else 0 end) as d0_30,
            sum(case when current_date - b.bill_date between 31 and 60 then b.total - b.settled else 0 end) as d31_60,
            sum(case when current_date - b.bill_date between 61 and 90 then b.total - b.settled else 0 end) as d61_90,
            sum(case when current_date - b.bill_date > 90 then b.total - b.settled else 0 end) as d90_plus,
            sum(b.total - b.settled) as total
       from supplier_bills b join suppliers s on s.id=b.supplier_id join units u on u.id=b.unit_id
      where b.status='posted' and b.total > b.settled and ($1::smallint[] is null or b.unit_id=any($1))
      group by s.id, u.code order by total desc`, [unitScope(actor)]);
}

export async function trialBalance(db: Db, actor: Actor, f: { unitId?: number; to?: string } = {}) {
  requirePerm(actor, "ledger.view");
  return q(db,
    `select a.code, a.name_bn, a.type, coalesce(sum(jl.debit),0) as debit, coalesce(sum(jl.credit),0) as credit, coalesce(sum(jl.debit - jl.credit),0) as balance
       from accounts a left join journal_lines jl on jl.account_id=a.id
            and ($1::smallint is null or jl.unit_id=$1) and ($2::smallint[] is null or jl.unit_id=any($2))
            and jl.entry_id in (select id from journal_entries where entry_date <= $3)
      group by a.id order by a.code`, [f.unitId ?? null, unitScope(actor), f.to || "2999-12-31"]);
}

export async function journal(db: Db, actor: Actor, f: { from?: string; to?: string; sourceType?: string; limit?: number } = {}) {
  requirePerm(actor, "ledger.view");
  const r = defRange(f);
  const entries = await q(db,
    `select je.*, u.full_name as created_by_name from journal_entries je left join users u on u.id=je.created_by
      where je.entry_date between $1 and $2 and ($3::text is null or je.source_type=$3)
        and exists (select 1 from journal_lines jl where jl.entry_id=je.id and ($4::smallint[] is null or jl.unit_id=any($4)))
      order by je.id desc limit $5`, [r.from, r.to, f.sourceType || null, unitScope(actor), f.limit ?? 200]);
  if (!entries.length) return [];
  const lines = await q(db,
    `select jl.*, a.code, a.name_bn, un.code as unit_code, c.name as customer_name, s.name as supplier_name from journal_lines jl join accounts a on a.id=jl.account_id join units un on un.id=jl.unit_id
       left join customers c on c.id=jl.customer_id left join suppliers s on s.id=jl.supplier_id where jl.entry_id = any($1) order by jl.id`, [entries.map((e) => e.id)]);
  return entries.map((e) => ({ ...e, lines: lines.filter((l) => l.entry_id === e.id) }));
}

/** Owner dashboard: figures per unit plus explicit data-quality warnings. */
export async function ownerDashboard(db: Db, actor: Actor) {
  requirePerm(actor, "report.view");
  const scope = unitScope(actor);
  const units = await q(db,
    `select u.id, u.code, u.name_bn,
       coalesce((select sum(subtotal) from invoices i where i.unit_id=u.id and i.invoice_date = current_date),0) as sales_today,
       coalesce((select sum(subtotal) from invoices i where i.unit_id=u.id and date_trunc('month', i.invoice_date) = date_trunc('month', current_date)),0) as sales_month,
       coalesce((select sum(jl.debit - jl.credit) from journal_lines jl join accounts a on a.id=jl.account_id where a.is_cash_like and jl.unit_id=u.id),0) as cash_bank,
       coalesce((select sum(jl.debit - jl.credit) from journal_lines jl join accounts a on a.id=jl.account_id where a.system_key='ar' and jl.unit_id=u.id),0) as receivable,
       coalesce((select sum(jl.credit - jl.debit) from journal_lines jl join accounts a on a.id=jl.account_id where a.system_key='customer_advance' and jl.unit_id=u.id),0) as customer_advance,
       coalesce((select sum(jl.credit - jl.debit) from journal_lines jl join accounts a on a.id=jl.account_id where a.system_key='ap' and jl.unit_id=u.id),0) as payable,
       coalesce((select sum(stock_value) from stock_balances b join warehouses w on w.id=b.warehouse_id where w.unit_id=u.id),0) as stock_value,
       (select count(*) from orders o where o.unit_id=u.id and o.status in ('request','quoted','accepted')) as open_requests,
       (select count(*) from orders o where o.unit_id=u.id and o.status='confirmed' and o.delivery_status <> 'delivered') as pending_delivery,
       (select count(*) from orders o where o.unit_id=u.id and o.next_followup_at <= now() and o.status not in ('completed','cancelled')) as followups_due
     from units u where ($1::smallint[] is null or u.id = any($1)) order by u.id`, [scope]);

  const warnings: { level: "warn" | "info" | "error"; text: string; link?: string }[] = [];
  const demo = await q(db, "select value from app_settings where key='demo_data'");
  if (demo[0]?.value === true) warnings.push({ level: "error", text: "সিস্টেমে নমুনা (demo) ডেটা আছে — এই সংখ্যাগুলো বাস্তব নয়।" });
  const opening = await one(db, "select count(*)::int n from journal_entries where source_type like 'opening_%'");
  if (opening.n === 0) warnings.push({ level: "warn", text: "প্রারম্ভিক স্টক/ব্যালান্স এখনো পোস্ট হয়নি — স্টক ও পাওনা-দেনা অসম্পূর্ণ।", link: "/erp/imports" });
  const pendingImports = await one(db, "select count(*)::int n from import_batches where status in ('validated','approved')");
  if (pendingImports.n) warnings.push({ level: "warn", text: `${toBnDigits(pendingImports.n)}টি import ব্যাচ অনুমোদন/পোস্টের অপেক্ষায় (অযাচাইকৃত ডেটা)।`, link: "/erp/imports" });
  const unassigned = await one(db, "select count(*)::int n from orders where unit_id is null and status='request'");
  if (unassigned.n) warnings.push({ level: "info", text: `${toBnDigits(unassigned.n)}টি ওয়েবসাইট অর্ডারে এখনো ইউনিট নির্ধারণ হয়নি।`, link: "/erp/orders?status=request" });
  const zeroCost = await one(db, "select count(*)::int n from stock_balances b join warehouses w on w.id=b.warehouse_id where b.on_hand > 0 and b.avg_cost = 0 and ($1::smallint[] is null or w.unit_id=any($1))", [scope]);
  if (zeroCost.n) warnings.push({ level: "warn", text: `${toBnDigits(zeroCost.n)}টি পণ্যের স্টক আছে কিন্তু cost শূন্য — gross margin ভুল দেখাবে।`, link: "/erp/reports/stock" });
  const uninvoiced = await one(db, "select count(distinct c.id)::int n from challans c join challan_lines cl on cl.challan_id=c.id where c.status='posted' and not cl.invoiced and ($1::smallint[] is null or c.unit_id=any($1))", [scope]);
  if (uninvoiced.n) warnings.push({ level: "warn", text: `${toBnDigits(uninvoiced.n)}টি পোস্ট করা চালানের ইনভয়েস হয়নি — বিক্রি ও পাওনা কম দেখাচ্ছে।` });
  const drafts = await one(db, "select count(*)::int n from challans where status='draft' and ($1::smallint[] is null or unit_id=any($1))", [scope]);
  if (drafts.n) warnings.push({ level: "info", text: `${toBnDigits(drafts.n)}টি খসড়া চালান পোস্ট হয়নি।` });
  const grni = await one(db, "select coalesce(sum(jl.credit - jl.debit),0) v from journal_lines jl join accounts a on a.id=jl.account_id where a.system_key='grni' and ($1::smallint[] is null or jl.unit_id=any($1))", [scope]);
  if (D(grni.v).gt(0)) warnings.push({ level: "info", text: `${fmtTk(grni.v)} মূল্যের গৃহীত মালের সরবরাহকারী বিল এখনো এন্ট্রি হয়নি (GRNI)।` });
  const git = await one(db, "select coalesce(sum(jl.debit - jl.credit),0) v from journal_lines jl join accounts a on a.id=jl.account_id where a.system_key='goods_in_transit' and ($1::smallint[] is null or jl.unit_id=any($1))", [scope]);
  if (D(git.v).gt(0)) warnings.push({ level: "info", text: `${fmtTk(git.v)} মূল্যের মাল ইউনিটের মধ্যে পথে আছে।`, link: "/erp/transfers" });
  // inventory GL vs stock sub-ledger
  for (const u of units) {
    const gl = await one(db, "select coalesce(sum(jl.debit - jl.credit),0) v from journal_lines jl join accounts a on a.id=jl.account_id where a.system_key='inventory' and jl.unit_id=$1", [u.id]);
    if (!D(gl.v).eq(u.stock_value)) warnings.push({ level: "error", text: `${u.code}: হিসাবের মজুদ (${fmtTk(gl.v)}) ও স্টক মূল্য (${fmtTk(u.stock_value)}) মিলছে না।` });
  }
  const provisional = await one(db, "select count(*)::int n from supplier_adjustments sa join posting_rules pr on pr.txn_type=sa.txn_type where pr.provisional");
  if (provisional.n) warnings.push({ level: "info", text: `${toBnDigits(provisional.n)}টি BSRM/আশা freight-কমিশন-রিবেট এন্ট্রি provisional posting rule-এ আছে — হিসাবনীতি নিশ্চিত করুন।` });

  const totals = units.reduce((acc, u) => {
    for (const k of ["sales_today", "sales_month", "cash_bank", "receivable", "customer_advance", "payable", "stock_value"]) acc[k] = D(acc[k] ?? 0).plus(u[k]).toFixed(2);
    return acc;
  }, {} as Record<string, string>);
  return { units, totals, warnings };
}
