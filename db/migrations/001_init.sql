-- Mojumder Builders ERP — initial schema
-- Money: numeric(16,2). Quantity (base unit): numeric(16,3). Cost: numeric(18,6).

-- ───────────── Organisation & security ─────────────
create table units (
  id smallint primary key,
  code text not null unique,
  name_bn text not null,
  name_en text not null,
  kind text not null check (kind in ('godown','manufacturing','shop')),
  production_enabled boolean not null default false,
  active boolean not null default true
);

create table warehouses (
  id serial primary key,
  unit_id smallint not null references units(id),
  code text not null unique,
  name text not null,
  active boolean not null default true
);

create type user_role as enum ('owner','unit_manager','accounts','sales','store','delivery');

create table users (
  id serial primary key,
  username text not null unique check (username = lower(username) and length(username) >= 3),
  full_name text not null,
  phone text,
  password_hash text not null,
  role user_role not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table user_units (
  user_id int not null references users(id) on delete cascade,
  unit_id smallint not null references units(id),
  primary key (user_id, unit_id)
);

create table sessions (
  id text primary key,              -- sha256(token)
  user_id int not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  ip text,
  user_agent text
);
create index on sessions(user_id);

create table audit_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  user_id int references users(id),
  action text not null,
  entity text not null,
  entity_id text,
  unit_id smallint,
  data jsonb,
  ip text
);
create index on audit_log(entity, entity_id);
create index on audit_log(at);

create table rate_limits (
  key text primary key,
  window_start timestamptz not null,
  count int not null
);

create table idempotency_keys (
  key text primary key,
  scope text not null,
  user_id int,
  result jsonb,
  created_at timestamptz not null default now()
);

create table doc_sequences (
  name text primary key,
  next_val bigint not null
);

create table app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

-- ───────────── Catalog ─────────────
create table uoms (
  code text primary key,
  name_bn text not null,
  name_en text not null,
  decimals smallint not null default 0 check (decimals between 0 and 3)
);

create table categories (
  id serial primary key,
  name_bn text not null unique,
  name_en text,
  sort int not null default 0
);

create table brands (
  id serial primary key,
  name text not null unique
);

create table products (
  id serial primary key,
  sku text not null unique,
  name_bn text not null,
  name_en text,
  category_id int not null references categories(id),
  brand_id int references brands(id),
  grade text,
  size text,
  base_uom text not null references uoms(code),
  description text,
  image_url text,
  is_public boolean not null default true,
  show_price boolean not null default false,
  public_price numeric(16,2) check (public_price is null or public_price >= 0),
  public_price_uom text references uoms(code),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  check (not show_price or (public_price is not null and public_price_uom is not null))
);

create table product_uoms (
  product_id int not null references products(id) on delete cascade,
  uom text not null references uoms(code),
  factor numeric(18,6) not null check (factor > 0),     -- 1 uom = factor × base_uom
  allow_sale boolean not null default true,
  allow_purchase boolean not null default true,
  primary key (product_id, uom)
);

create table unit_products (
  unit_id smallint not null references units(id),
  product_id int not null references products(id),
  sale_rate numeric(16,4) check (sale_rate >= 0),
  sale_uom text references uoms(code),
  active boolean not null default true,
  primary key (unit_id, product_id)
);

-- ───────────── Parties ─────────────
create table customers (
  id serial primary key,
  code text not null unique,
  name text not null,
  phone text not null check (phone ~ '^01[3-9][0-9]{8}$'),
  alt_phone text check (alt_phone is null or alt_phone ~ '^01[3-9][0-9]{8}$'),
  address text,
  area text,
  credit_limit numeric(16,2) not null default 0 check (credit_limit >= 0),
  home_unit_id smallint references units(id),
  notes text,
  created_by int references users(id),
  created_at timestamptz not null default now()
);
create index on customers(phone);

create table suppliers (
  id serial primary key,
  code text not null unique,
  name text not null,
  phone text check (phone is null or phone ~ '^01[3-9][0-9]{8}$'),
  address text,
  notes text,
  created_at timestamptz not null default now()
);

create table supplier_rates (
  id serial primary key,
  supplier_id int not null references suppliers(id),
  product_id int not null references products(id),
  uom text not null references uoms(code),
  rate numeric(16,4) not null check (rate >= 0),
  effective_date date not null default current_date,
  source text not null default 'quotation' check (source in ('quotation','purchase_order','bill','manual')),
  notes text,
  created_by int references users(id),
  created_at timestamptz not null default now()
);
create index on supplier_rates(product_id, effective_date desc);

-- ───────────── Accounting ─────────────
create type account_type as enum ('asset','liability','equity','income','expense');

create table accounts (
  id serial primary key,
  code text not null unique,
  name_bn text not null,
  name_en text not null,
  type account_type not null,
  system_key text unique,
  is_cash_like boolean not null default false,  -- appears in cash/bank book & as payment account
  active boolean not null default true
);

create table journal_entries (
  id bigserial primary key,
  entry_no text not null unique,
  entry_date date not null,
  source_type text not null,
  source_id bigint not null,
  memo text,
  reversal_of bigint unique references journal_entries(id),
  created_by int references users(id),
  created_at timestamptz not null default now()
);
-- one original posting per document
create unique index journal_one_post_per_doc on journal_entries(source_type, source_id) where reversal_of is null;

create table journal_lines (
  id bigserial primary key,
  entry_id bigint not null references journal_entries(id),
  account_id int not null references accounts(id),
  unit_id smallint not null references units(id),
  debit numeric(16,2) not null default 0 check (debit >= 0),
  credit numeric(16,2) not null default 0 check (credit >= 0),
  customer_id int references customers(id),
  supplier_id int references suppliers(id),
  trip_id int,
  memo text,
  check ((debit = 0) <> (credit = 0))
);
create index on journal_lines(entry_id);
create index on journal_lines(account_id, unit_id);
create index on journal_lines(customer_id) where customer_id is not null;
create index on journal_lines(supplier_id) where supplier_id is not null;

create function check_journal_balanced() returns trigger language plpgsql as $$
declare d numeric; c numeric; n int;
begin
  select coalesce(sum(debit),0), coalesce(sum(credit),0), count(*) into d, c, n
    from journal_lines where entry_id = new.entry_id;
  if n < 2 or d <> c then
    raise exception 'journal entry % is not balanced (debit %, credit %, lines %)', new.entry_id, d, c, n;
  end if;
  return null;
end $$;

create constraint trigger journal_balanced
  after insert on journal_lines deferrable initially deferred
  for each row execute function check_journal_balanced();

create function forbid_change() returns trigger language plpgsql as $$
begin
  raise exception '% rows are immutable; post a reversal instead', tg_table_name;
end $$;

create trigger journal_lines_immutable before update or delete on journal_lines
  for each row execute function forbid_change();
create trigger journal_entries_immutable before update or delete on journal_entries
  for each row execute function forbid_change();

create table posting_rules (
  txn_type text primary key,
  description text not null,
  debit_key text not null references accounts(system_key),
  credit_key text not null references accounts(system_key),
  provisional boolean not null default true
);

-- ───────────── Inventory ─────────────
create table stock_balances (
  warehouse_id int not null references warehouses(id),
  product_id int not null references products(id),
  on_hand numeric(16,3) not null default 0,
  allocated numeric(16,3) not null default 0,
  avg_cost numeric(18,6) not null default 0,
  stock_value numeric(18,2) not null default 0,
  primary key (warehouse_id, product_id),
  check (on_hand >= 0),
  check (allocated >= 0),
  check (allocated <= on_hand)
);

create type movement_type as enum (
  'opening','purchase_receipt','purchase_return','sales_dispatch','sales_return',
  'transfer_out','transfer_in','damage','adjustment'
);

create table stock_movements (
  id bigserial primary key,
  at timestamptz not null default now(),
  move_date date not null default current_date,
  warehouse_id int not null references warehouses(id),
  product_id int not null references products(id),
  movement_type movement_type not null,
  qty_base numeric(16,3) not null check (qty_base <> 0),
  unit_cost numeric(18,6) not null,
  value numeric(18,2) not null,
  balance_after numeric(16,3) not null,
  doc_type text not null,
  doc_id int not null,
  doc_line_id int not null,
  created_by int references users(id),
  unique (doc_type, doc_line_id, movement_type)
);
create index on stock_movements(warehouse_id, product_id, at);
create index on stock_movements(doc_type, doc_id);

create function forbid_movement_change() returns trigger language plpgsql as $$
begin raise exception 'stock movements are immutable'; end $$;
create trigger stock_movements_immutable before update or delete on stock_movements
  for each row execute function forbid_movement_change();

-- ───────────── Orders ─────────────
create type order_source as enum ('website','phone','counter','whatsapp');
create type order_status as enum ('request','quoted','accepted','confirmed','completed','cancelled');
create type delivery_status as enum ('not_started','partial','delivered');

create table orders (
  id serial primary key,
  order_no text not null unique,
  public_ref text not null unique,
  source order_source not null,
  status order_status not null default 'request',
  delivery_status delivery_status not null default 'not_started',
  unit_id smallint references units(id),
  customer_id int references customers(id),
  contact_name text not null,
  contact_phone text not null check (contact_phone ~ '^01[3-9][0-9]{8}$'),
  delivery_address text,
  preferred_date date,
  customer_note text,
  internal_note text,
  assigned_to int references users(id),
  last_contact_at timestamptz,
  next_followup_at timestamptz,
  accepted_quotation_id int,
  confirmed_at timestamptz,
  confirmed_by int references users(id),
  cancelled_at timestamptz,
  cancel_reason text,
  created_by int references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status in ('request','cancelled') or unit_id is not null),
  check (status not in ('confirmed','completed') or customer_id is not null)
);
create index on orders(unit_id, status);
create index on orders(next_followup_at) where status not in ('completed','cancelled');
create index on orders(contact_phone);

create table order_lines (
  id serial primary key,
  order_id int not null references orders(id) on delete cascade,
  line_no smallint not null,
  product_id int not null references products(id),
  uom text not null references uoms(code),
  qty numeric(16,3) not null check (qty > 0),
  factor numeric(18,6) not null check (factor > 0),
  qty_base numeric(16,3) not null check (qty_base > 0),
  rate numeric(16,4) check (rate >= 0),
  amount numeric(16,2) check (amount >= 0),
  warehouse_id int references warehouses(id),
  allocated_base numeric(16,3) not null default 0 check (allocated_base >= 0),
  delivered_base numeric(16,3) not null default 0 check (delivered_base >= 0),
  returned_base numeric(16,3) not null default 0 check (returned_base >= 0),
  invoiced_base numeric(16,3) not null default 0 check (invoiced_base >= 0),
  check (delivered_base <= qty_base),
  check (allocated_base + delivered_base <= qty_base),
  check (returned_base <= delivered_base),
  unique (order_id, line_no)
);

create table order_events (
  id bigserial primary key,
  order_id int not null references orders(id) on delete cascade,
  at timestamptz not null default now(),
  user_id int references users(id),
  kind text not null,
  message text not null,
  data jsonb
);
create index on order_events(order_id, at);

create table quotations (
  id serial primary key,
  quote_no text not null unique,
  order_id int not null references orders(id),
  version int not null,
  status text not null default 'sent' check (status in ('draft','sent','accepted','rejected','superseded')),
  valid_until date,
  transport_charge numeric(16,2) not null default 0 check (transport_charge >= 0),
  discount numeric(16,2) not null default 0 check (discount >= 0),
  subtotal numeric(16,2) not null,
  total numeric(16,2) not null,
  delivery_estimate text,
  notes text,
  accepted_at timestamptz,
  accepted_via text,
  accepted_recorded_by int references users(id),
  created_by int references users(id),
  created_at timestamptz not null default now(),
  unique (order_id, version),
  check (total = subtotal + transport_charge - discount)
);

create table quotation_lines (
  id serial primary key,
  quotation_id int not null references quotations(id) on delete cascade,
  order_line_id int not null references order_lines(id),
  product_id int not null references products(id),
  uom text not null references uoms(code),
  qty numeric(16,3) not null check (qty > 0),
  factor numeric(18,6) not null,
  qty_base numeric(16,3) not null,
  rate numeric(16,4) not null check (rate >= 0),
  amount numeric(16,2) not null
);

alter table orders add constraint orders_accepted_quote_fk foreign key (accepted_quotation_id) references quotations(id);

-- ───────────── Fleet & delivery ─────────────
create table vehicles (
  id serial primary key,
  reg_no text not null unique,
  name text not null,
  kind text,
  unit_id smallint references units(id),
  active boolean not null default true
);

create table drivers (
  id serial primary key,
  name text not null,
  phone text,
  active boolean not null default true
);

create table trips (
  id serial primary key,
  trip_no text not null unique,
  trip_date date not null default current_date,
  vehicle_id int not null references vehicles(id),
  driver_id int references drivers(id),
  unit_id smallint not null references units(id),
  status text not null default 'open' check (status in ('open','closed')),
  notes text,
  created_by int references users(id),
  created_at timestamptz not null default now()
);
alter table journal_lines add constraint journal_lines_trip_fk foreign key (trip_id) references trips(id);

create table trip_expenses (
  id serial primary key,
  trip_id int not null references trips(id),
  expense_type text not null check (expense_type in ('fuel','labor','toll','maintenance','other')),
  amount numeric(16,2) not null check (amount > 0),
  paid_account_id int not null references accounts(id),
  expense_date date not null default current_date,
  note text,
  created_by int references users(id),
  created_at timestamptz not null default now()
);

create table challans (
  id serial primary key,
  challan_no text not null unique,
  order_id int not null references orders(id),
  unit_id smallint not null references units(id),
  warehouse_id int not null references warehouses(id),
  trip_id int references trips(id),
  vehicle_id int references vehicles(id),
  driver_id int references drivers(id),
  challan_date date not null default current_date,
  delivery_address text,
  freight_charge numeric(16,2) not null default 0 check (freight_charge >= 0),
  status text not null default 'draft' check (status in ('draft','posted','cancelled')),
  notes text,
  posted_at timestamptz,
  posted_by int references users(id),
  created_by int references users(id),
  created_at timestamptz not null default now()
);
create index on challans(order_id);

create table challan_lines (
  id serial primary key,
  challan_id int not null references challans(id) on delete cascade,
  order_line_id int not null references order_lines(id),
  product_id int not null references products(id),
  uom text not null references uoms(code),
  qty numeric(16,3) not null check (qty > 0),
  qty_base numeric(16,3) not null check (qty_base > 0),
  unit_cost numeric(18,6),
  invoiced boolean not null default false
);

-- ───────────── Billing ─────────────
create table invoices (
  id serial primary key,
  invoice_no text not null unique,
  order_id int references orders(id),
  customer_id int not null references customers(id),
  unit_id smallint not null references units(id),
  invoice_date date not null default current_date,
  due_date date,
  subtotal numeric(16,2) not null check (subtotal >= 0),
  freight numeric(16,2) not null default 0 check (freight >= 0),
  discount numeric(16,2) not null default 0 check (discount >= 0),
  total numeric(16,2) not null check (total >= 0),
  settled numeric(16,2) not null default 0 check (settled >= 0),
  status text not null default 'posted' check (status in ('draft','posted','cancelled')),
  notes text,
  posted_at timestamptz,
  created_by int references users(id),
  created_at timestamptz not null default now(),
  check (total = subtotal + freight - discount),
  check (settled <= total)
);
create index on invoices(customer_id);

create table invoice_lines (
  id serial primary key,
  invoice_id int not null references invoices(id) on delete cascade,
  challan_line_id int unique references challan_lines(id),
  order_line_id int references order_lines(id),
  product_id int not null references products(id),
  description text,
  uom text not null references uoms(code),
  qty numeric(16,3) not null check (qty > 0),
  qty_base numeric(16,3) not null,
  rate numeric(16,4) not null check (rate >= 0),
  amount numeric(16,2) not null
);

create table invoice_challans (
  invoice_id int not null references invoices(id) on delete cascade,
  challan_id int not null references challans(id),
  primary key (invoice_id, challan_id)
);

create table customer_receipts (
  id serial primary key,
  receipt_no text not null unique,
  customer_id int not null references customers(id),
  unit_id smallint not null references units(id),
  receipt_date date not null default current_date,
  amount numeric(16,2) not null check (amount > 0),
  account_id int not null references accounts(id),
  method text not null default 'cash' check (method in ('cash','bank','mobile','cheque')),
  reference text,
  note text,
  applied numeric(16,2) not null default 0 check (applied >= 0),
  idempotency_key text unique,
  created_by int references users(id),
  created_at timestamptz not null default now(),
  check (applied <= amount)
);

create table sales_returns (
  id serial primary key,
  return_no text not null unique,
  order_id int not null references orders(id),
  customer_id int not null references customers(id),
  unit_id smallint not null references units(id),
  warehouse_id int not null references warehouses(id),
  return_date date not null default current_date,
  credit_amount numeric(16,2) not null default 0 check (credit_amount >= 0),
  applied numeric(16,2) not null default 0 check (applied >= 0),
  reason text,
  status text not null default 'draft' check (status in ('draft','posted','cancelled')),
  posted_at timestamptz,
  created_by int references users(id),
  created_at timestamptz not null default now(),
  check (applied <= credit_amount)
);

create table sales_return_lines (
  id serial primary key,
  return_id int not null references sales_returns(id) on delete cascade,
  order_line_id int not null references order_lines(id),
  product_id int not null references products(id),
  qty_base numeric(16,3) not null check (qty_base > 0),
  rate numeric(16,4) not null default 0,
  amount numeric(16,2) not null default 0
);

create table customer_allocations (
  id serial primary key,
  source_type text not null check (source_type in ('receipt','credit_note','opening_advance')),
  source_id int not null,
  invoice_id int not null references invoices(id),
  customer_id int not null references customers(id),
  amount numeric(16,2) not null check (amount > 0),
  alloc_date date not null default current_date,
  created_by int references users(id),
  created_at timestamptz not null default now()
);
create index on customer_allocations(invoice_id);
create index on customer_allocations(source_type, source_id);

-- ───────────── Purchasing ─────────────
create table purchase_orders (
  id serial primary key,
  po_no text not null unique,
  supplier_id int not null references suppliers(id),
  unit_id smallint not null references units(id),
  warehouse_id int not null references warehouses(id),
  po_date date not null default current_date,
  expected_date date,
  status text not null default 'open' check (status in ('open','partially_received','received','closed','cancelled')),
  notes text,
  created_by int references users(id),
  created_at timestamptz not null default now()
);

create table purchase_order_lines (
  id serial primary key,
  po_id int not null references purchase_orders(id) on delete cascade,
  product_id int not null references products(id),
  uom text not null references uoms(code),
  qty numeric(16,3) not null check (qty > 0),
  factor numeric(18,6) not null,
  qty_base numeric(16,3) not null check (qty_base > 0),
  rate numeric(16,4) not null check (rate >= 0),
  amount numeric(16,2) not null,
  received_base numeric(16,3) not null default 0 check (received_base >= 0),
  check (received_base <= qty_base)
);

create table goods_receipts (
  id serial primary key,
  grn_no text not null unique,
  po_id int references purchase_orders(id),
  supplier_id int not null references suppliers(id),
  unit_id smallint not null references units(id),
  warehouse_id int not null references warehouses(id),
  receipt_date date not null default current_date,
  vehicle_note text,
  status text not null default 'posted' check (status in ('posted','cancelled')),
  created_by int references users(id),
  created_at timestamptz not null default now()
);

create table goods_receipt_lines (
  id serial primary key,
  grn_id int not null references goods_receipts(id) on delete cascade,
  po_line_id int references purchase_order_lines(id),
  product_id int not null references products(id),
  qty_base numeric(16,3) not null check (qty_base > 0),
  unit_cost numeric(18,6) not null check (unit_cost >= 0),
  value numeric(16,2) not null,
  billed_base numeric(16,3) not null default 0,
  returned_base numeric(16,3) not null default 0,
  check (billed_base <= qty_base),
  check (returned_base <= qty_base)
);

create table supplier_bills (
  id serial primary key,
  bill_no text not null unique,
  supplier_ref text,
  supplier_id int not null references suppliers(id),
  unit_id smallint not null references units(id),
  bill_date date not null default current_date,
  due_date date,
  total numeric(16,2) not null check (total >= 0),
  settled numeric(16,2) not null default 0,
  status text not null default 'posted' check (status in ('posted','cancelled')),
  created_by int references users(id),
  created_at timestamptz not null default now(),
  check (settled <= total)
);

create table supplier_bill_lines (
  id serial primary key,
  bill_id int not null references supplier_bills(id) on delete cascade,
  grn_line_id int references goods_receipt_lines(id),
  product_id int references products(id),
  description text,
  qty_base numeric(16,3),
  rate numeric(16,4),
  amount numeric(16,2) not null check (amount >= 0),
  grni_value numeric(16,2) not null default 0
);

create table supplier_payments (
  id serial primary key,
  payment_no text not null unique,
  supplier_id int not null references suppliers(id),
  unit_id smallint not null references units(id),
  payment_date date not null default current_date,
  amount numeric(16,2) not null check (amount > 0),
  account_id int not null references accounts(id),
  method text not null default 'cash',
  reference text,
  applied numeric(16,2) not null default 0,
  idempotency_key text unique,
  created_by int references users(id),
  created_at timestamptz not null default now(),
  check (applied <= amount)
);

create table purchase_returns (
  id serial primary key,
  return_no text not null unique,
  supplier_id int not null references suppliers(id),
  unit_id smallint not null references units(id),
  warehouse_id int not null references warehouses(id),
  grn_id int references goods_receipts(id),
  return_date date not null default current_date,
  total numeric(16,2) not null default 0,
  applied numeric(16,2) not null default 0,
  reason text,
  created_by int references users(id),
  created_at timestamptz not null default now(),
  check (applied <= total)
);

create table purchase_return_lines (
  id serial primary key,
  return_id int not null references purchase_returns(id) on delete cascade,
  grn_line_id int references goods_receipt_lines(id),
  product_id int not null references products(id),
  qty_base numeric(16,3) not null check (qty_base > 0),
  rate numeric(16,4) not null,
  amount numeric(16,2) not null
);

create table supplier_allocations (
  id serial primary key,
  source_type text not null check (source_type in ('payment','debit_note','opening_advance')),
  source_id int not null,
  bill_id int not null references supplier_bills(id),
  supplier_id int not null references suppliers(id),
  amount numeric(16,2) not null check (amount > 0),
  alloc_date date not null default current_date,
  created_by int references users(id),
  created_at timestamptz not null default now()
);

create table supplier_adjustments (
  id serial primary key,
  adj_no text not null unique,
  supplier_id int not null references suppliers(id),
  unit_id smallint not null references units(id),
  txn_type text not null references posting_rules(txn_type),
  adj_date date not null default current_date,
  amount numeric(16,2) not null check (amount > 0),
  description text,
  reference_doc text,
  created_by int references users(id),
  created_at timestamptz not null default now()
);

-- ───────────── Transfers & adjustments ─────────────
create table stock_transfers (
  id serial primary key,
  transfer_no text not null unique,
  from_warehouse_id int not null references warehouses(id),
  to_warehouse_id int not null references warehouses(id),
  from_unit_id smallint not null references units(id),
  to_unit_id smallint not null references units(id),
  status text not null default 'draft' check (status in ('draft','in_transit','partially_received','received','cancelled')),
  trip_id int references trips(id),
  notes text,
  dispatched_at timestamptz,
  dispatched_by int references users(id),
  created_by int references users(id),
  created_at timestamptz not null default now(),
  check (from_warehouse_id <> to_warehouse_id)
);

create table stock_transfer_lines (
  id serial primary key,
  transfer_id int not null references stock_transfers(id) on delete cascade,
  product_id int not null references products(id),
  qty_base numeric(16,3) not null check (qty_base > 0),
  sent_base numeric(16,3) not null default 0,
  received_base numeric(16,3) not null default 0,
  unit_cost numeric(18,6),
  check (sent_base <= qty_base),
  check (received_base <= sent_base)
);

create table stock_transfer_receipts (
  id serial primary key,
  transfer_id int not null references stock_transfers(id),
  received_at timestamptz not null default now(),
  received_by int references users(id),
  idempotency_key text unique
);

create table stock_transfer_receipt_lines (
  id serial primary key,
  receipt_id int not null references stock_transfer_receipts(id) on delete cascade,
  transfer_line_id int not null references stock_transfer_lines(id),
  qty_base numeric(16,3) not null check (qty_base > 0)
);

create table stock_adjustments (
  id serial primary key,
  adj_no text not null unique,
  warehouse_id int not null references warehouses(id),
  unit_id smallint not null references units(id),
  kind text not null check (kind in ('damage','count')),
  adj_date date not null default current_date,
  reason text not null,
  status text not null default 'draft' check (status in ('draft','posted','cancelled')),
  created_by int references users(id),
  approved_by int references users(id),
  posted_at timestamptz,
  created_at timestamptz not null default now()
);

create table stock_adjustment_lines (
  id serial primary key,
  adjustment_id int not null references stock_adjustments(id) on delete cascade,
  product_id int not null references products(id),
  counted_base numeric(16,3),
  qty_delta_base numeric(16,3) not null default 0
);

-- ───────────── Imports ─────────────
create table import_batches (
  id serial primary key,
  kind text not null check (kind in ('products','customers','suppliers','opening_stock','opening_customer_balances','opening_supplier_balances','opening_cash')),
  file_name text not null,
  mapping jsonb not null default '{}',
  status text not null default 'validated' check (status in ('validated','approved','posted','rejected')),
  row_count int not null default 0,
  error_count int not null default 0,
  duplicate_count int not null default 0,
  summary jsonb,
  created_by int references users(id),
  created_at timestamptz not null default now(),
  approved_by int references users(id),
  approved_at timestamptz,
  posted_at timestamptz
);

create table import_rows (
  id serial primary key,
  batch_id int not null references import_batches(id) on delete cascade,
  row_no int not null,
  raw jsonb not null,
  data jsonb,
  errors jsonb not null default '[]',
  duplicate_of text,
  action text not null default 'create' check (action in ('create','skip'))
);
create index on import_rows(batch_id);
