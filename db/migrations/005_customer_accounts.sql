-- Website customer accounts (mobile number + name + password) and their own login sessions.
-- Kept apart from staff users/sessions so a customer login can never reach the ERP.
--
-- Visibility rule (enforced in src/services/customerAccounts.ts):
--   * an account always sees orders placed while logged in / at sign-up (orders.account_id);
--   * once staff verify the account (verified_at set, after talking to the customer by phone),
--     it also sees every order, delivery and invoice for its mobile number.
create table customer_accounts (
  id serial primary key,
  phone text not null unique check (phone ~ '^01[3-9][0-9]{8}$'),
  name text not null,
  password_hash text not null,
  verified_at timestamptz,
  verified_by int references users(id),
  created_at timestamptz not null default now(),
  last_login_at timestamptz
);

create table customer_sessions (
  id text primary key,              -- sha256(token)
  account_id int not null references customer_accounts(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  ip text,
  user_agent text
);
create index on customer_sessions(account_id);

alter table orders add column account_id int references customer_accounts(id);
create index on orders(account_id);
