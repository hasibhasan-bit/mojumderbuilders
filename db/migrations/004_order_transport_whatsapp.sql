-- Website order form: how the customer takes the goods, and their WhatsApp number.
-- transport_mode: 'own' = customer's own vehicle, 'company' = Mojumder Builders vehicle.
-- Both nullable so existing orders and staff-entered orders stay valid.
alter table orders
  add column transport_mode text check (transport_mode in ('own', 'company')),
  add column whatsapp_phone text check (whatsapp_phone ~ '^01[3-9][0-9]{8}$');
