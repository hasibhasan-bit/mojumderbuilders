/**
 * Browser smoke test against a running server (default http://localhost:3000) with demo data:
 *  - public site: place a multi-item order with Bangla digits, get a reference, track it
 *  - staff: log in as each demo role, open every main screen, check for crashes
 *  - permission: MBM3 sales cannot open an MBM2 order
 * Screenshots go to ./test-results/screens.
 *   npm run build && npm start &  npm run smoke
 */
import fs from "node:fs";
import { chromium, Page } from "playwright-core";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const PASS = process.env.DEMO_PASSWORD ?? "demo-pass-2026";
const OUT = "test-results/screens";
fs.mkdirSync(OUT, { recursive: true });
const results: { name: string; ok: boolean; note?: string }[] = [];
const check = (name: string, ok: boolean, note?: string) => { results.push({ name, ok, note }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${note ? " — " + note : ""}`); };

async function login(page: Page, user: string) {
  await page.context().clearCookies();
  await page.goto(`${BASE}/erp/login`);
  await page.fill("#u", user);
  await page.fill("#p", PASS);
  await Promise.all([page.waitForURL(`${BASE}/erp`), page.click("button")]);
}

async function visit(page: Page, path: string, shot?: string) {
  const res = await page.goto(`${BASE}${path}`);
  const body = await page.locator("body").innerText();
  const crashed = (res?.status() ?? 500) >= 500 || /Application error|Internal Server Error|Unhandled Runtime Error/.test(body);
  if (shot) await page.screenshot({ path: `${OUT}/${shot}.png`, fullPage: true });
  return { status: res?.status(), body, crashed };
}

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  // ── public site on a phone-sized viewport
  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await mobile.goto(BASE);
  await mobile.screenshot({ path: `${OUT}/01-public-catalog-mobile.png`, fullPage: false });
  const cards = mobile.locator(".card.product");
  check("public catalog lists products", (await cards.count()) >= 5, `${await cards.count()} products`);
  const pageText = await mobile.locator("body").innerText();
  check("public catalog hides internal rates", !/11\.5|৯২|avg|cost/i.test(pageText));
  await cards.filter({ hasText: "১ নম্বর ইট" }).locator("input").fill("২০০০");
  await cards.filter({ hasText: "সিলেট বালু" }).locator("input").fill("300");
  await mobile.fill("#name", "স্মোক টেস্ট গ্রাহক");
  await mobile.fill("#phone", "০১৭৯৯-৮৮৭৭৬৬");
  await mobile.fill("#address", "হাজীগঞ্জ পৌরসভা, ওয়ার্ড ৫");
  await mobile.screenshot({ path: `${OUT}/02-public-order-form.png`, fullPage: true });
  await Promise.all([mobile.waitForURL(/\/order\/received/), mobile.click("button.btn >> text=অর্ডার রিকোয়েস্ট পাঠান")]);
  const ref = (await mobile.locator("p").nth(1).innerText()).trim();
  await mobile.screenshot({ path: `${OUT}/03-public-order-received.png` });
  check("order submitted, reference shown", /^MB-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(ref), ref);
  await mobile.goto(`${BASE}/track?ref=${ref}`);
  await mobile.fill("#ph", "01799887766");
  await mobile.click("button.btn");
  await mobile.waitForSelector("text=নতুন অনুরোধ");
  await mobile.screenshot({ path: `${OUT}/04-public-track.png`, fullPage: true });
  check("tracking with ref + phone works", true);
  await mobile.fill("#ph", "01700000000");
  await mobile.click("button.btn");
  await mobile.waitForSelector("text=কোনো অর্ডার পাওয়া যায়নি");
  check("tracking with wrong phone reveals nothing", true);

  // ── staff screens
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  await login(page, "owner");
  const screens: [string, string][] = [
    ["/erp", "10-owner-dashboard"], ["/erp/orders", "11-orders"], ["/erp/orders/new", "12-order-new"], ["/erp/customers", "13-customers"],
    ["/erp/invoices", "14-invoices"], ["/erp/receipts", "15-receipts"], ["/erp/stock", "16-stock"], ["/erp/stock/movements", "17-movements"],
    ["/erp/stock/adjustments", "18-adjustments"], ["/erp/transfers", "19-transfers"], ["/erp/purchases", "20-purchases"], ["/erp/suppliers", "21-suppliers"],
    ["/erp/products", "22-products"], ["/erp/products/new", "23-product-new"], ["/erp/fleet", "24-fleet"], ["/erp/accounts", "25-accounts"],
    ["/erp/reports", "26-reports"], ["/erp/reports/stock", "27-stock-valuation"], ["/erp/imports", "28-imports"], ["/erp/users", "29-users"], ["/erp/audit", "30-audit"],
    ["/erp/purchases/new", "31-po-new"], ["/erp/customers/new", "32-customer-new"],
  ];
  for (const [path, shot] of screens) {
    const r = await visit(page, path, shot);
    check(`owner opens ${path}`, !r.crashed && r.status === 200, String(r.status));
  }
  const dash = await visit(page, "/erp");
  check("dashboard flags demo data", dash.body.includes("নমুনা (demo) ডেটা"));
  // detail pages: follow the first link of each list
  for (const [list, prefix, shot] of [["/erp/orders", "/erp/orders/", "40-order-detail"], ["/erp/customers", "/erp/customers/", "41-customer"], ["/erp/invoices", "/erp/invoices/", "42-invoice-print"],
    ["/erp/receipts", "/erp/receipts/", "43-receipt-print"], ["/erp/purchases", "/erp/purchases/", "44-po-detail"], ["/erp/suppliers", "/erp/suppliers/", "45-supplier"], ["/erp/fleet", "/erp/fleet/trips/", "46-trip"]] as const) {
    await page.goto(`${BASE}${list}`);
    const href = await page.locator(`.main a[href^="${prefix}"]:not([href$="/new"])`).first().getAttribute("href");
    if (!href) { check(`detail from ${list}`, false, "no link"); continue; }
    const r = await visit(page, href, shot);
    check(`owner opens ${href}`, !r.crashed && r.status === 200);
  }
  // the brick order detail + its challan / quotation print
  await page.goto(`${BASE}/erp/orders?q=01711223344`);
  const brickHref = await page.locator('table a[href^="/erp/orders/"]').first().getAttribute("href");
  const od = await visit(page, brickHref!, "47-brick-order");
  check("brick order shows 1,200 delivered / 800 allocated", od.body.includes("১,২০০") && od.body.includes("৮০০"));
  for (const pre of ["/erp/challans/", "/erp/quotations/"]) {
    await page.goto(`${BASE}${brickHref}`);
    const h = await page.locator(`a[href^="${pre}"]`).first().getAttribute("href");
    const r = await visit(page, h!, pre.includes("challan") ? "48-challan-print" : "49-quotation-print");
    check(`print ${h}`, !r.crashed);
  }

  // ── other roles
  for (const u of ["sales2", "store3", "accounts", "driverdesk", "manager1"]) {
    await login(page, u);
    const r = await visit(page, "/erp", `50-dashboard-${u}`);
    check(`${u} dashboard`, !r.crashed);
  }
  await login(page, "sales3");
  const denied = await visit(page, brickHref!, "60-denied-other-unit");
  check("MBM3 sales cannot open MBM2 order", /অনুমতি নেই/.test(denied.body) && !denied.body.includes("1,200"));
  const users = await visit(page, "/erp/users");
  check("sales cannot open user admin", /অনুমতি নেই/.test(users.body));

  await browser.close();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} smoke checks passed`);
  if (failed.length) process.exit(1);
}
main().catch((e) => { console.error(e); process.exit(1); });
