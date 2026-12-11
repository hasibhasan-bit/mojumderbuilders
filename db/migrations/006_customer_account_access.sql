-- Staff can switch a customer's website login off and on from the ERP.
-- A disabled account cannot log in and its open sessions are ended.
alter table customer_accounts
  add column disabled_at timestamptz,
  add column disabled_by int references users(id),
  add column created_by int references users(id);  -- set when staff opened the account for the customer
