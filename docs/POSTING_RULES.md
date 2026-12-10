# Posting rules (হিসাব পোস্টিংয়ের নিয়ম)

প্রতিটি নিয়ম `src/services/*`-এ implement করা আছে এবং `journal_entries (source_type, source_id)` unique index-এর কারণে একটি ডকুমেন্ট থেকে একবারই পোস্ট হয়। প্রতিটি journal line-এ `unit_id` থাকে, তাই প্রতিটি ইউনিটের আলাদা trial balance মেলে। প্রযোজ্য ক্ষেত্রে `customer_id`, `supplier_id`, `trip_id` dimension থাকে, যা থেকে subledger (গ্রাহক/সরবরাহকারীর খতিয়ান, ট্রিপ খরচ) তৈরি হয়।

## Chart of accounts (default, পরিবর্তনযোগ্য)

| Code | Account | ধরন | system_key |
|---|---|---|---|
| 1010 | নগদ তহবিল (Cash in hand) | Asset | `cash` |
| 1020 | ব্যাংক হিসাব | Asset | `bank` |
| 1030 | মোবাইল ব্যাংকিং (bKash/Nagad) | Asset | `mobile_bank` |
| 1100 | গ্রাহক পাওনা (Accounts receivable) | Asset | `ar` |
| 1150 | সরবরাহকারীকে অগ্রিম / ডেবিট নোট | Asset | `supplier_advance` |
| 1200 | মজুদ পণ্য (Inventory) | Asset | `inventory` |
| 1210 | পথে থাকা মাল (Goods in transit) | Asset | `goods_in_transit` |
| 1300 | আন্তঃইউনিট চলতি হিসাব | Asset | `inter_unit` |
| 2010 | সরবরাহকারী দেনা (Accounts payable) | Liability | `ap` |
| 2020 | গৃহীত মাল, বিল বাকি (GRNI) | Liability | `grni` |
| 2100 | গ্রাহকের অগ্রিম / জমা | Liability | `customer_advance` |
| 3010 | মালিকের মূলধন | Equity | `capital` |
| 3900 | Opening balance equity | Equity | `opening_equity` |
| 4010 | পণ্য বিক্রয় | Income | `sales` |
| 4020 | পরিবহন ভাড়া আয় | Income | `freight_income` |
| 4050 | বিক্রয় ফেরত (contra) | Income | `sales_returns` |
| 4100 | ডিলার কমিশন ও রিবেট আয় (provisional) | Income | `supplier_commission` |
| 4900 | মজুদ উদ্বৃত্ত | Income | `inventory_gain` |
| 5010 | বিক্রীত পণ্যের ব্যয় (COGS) | Expense | `cogs` |
| 5020 | ক্রয়মূল্য পার্থক্য | Expense | `purchase_variance` |
| 5030 | ক্রয় পরিবহন খরচ (inward freight) | Expense | `inward_freight` |
| 5100–5140 | গাড়ি: জ্বালানি / শ্রম / টোল / মেরামত / অন্যান্য | Expense | `fleet_fuel` … `fleet_other` |
| 5200 | মজুদ ক্ষতি / নষ্ট | Expense | `inventory_loss` |
| 5300 | বিক্রয় ছাড় | Expense | `sales_discount` |
| 5900 | সাধারণ খরচ | Expense | `general_expense` |

## Costing পদ্ধতি

**Moving weighted average cost, গুদাম × পণ্যভিত্তিক।** প্রতিটি inbound (ক্রয়, ফেরত, transfer-in, opening) নতুন গড় দর হিসাব করে; প্রতিটি outbound (চালান, damage, transfer-out, ক্রয় ফেরত) তখনকার গড় দরে মূল্যায়িত হয়। `stock_balances.stock_value` ও GL-এর Inventory account dashboard-এ মিলিয়ে দেখানো হয়।
Transfer-এ উৎস গুদামের গড় দরে মাল গন্তব্যে যায়। বিক্রয় ফেরত মূল চালানের গড় cost-এ ফেরত আসে।

## নিয়মসমূহ

| # | ঘটনা | Debit | Credit |
|---|---|---|---|
| 1 | Opening stock | Inventory | Opening equity |
| 2 | Opening গ্রাহক পাওনা / অগ্রিম | AR (customer) / Opening equity | Opening equity / Customer advance |
| 3 | Opening সরবরাহকারী দেনা / অগ্রিম | Opening equity / Supplier advance | AP (supplier) / Opening equity |
| 4 | Opening নগদ/ব্যাংক | Cash/Bank | Opening equity |
| 5 | **চালান পোস্ট** (ডেলিভারি) | COGS | Inventory (গড় দরে) |
| 6 | **ইনভয়েস পোস্ট** | AR (customer) = মোট; Sales discount | Sales (পণ্য); Freight income (ভাড়া) |
| 7 | **টাকা গ্রহণ** (অগ্রিম হোক বা বিলের টাকা) | Cash/Bank/Mobile | Customer advance (customer) |
| 8 | **সমন্বয়** (জমা/ক্রেডিট → ইনভয়েস, আংশিকও) | Customer advance | AR (customer) |
| 9 | বিক্রয় ফেরত (মাল) | Inventory | COGS (মূল cost-এ) |
| 9b | বিক্রয় ফেরত (ক্রেডিট নোট) | Sales returns | Customer advance (সমন্বয়যোগ্য জমা) |
| 10 | Goods receipt (GRN) | Inventory (PO দরে) | GRNI |
| 11 | সরবরাহকারীর বিল | GRNI (গৃহীত মূল্য); দর পার্থক্য → Purchase variance; মাল-বহির্ভূত লাইন → General expense | AP (supplier) |
| 12 | সরবরাহকারীকে পরিশোধ | Supplier advance | Cash/Bank |
| 13 | পরিশোধ/ডেবিট নোট → বিল সমন্বয় | AP | Supplier advance |
| 14 | ক্রয় ফেরত | Supplier advance (ফেরত মূল্য) ; পার্থক্য → Purchase variance | Inventory (গড় দরে) |
| 15a | Transfer প্রেরণ | Goods in transit (উৎস ইউনিট) | Inventory (উৎস ইউনিট) |
| 15b | Transfer গ্রহণ | Inventory (গন্তব্য); Inter-unit (উৎস) | Inter-unit (গন্তব্য); Goods in transit (উৎস) |
| 16 | Damage / count কম | Inventory loss | Inventory |
| 16b | Count বেশি | Inventory | Inventory gain |
| 17 | ট্রিপ খরচ | Fleet expense (trip, unit) | Cash/Bank |
| 18 | Supplier adjustment (BSRM/আশা) — `posting_rules` টেবিল থেকে | freight: Inward freight; commission/rebate: AP | freight: AP; commission/rebate: Supplier commission income |

**আংশিক পেমেন্ট:** রসিদ সবসময় প্রথমে জমা (rule 7), তারপর এক বা একাধিক ইনভয়েসে আংশিক/পূর্ণ সমন্বয় (rule 8)। অসমন্বিত অংশই গ্রাহকের অগ্রিম। সরবরাহকারীর ক্ষেত্রেও একই (rule 12–13)।

**সংশোধন:** পোস্ট করা journal line পরিবর্তন বা মুছে ফেলা DB trigger দিয়ে নিষিদ্ধ। সংশোধন = reversal entry (সব লাইনের উল্টো, `reversal_of` লিংক) অথবা অনুমোদিত adjustment ডকুমেন্ট।

**Provisional (আপনার হিসাবনীতি নিশ্চিত হলে বদলাবে):** rule 18। BSRM রড ও আশা সিমেন্টের freight কি মালের cost-এ যোগ হবে (capitalize) নাকি খরচ, এবং কমিশন/রিবেট কি আয় নাকি cost কমানো — `posting_rules` টেবিল বদলালেই কোড না বদলে নিয়ম বদলানো যায়।
