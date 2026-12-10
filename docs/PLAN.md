# Implementation plan ও data model

এই ডকুমেন্ট প্রথম সংস্করণের কাঠামো ব্যাখ্যা করে। Posting rules আলাদা ফাইলে: [POSTING_RULES.md](POSTING_RULES.md)।

## ১. স্থাপত্য (Architecture)

| স্তর | সিদ্ধান্ত | কারণ |
|---|---|---|
| Web | Next.js (App Router), TypeScript, server components + server actions | একটি codebase-এ public site ও ERP; JavaScript ছাড়াও form কাজ করে |
| Database | PostgreSQL 16, হাতে লেখা SQL migrations (`db/migrations/*.sql`) | constraints, triggers, row locks সরাসরি নিয়ন্ত্রণ |
| DB access | `pg` + parameterized SQL, service layer (`src/services`) | ORM ছাড়া accounting logic স্পষ্ট ও যাচাইযোগ্য |
| সংখ্যা | PostgreSQL `numeric` (টাকা 2 দশমিক, পরিমাণ 3 দশমিক, cost 6 দশমিক), JS-এ `decimal.js` | floating point ভুল এড়ানো |
| Auth | username + password (scrypt hash), DB session, httpOnly cookie | বাইরের সেবা ছাড়াই চলে; পরে SSO/OTP যোগ করা যায় |
| Permission | role → permission matrix + user ↔ unit scope, প্রতিটি service function-এ backend-এ যাচাই | UI লুকানো যথেষ্ট নয় |
| সময় | DB session timezone `Asia/Dhaka`; UI-তে বাংলা অঙ্ক ও ৳ | |

সব ব্যবসায়িক নিয়ম `src/services/*`-এ। UI (pages/actions) শুধু service ডাকে, তাই একই নিয়ম test, import ও UI-তে প্রযোজ্য।

## ২. Data model (মূল টেবিল)

**সংগঠন ও নিরাপত্তা**
- `units` (MBM1–MBM4, `production_enabled` সেটিং), `warehouses` (প্রতি ইউনিটে এক বা একাধিক গুদাম)
- `users` (role), `user_units` (কোন ইউনিটে প্রবেশাধিকার), `sessions`, `audit_log`, `rate_limits`, `idempotency_keys`, `doc_sequences`

**ক্যাটালগ**
- `uoms` (pcs, bag, kg, ton, cft), `categories`, `brands`
- `products` (grade, size, base_uom, ছবি, `is_public`, `show_price`, `public_price`)
- `product_uoms` — পণ্যভেদে অনুমোদিত একক ও base-এ রূপান্তর factor। তালিকায় না থাকলে রূপান্তর নিষিদ্ধ।
- `unit_products` — ইউনিটভিত্তিক বিক্রয়দর

**পক্ষ (Parties)**
- `customers` (মোবাইল normalized, ক্রেডিট সীমা), `suppliers`, `supplier_rates` (দরের ইতিহাস)

**অর্ডার ও ডেলিভারি**
- `orders` — উৎস, অবস্থা (`request → quoted → accepted → confirmed → completed`, বা `cancelled`), আলাদা `delivery_status`, দায়িত্বপ্রাপ্ত কর্মী, শেষ যোগাযোগ, পরবর্তী ফলোআপ, `public_ref` (অনুমান-কঠিন রেফারেন্স)
- `order_lines` — ordered / allocated / delivered / returned / invoiced (সব base এককে)
- `order_events` — পরিবর্তনের ইতিহাস ও যোগাযোগের নোট
- `quotations`, `quotation_lines` — সংস্করণসহ; সম্মতি রেকর্ড হলে অর্ডার লাইনে দর বসে
- `challans`, `challan_lines` — একটি অর্ডার থেকে একাধিক চালান; গাড়ি, ড্রাইভার, ট্রিপ, ভাড়া
- `vehicles`, `drivers`, `trips`, `trip_expenses`

**বিলিং**
- `invoices`, `invoice_lines` (প্রতিটি লাইন একটি posted challan line থেকে; একবারই invoice হয়)
- `customer_receipts` (টাকা গ্রহণ; প্রথমে অগ্রিম/জমা হিসেবে), `customer_allocations` (কোন জমা কোন ইনভয়েসে কত সমন্বয়)
- `sales_returns`, `sales_return_lines` (ক্রেডিট নোট)

**ইনভেন্টরি**
- `stock_balances` (warehouse × product: on_hand, allocated, avg_cost, stock_value; DB constraint `0 ≤ allocated ≤ on_hand`)
- `stock_movements` (প্রতিটি পরিবর্তন; `doc_type/doc_id/doc_line_id` দিয়ে মূল ডকুমেন্টে লিংক; unique key দ্বিতীয়বার পোস্ট আটকায়)
- `stock_transfers`, `stock_transfer_lines` (sent / received আলাদা; পার্থক্য = in transit)
- `stock_adjustments`, `stock_adjustment_lines` (damage, physical count)

**ক্রয়**
- `purchase_orders`, `purchase_order_lines`, `goods_receipts`, `goods_receipt_lines` (আংশিক গ্রহণ)
- `supplier_bills`, `supplier_bill_lines`, `supplier_payments`, `supplier_allocations`, `purchase_returns`
- `supplier_adjustments` — freight, dealer commission, rebate (BSRM / আশা সিমেন্ট), `posting_rules` টেবিল থেকে account নির্ধারণ

**হিসাব**
- `accounts` (chart of accounts, `system_key` দিয়ে কোডে রেফারেন্স), `journal_entries`, `journal_lines` (unit, customer, supplier, trip dimension)
- DB trigger: প্রতি entry-তে ডেবিট = ক্রেডিট; posted লাইন UPDATE/DELETE নিষিদ্ধ; `(source_type, source_id)` unique, তাই একটি ডকুমেন্ট একবারই পোস্ট হয়

**Import**
- `import_batches`, `import_rows` — upload → validate (preview, duplicate, error) → approve → post

## ৩. স্টক বরাদ্দ ও concurrency

- অর্ডার নিশ্চিত করা: অর্ডার row `FOR UPDATE` lock, তারপর প্রতি লাইনে
  `UPDATE stock_balances SET allocated = allocated + q WHERE ... AND on_hand - allocated >= q`।
  Postgres row lock ও WHERE পুনর্মূল্যায়নের কারণে দুই কর্মী একসঙ্গে নিশ্চিত করলেও একই স্টক দুইবার বরাদ্দ হয় না। কোনো লাইনে ঘাটতি হলে পুরো transaction বাতিল।
- চালান পোস্ট: চালান row lock → status `draft` না হলে কিছুই বদলায় না (idempotent) → on_hand ও allocated কমে → movement + COGS journal।
- অর্ডার বাতিল: অব্যবহৃত allocation ছাড়ে।

## ৪. নির্মাণের ক্রম

1. Schema, auth, permissions, audit ✅
2. Catalog + public order site + tracking ✅
3. Order → quote → confirm/allocate → challan → invoice → receipt/advance ✅ (স্বয়ংক্রিয় টেস্টসহ)
4. Purchase, supplier ledger, transfer, returns, fleet expense ✅
5. Reports + owner dashboard (ডেটার অবস্থা সতর্কতাসহ) ✅
6. CSV/Excel import (preview, duplicate, approval, reconciliation) ✅
7. পরের ধাপ: উৎপাদন (MBM2), SMS/WhatsApp নোটিফিকেশন, অনলাইন পেমেন্ট, period closing
