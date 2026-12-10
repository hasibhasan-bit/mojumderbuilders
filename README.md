# মজুমদার বিল্ডার্স ERP ও অর্ডার ওয়েবসাইট

Mojumder Builders (হাজীগঞ্জ, চাঁদপুর)-এর চারটি ইউনিট (MBM1–MBM4)-এর জন্য একটি database-এ ERP এবং বাংলা-প্রধান customer ordering website।

- **Public site** `/`: ক্যাটালগ, লগইন ছাড়া একাধিক আইটেমের অর্ডার রিকোয়েস্ট, রেফারেন্স নম্বর, `/track`-এ রেফারেন্স + মোবাইল দিয়ে সীমিত স্ট্যাটাস।
- **ERP** `/erp`: অর্ডার → কোটেশন → সম্মতি → নিশ্চিত (স্টক বরাদ্দ) → চালান → ইনভয়েস → টাকা/অগ্রিম সমন্বয়; ক্রয়, সরবরাহকারী খতিয়ান, স্থানান্তর, ফেরত, নষ্ট/গণনা, গাড়ি-ট্রিপ খরচ, double-entry হিসাব, রিপোর্ট, মালিকের dashboard, CSV/Excel import, ব্যবহারকারী, অডিট লগ।

বিস্তারিত: [docs/PLAN.md](docs/PLAN.md) (data model) · [docs/POSTING_RULES.md](docs/POSTING_RULES.md) (হিসাব পোস্টিং ও costing)।

## Stack ও সিদ্ধান্ত

| বিষয় | সিদ্ধান্ত |
|---|---|
| App | Next.js 16 (App Router, server actions), TypeScript, React 19 |
| DB | PostgreSQL 16; `numeric` (টাকা ২, পরিমাণ ৩, cost ৬ দশমিক); timezone `Asia/Dhaka` |
| Migrations | `db/migrations/NNN_name.sql`, `npm run db:migrate` ক্রমানুসারে চালায়, `schema_migrations`-এ লেখে, advisory lock দিয়ে একসঙ্গে দুইবার চলে না। পুরোনো migration কখনো বদলাবেন না — নতুন ফাইল যোগ করুন। |
| Auth | username + password (scrypt), DB session (৭ দিন), httpOnly cookie; লগইনে IP ও username-ভিত্তিক rate limit |
| Permission | ৬টি ভূমিকা × permission matrix (`src/lib/permissions.ts`) + user↔unit scope; প্রতিটি service function backend-এ যাচাই করে |
| Accounting | DB trigger: entry balanced না হলে commit হয় না; journal ও stock movement পরিবর্তন/মোছা নিষিদ্ধ; প্রতিটি ডকুমেন্ট একবারই পোস্ট হয় |
| Concurrency | অর্ডার row lock + শর্তযুক্ত `UPDATE … WHERE on_hand - allocated >= q`; DB constraint `allocated <= on_hand` |
| Idempotency | চালান/স্থানান্তর/সমন্বয় পোস্ট status-check সহ row lock; টাকা গ্রহণ/পরিশোধ ফর্মে idempotency key |

## Local setup

প্রয়োজন: Node.js 22+, PostgreSQL 16।

```bash
# 1. database (একবার)
sudo -u postgres psql -c "create role mb with login password 'mb_dev_pw';"
sudo -u postgres createdb -O mb mojumder_dev
sudo -u postgres createdb -O mb mojumder_test

# 2. app
cp .env.example .env          # DATABASE_URL ইত্যাদি দেখে নিন
npm install
npm run db:migrate
npm run db:seed               # নমুনা ডেটা + নমুনা লগইন (শুধু dev/staging)
npm run dev                   # http://localhost:3000  ও  http://localhost:3000/erp
```

খালি করে নতুনভাবে শুরু: `npm run db:reset && npm run db:seed` (নাম/URL-এ "prod" থাকলে script চলবে না)।

### নমুনা লগইন

`npm run db:seed` এই লগইনগুলো তৈরি করে, সবার পাসওয়ার্ড `demo-pass-2026` (বা `DEMO_PASSWORD` env):

| ইউজার | ভূমিকা | ইউনিট |
|---|---|---|
| owner | মালিক/অ্যাডমিন | সব |
| manager1 | ইউনিট ম্যানেজার | MBM1 |
| sales2 / store2 | বিক্রয় / স্টোর | MBM2 |
| sales3 / store3 | বিক্রয় / স্টোর | MBM3 |
| sales4 | বিক্রয় | MBM4 |
| accounts | হিসাবরক্ষক | সব |
| driverdesk | ডেলিভারি | সব |

বাস্তব লগইন (নমুনা ডেটা ছাড়া):

```bash
MB_PASSWORD='একটি-শক্ত-পাসওয়ার্ড' npm run user:create -- --username hasib --name "Hasib" --role owner
npm run user:create -- --username karim --name "Karim" --role sales --units 3,4   # random পাসওয়ার্ড একবার দেখাবে
```

এরপর ERP-এর "ব্যবহারকারী" পাতা থেকে বাকিদের তৈরি করা যায়।

## যাচাই (tests)

```bash
npm test          # vitest — আলাদা mojumder_test DB প্রতিবার reset হয়
npm run typecheck
npm run build && npm start &   # তারপর
npm run smoke     # Chrome দিয়ে browser smoke test (demo data লাগবে); screenshot: test-results/screens
```

- `tests/order-flow.test.ts` — নির্দেশিত ৬-ধাপের ২,০০০ ইটের প্রবাহ।
- `tests/concurrency.test.ts` — একসঙ্গে দুই কর্মীর নিশ্চিতকরণ, একই চালান/পেমেন্ট দুবার, DB-স্তরের নিরাপত্তা।
- `tests/modules.test.ts` — ক্রয় (আংশিক গ্রহণ/বিল/পেমেন্ট), BSRM/আশা adjustment, স্থানান্তর (in transit), নষ্ট/গণনা অনুমোদন, বিক্রয় ফেরত ও ক্রেডিট, অর্ডার বন্ধ, ট্রিপ P&L, import (duplicate, error, control total)।

## Import (Bookkeeper থেকে পুরোনো ডেটা)

ERP → "ডেটা ইমপোর্ট"। প্রতিটি ধরনের CSV template ডাউনলোড করা যায়; `.xlsx`-ও চলে। Header বাংলা/ইংরেজি alias চেনে, না মিললে mapping JSON দিন (`{"phone":"Mobile No"}`)।
ধাপ: আপলোড → preview (ত্রুটি লাল, ডুপ্লিকেট হলুদ, ডুপ্লিকেট স্বয়ংক্রিয়ভাবে "বাদ") → ত্রুটি রিপোর্ট CSV → **অন্য একজন** অনুমোদন দেন এবং Bookkeeper-এর মোট পরিমাণ/মূল্য/ব্যালান্স (control total) দেন; না মিললে অনুমোদন হয় না → পোস্ট (সব সারি একটি transaction-এ)।
ক্রম: পণ্য → গ্রাহক/সরবরাহকারী → প্রারম্ভিক স্টক → গ্রাহক/সরবরাহকারীর ব্যালান্স (+ পাওনা/দেনা, − অগ্রিম) → নগদ/ব্যাংক।

## Backup ও restore

```bash
DATABASE_URL=… scripts/ops/backup.sh /var/backups/mojumder     # pg_dump custom format + sha256 + ৩০ দিনের পুরোনো মুছে
TARGET_URL=…/mojumder_restore_test scripts/ops/restore.sh /var/backups/mojumder/mojumder-YYYYMMDD-HHMM.dump
```

`restore.sh` খালি database-এ restore করে, তারপর journal balanced কি না, migration সংখ্যা ও মোট stock value দেখায়। সুপারিশ: staging/production-এ cron দিয়ে প্রতিদিন রাত ১১টায় backup, অন্তত একটি কপি অন্য জায়গায় (cloud storage), এবং মাসে একবার scratch DB-তে restore মহড়া।

## Staging deployment (আপনার অনুমোদনের পরে)

বর্তমান WordPress সাইট, hosting ও DNS-এ **কিছুই বদলানো হয়নি**। প্রস্তাবিত staging:

1. একটি ছোট VPS (২ vCPU/২–৪ GB, Ubuntu 24.04) বা managed Node host + managed PostgreSQL 16।
2. `staging.mojumderbuilders.com` subdomain (DNS-এ একটি A/CNAME রেকর্ড — **আপনার আলাদা অনুমোদন লাগবে**)।
3. সার্ভারে: Node 22, PostgreSQL 16, Caddy বা Nginx (HTTPS, Let's Encrypt)।
4. `.env`: নতুন শক্ত DB পাসওয়ার্ড, `COOKIE_SECURE=true`, `NODE_ENV=production`। কোনো secret git-এ নয়।
5. `npm ci && npm run db:migrate && npm run build && npm start` (systemd/pm2 দিয়ে চালু রাখুন); reverse proxy `X-Forwarded-For` পাঠাবে (rate limit-এর জন্য)।
6. Staging-এ `npm run db:seed` দিয়ে demo, অথবা `user:create` দিয়ে বাস্তব লগইন + import মহড়া।
7. backup cron চালু করুন, restore মহড়া দিন।
8. Production cut-over (live data import, আসল domain) — আলাদা অনুমোদনের পরে।

## Default ধরে নেওয়া সিদ্ধান্ত (পরিবর্তনযোগ্য)

| বিষয় | এখনকার default | কোথায় বদলাবেন |
|---|---|---|
| Costing | গুদাম × পণ্যভিত্তিক moving weighted average | docs/POSTING_RULES.md, `services/inventory.ts` |
| BSRM/আশা freight | খরচ (inward freight), দেনা বাড়ে — **provisional** | `posting_rules` টেবিল |
| ডিলার কমিশন/রিবেট | আয় হিসেবে, দেনা কমে — **provisional** | `posting_rules` টেবিল |
| স্টক ঘাটতিতে নিশ্চিতকরণ | ব্লক (backorder নয়) | `services/orders.ts confirmOrder` |
| ক্রেডিট সীমা অতিক্রম | সতর্কতা দেখায়, ব্লক করে না | `confirmOrder` |
| চালানের ভাড়া | খালি রাখলে কোটেশনের পরিবহন খরচ পরিমাণ-অনুপাতে ভাগ | `createChallan` |
| ইনভয়েস | পুরো পোস্ট করা চালান ধরে, তৈরি হলেই পোস্ট | `createInvoice` |
| বিক্রয় ফেরত | ক্রেডিট শুধু ইনভয়েস হওয়া পরিমাণের জন্য; মাল মূল চালানের cost-এ ফেরত | `createSalesReturn` |
| ওয়েবসাইট অর্ডার | ইউনিট ছাড়া আসে; "order.assign_unit" অনুমতিপ্রাপ্তরা দেখেন ও ইউনিট দেন | `loadOrderForActor` |
| নষ্ট/গণনা ও import অনুমোদন | যিনি তৈরি করেছেন তিনি নিজে অনুমোদন করতে পারবেন না (মালিক ব্যতীত) | `stock.ts`, `imports.ts` |
| ট্রিপ আয় | চালানের ভাড়া (ইনভয়েসে freight income) | `tripReport` |
| MBM2 উৎপাদন | `units.production_enabled = false`; উৎপাদন মডিউল পরের ধাপে | — |
| ছবি | পণ্যে image URL; ফাইল আপলোড storage পরের ধাপে | — |
| SMS/WhatsApp নোটিফিকেশন, অনলাইন পেমেন্ট, period closing | এখনো নেই | — |

## কোড কাঠামো

```
db/migrations/        SQL schema + reference data (units, CoA, uoms, posting rules)
src/services/         সব ব্যবসায়িক নিয়ম (orders, delivery, billing, purchasing, stock, ledger, imports, reports…)
src/lib/              db, permissions, auth helpers, number/phone/Bangla formatting
src/app/(public)/     গ্রাহক ওয়েবসাইট
src/app/erp/          ERP স্ক্রিন ও server actions
scripts/              migrate, reset, seed, create-user, smoke, ops/backup.sh, ops/restore.sh
tests/                vitest integration tests (real PostgreSQL)
```
