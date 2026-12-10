-- Reference data required in every environment (not demo data).

insert into units (id, code, name_bn, name_en, kind, production_enabled) values
  (1, 'MBM1', 'এমবিএম ১ — পাথর ও বালু গোডাউন', 'MBM 1 — Stone & Sand Godown', 'godown', false),
  (2, 'MBM2', 'এমবিএম ২ — ইট উৎপাদন ইউনিট', 'MBM 2 — Brick Manufacturing Unit', 'manufacturing', false),
  (3, 'MBM3', 'এমবিএম ৩ — দোকান ১', 'MBM 3 — Shop 1', 'shop', false),
  (4, 'MBM4', 'এমবিএম ৪ — দোকান ২', 'MBM 4 — Shop 2', 'shop', false);

insert into warehouses (unit_id, code, name) values
  (1, 'MBM1-G', 'এমবিএম ১ গোডাউন'),
  (2, 'MBM2-Y', 'এমবিএম ২ ইট ইয়ার্ড'),
  (3, 'MBM3-S', 'এমবিএম ৩ দোকান'),
  (4, 'MBM4-S', 'এমবিএম ৪ দোকান');

insert into uoms (code, name_bn, name_en, decimals) values
  ('pcs', 'পিস', 'Piece', 0),
  ('bag', 'ব্যাগ', 'Bag', 0),
  ('kg', 'কেজি', 'Kg', 3),
  ('ton', 'টন', 'Ton', 3),
  ('cft', 'সিএফটি', 'CFT', 2);

insert into accounts (code, name_bn, name_en, type, system_key, is_cash_like) values
  ('1010', 'নগদ তহবিল', 'Cash in hand', 'asset', 'cash', true),
  ('1020', 'ব্যাংক হিসাব', 'Bank account', 'asset', 'bank', true),
  ('1030', 'মোবাইল ব্যাংকিং', 'Mobile banking', 'asset', 'mobile_bank', true),
  ('1100', 'গ্রাহক পাওনা', 'Accounts receivable', 'asset', 'ar', false),
  ('1150', 'সরবরাহকারীকে অগ্রিম', 'Supplier advances & debit notes', 'asset', 'supplier_advance', false),
  ('1200', 'মজুদ পণ্য', 'Inventory', 'asset', 'inventory', false),
  ('1210', 'পথে থাকা মাল', 'Goods in transit', 'asset', 'goods_in_transit', false),
  ('1300', 'আন্তঃইউনিট চলতি হিসাব', 'Inter-unit current account', 'asset', 'inter_unit', false),
  ('2010', 'সরবরাহকারী দেনা', 'Accounts payable', 'liability', 'ap', false),
  ('2020', 'গৃহীত মাল, বিল বাকি', 'Goods received not invoiced', 'liability', 'grni', false),
  ('2100', 'গ্রাহকের অগ্রিম ও জমা', 'Customer advances & credits', 'liability', 'customer_advance', false),
  ('3010', 'মালিকের মূলধন', 'Owner capital', 'equity', 'capital', false),
  ('3900', 'প্রারম্ভিক ব্যালান্স ইকুইটি', 'Opening balance equity', 'equity', 'opening_equity', false),
  ('4010', 'পণ্য বিক্রয়', 'Sales', 'income', 'sales', false),
  ('4020', 'পরিবহন ভাড়া আয়', 'Freight income', 'income', 'freight_income', false),
  ('4050', 'বিক্রয় ফেরত', 'Sales returns', 'income', 'sales_returns', false),
  ('4100', 'ডিলার কমিশন ও রিবেট আয়', 'Supplier commission & rebate', 'income', 'supplier_commission', false),
  ('4900', 'মজুদ উদ্বৃত্ত', 'Inventory gain', 'income', 'inventory_gain', false),
  ('5010', 'বিক্রীত পণ্যের ব্যয়', 'Cost of goods sold', 'expense', 'cogs', false),
  ('5020', 'ক্রয়মূল্য পার্থক্য', 'Purchase price variance', 'expense', 'purchase_variance', false),
  ('5030', 'ক্রয় পরিবহন খরচ', 'Inward freight', 'expense', 'inward_freight', false),
  ('5100', 'গাড়ি: জ্বালানি', 'Fleet fuel', 'expense', 'fleet_fuel', false),
  ('5110', 'গাড়ি: শ্রমিক', 'Fleet labor', 'expense', 'fleet_labor', false),
  ('5120', 'গাড়ি: টোল', 'Fleet toll', 'expense', 'fleet_toll', false),
  ('5130', 'গাড়ি: মেরামত', 'Fleet maintenance', 'expense', 'fleet_maintenance', false),
  ('5140', 'গাড়ি: অন্যান্য', 'Fleet other', 'expense', 'fleet_other', false),
  ('5200', 'মজুদ ক্ষতি ও নষ্ট', 'Inventory loss & damage', 'expense', 'inventory_loss', false),
  ('5300', 'বিক্রয় ছাড়', 'Sales discount', 'expense', 'sales_discount', false),
  ('5900', 'সাধারণ খরচ', 'General expense', 'expense', 'general_expense', false);

insert into posting_rules (txn_type, description, debit_key, credit_key, provisional) values
  ('supplier_freight', 'সরবরাহকারীর বিলে পরিবহন খরচ (BSRM/আশা)', 'inward_freight', 'ap', true),
  ('dealer_commission', 'ডিলার কমিশন (দেনা কমে)', 'ap', 'supplier_commission', true),
  ('rebate', 'রিবেট / ইনসেনটিভ (দেনা কমে)', 'ap', 'supplier_commission', true),
  ('supplier_other_charge', 'সরবরাহকারীর অন্যান্য চার্জ', 'general_expense', 'ap', true);

insert into app_settings (key, value) values
  ('allow_overallocation', 'false'),
  ('public_contact_phones', '["01720443328","01851950095"]'),
  ('order_quote_validity_days', '3');
