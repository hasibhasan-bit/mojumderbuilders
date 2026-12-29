# Vercel + Neon-এ লাইভ করা (ওয়েবসাইট ও ERP একসাথে)

ওয়েবসাইট আর ERP একই অ্যাপ। একবার লাইভ করলেই দুটো চালু হয়:

- ওয়েবসাইট: `https://<আপনার ডোমেইন>/`
- ERP: `https://<আপনার ডোমেইন>/erp`

**কোথায় কী থাকবে:**

- **সাইট:** Vercel-এ, সিঙ্গাপুর region-এ (`vercel.json`-এ `sin1`)।
- **ডেটাবেস:** Neon PostgreSQL-এ, এটাও সিঙ্গাপুরে।
- **ডোমেইন ও ইমেইল:** যেখানে আছে সেখানেই থাকবে (my-control-panel.com cPanel)। শুধু ওয়েবসাইটের DNS রেকর্ড বদলাবে।

> অ্যাকাউন্ট খোলা, সাইন ইন, পাসওয়ার্ড আর DNS বদলানো আপনি নিজে করবেন। পাসওয়ার্ড বা ডেটাবেসের ঠিকানা কাউকে (Claude-কেও) পাঠাবেন না।

---

## ধাপ ১: Vercel-এ প্রজেক্ট খোলা

1. https://vercel.com-এ **Continue with GitHub** দিয়ে সাইন ইন করুন।
2. **Add New → Project** খুলুন, তারপর `hasibhasan-bit/mojumderbuilders` বেছে **Import** দিন।
3. Framework নিজে থেকেই **Next.js** ধরবে। Root Directory খালি রাখুন।
4. এখনই **Deploy** চাপবেন না। আগে ধাপ ২ আর ৩ শেষ করুন। চেপে ফেললেও ক্ষতি নেই, প্রথম build শুধু ব্যর্থ হবে।

**কোন branch লাইভ হবে:** সব নতুন কাজ আছে `storefront-design` branch-এ। হয় সেটা `main`-এ merge করবেন, নয়তো Vercel-এ এটা বদলাবেন: **Settings → Git → Production Branch** = `storefront-design`।

## ধাপ ২: Neon ডেটাবেস

1. Vercel প্রজেক্টে **Storage → Create Database → Neon (Serverless Postgres)** খুলুন।
2. Region দিন **Singapore (ap-southeast-1)**।
3. প্রজেক্টের সাথে connect করুন। Vercel নিজে থেকেই এই দুটো যোগ করবে:
   - `DATABASE_URL`: pooled সংযোগ, সাইট এটা ব্যবহার করবে।
   - `DATABASE_URL_UNPOOLED`: সরাসরি সংযোগ, migration এটা দিয়ে চলবে।

## ধাপ ৩: বাকি Environment Variables

**Settings → Environment Variables**-এ যোগ করুন। Environment হিসেবে Production আর Preview দুটোই দিন।

| নাম | মান | কেন |
|---|---|---|
| `COOKIE_SECURE` | `true` | লগইন cookie শুধু HTTPS-এ চলবে |
| `PUBLIC_CONTACT_PHONES` | হটলাইন নম্বর, যেমন `01720443328` | ওয়েবসাইটে দেখায় |
| `DB_POOL_MAX` | `3` | প্রতিটা সার্ভার-কপি ডেটাবেসে বেশি সংযোগ খুলবে না |

`DEMO_PASSWORD` লাইভে **দেবেন না**।

## ধাপ ৪: ডেটাবেসে টেবিল তৈরি আর মালিকের লগইন

এটা আপনার কম্পিউটার থেকে একবার করবেন।

1. Neon-এর ঠিকানা নিন: Vercel → Storage → আপনার Neon ডেটাবেস → **.env.local** ট্যাব। সেখান থেকে `DATABASE_URL_UNPOOLED`-এর মান কপি করুন।
2. PowerShell-এ প্রজেক্ট ফোল্ডারে যান:

   ```powershell
   cd D:\MojumderBuildersERP\mojumderbuilders
   ```

3. একই PowerShell উইন্ডোতে Neon-এর ঠিকানা বসান। `<এখানে>`-এর জায়গায় কপি করা ঠিকানা দিন:

   ```powershell
   $env:DATABASE_URL_UNPOOLED = '<এখানে>'; $env:DATABASE_URL = $env:DATABASE_URL_UNPOOLED
   ```

   দুটোই সেট করা জরুরি। না করলে স্ক্রিপ্ট আপনার কম্পিউটারের পরীক্ষার ডেটাবেসে চলে যাবে।

4. টেবিল তৈরি করুন:

   ```powershell
   npm run db:migrate
   ```

   শেষে `migrations up to date` দেখাবে।

5. আপনার আসল মালিক লগইন তৈরি করুন। ইউজারনেম আর নাম নিজের মতো দিন:

   ```powershell
   npm run user:create -- --username hasib --name "Hasib" --role owner
   ```

   স্ক্রিনে একবার `one-time password` দেখাবে। সেটা নিরাপদে লিখে রাখুন, আর প্রথম লগইনের পর ERP-র Users পাতা থেকে বদলে নিন।

6. **`npm run db:seed` লাইভ ডেটাবেসে চালাবেন না।** ওটা ডেমো ডেটা আর সবার জানা পাসওয়ার্ড বসায়।
7. কাজ শেষে উইন্ডোটা বন্ধ করে দিন, যাতে Neon-এর ঠিকানা আর থেকে না যায়।

পরে নতুন migration এলে শুধু ধাপ ২–৪ আবার করবেন: ঠিকানা বসানো, তারপর `npm run db:migrate`।

## ধাপ ৫: Deploy আর পরীক্ষা

1. Vercel → **Deployments → Redeploy**, অথবা GitHub-এ push করলে নিজে থেকেই হবে।
2. Vercel একটা ঠিকানা দেবে, যেমন `mojumderbuilders.vercel.app`। এগুলো দেখে নিন:
   - হোম পাতা খুলছে আর পণ্য দেখাচ্ছে কিনা। ERP-তে পণ্য না দেওয়া পর্যন্ত তালিকা খালি থাকবে।
   - `/erp`-এ ধাপ ৪-এর লগইন দিয়ে ঢোকা যাচ্ছে কিনা।
   - একটা পরীক্ষার অর্ডার দিয়ে সেটা ERP-তে আসছে কিনা।
3. কয়েকদিন টিম নিয়ে এই ঠিকানায় পরীক্ষা করুন।

## ধাপ ৬: নিজের ডোমেইন যুক্ত করা

প্রথমে একটা পরীক্ষার subdomain দিয়ে শুরু করুন। তাতে এখনকার WordPress সাইট চলতে থাকবে।

1. Vercel → **Settings → Domains** থেকে যোগ করুন, যেমন `app.mojumderbuilders.com`।
2. Vercel জানিয়ে দেবে কোন DNS রেকর্ড লাগবে। subdomain-এর জন্য সাধারণত একটা **CNAME**। **Vercel যে মান দেখাবে হুবহু সেটাই** বসাবেন।
3. cPanel-এ ঢুকুন: **Zone Editor → mojumderbuilders.com → Add Record → CNAME**।
   - Name: `app`
   - মান: Vercel-এর দেওয়া মানটা
4. কয়েক মিনিট থেকে কয়েক ঘণ্টার মধ্যে Vercel-এ ডোমেইনটা **Valid** দেখাবে, আর HTTPS নিজে থেকে চালু হবে।

**মূল ডোমেইন (`mojumderbuilders.com`) নতুন সাইটে নেওয়া:** সব পরীক্ষা শেষ হলে করবেন।

- Vercel-এ মূল ডোমেইন আর `www` যোগ করুন।
- cPanel-এ মূল ডোমেইনের **A রেকর্ড** আর `www`-এর রেকর্ড Vercel-এর দেওয়া মানে বদলান।
- **MX বা ইমেইলের রেকর্ডে হাত দেবেন না**, তাহলে ইমেইল আগের মতো চলবে।
- পুরোনো WordPress-এর দরকারি লেখা বা ছবি থাকলে আগে backup নিয়ে রাখুন।

## জেনে রাখুন

- **Backup:** Neon নিজেই পুরোনো অবস্থায় ফেরত যাওয়ার সুবিধা দেয়। তবু মাসে অন্তত একবার নিজের কম্পিউটারে `pg_dump` দিয়ে কপি রাখা ভালো। README-র `scripts/ops/backup.sh` Vercel-এ চলবে না।
- **ফাইলের আকার:** Vercel-এ একবারে ৪.৫ MB-এর বেশি ফাইল পাঠানো যায় না। বড় Excel ইমপোর্ট ভাগ করে দিন।
- **সময় অঞ্চল:** সব তারিখ বাংলাদেশ সময়ে থাকে। migration 008 ডেটাবেসেই `Asia/Dhaka` সেট করে দেয়, কারণ Neon-এর pooled সংযোগ প্রতি-সংযোগের সেটিং মানে না।
- **খরচ:** শুরুতে Vercel Hobby আর Neon Free দিয়েই চলবে। তবে Vercel-এর শর্তে ব্যবসার কাজে Hobby প্ল্যান চলে না, ব্যবসায়িক ব্যবহারে Pro প্ল্যান লাগে। লাইভ করার আগে Vercel-এর দাম আর শর্ত নিজে দেখে নিন।
