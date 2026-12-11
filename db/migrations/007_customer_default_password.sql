-- Logins opened (or reset) by staff start with the customer's mobile number as the password.
-- This flag stays true until the customer picks their own password, so the panel can remind them.
alter table customer_accounts
  add column password_is_default boolean not null default false,
  add column password_changed_at timestamptz;
