import Link from "next/link";
import { toBnDigits } from "@/lib/bn";
import { currentCustomer } from "@/lib/customerSession";

const PHONES = (process.env.PUBLIC_CONTACT_PHONES ?? "01720443328,01851950095").split(",").map((p) => p.trim());
const ADDRESS = "খাটরা বিলওয়াই, হাজীগঞ্জ, চাঁদপুর";

export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const me = await currentCustomer();
  return (
    <div className="sf">
      <div className="sf-topbar">
        <div className="sf-wrap sf-topbar-in">
          <span>হটলাইন: <a href={`tel:${PHONES[0]}`}>{toBnDigits(PHONES[0])}</a></span>
          <span>{ADDRESS}</span>
        </div>
      </div>

      <header className="sf-header">
        <div className="sf-wrap sf-header-in">
          <Link href="/" className="sf-brand">
            <span className="sf-logo"><img src="/images/logo.jpg" alt="" /></span>
            <span>মজুমদার বিল্ডার্স</span>
          </Link>
          <nav aria-label="প্রধান মেনু" className="sf-nav">
            <Link href="/">হোম</Link>
            <Link href="/#products">পণ্য</Link>
            <Link href="/#order">অর্ডার</Link>
            <a href="#contact">যোগাযোগ</a>
          </nav>
          <div className="sf-header-actions">
            {me
              ? <Link href="/account" className="sf-acct">👤 আমার অ্যাকাউন্ট</Link>
              : <Link href="/account/login" className="sf-acct">লগইন / সাইন আপ</Link>}
            <Link href="/#order" className="sf-btn outline">অর্ডার করুন</Link>
          </div>
        </div>
      </header>

      <main>{children}</main>

      <footer id="contact" className="sf-footer">
        <div className="sf-wrap sf-footer-in">
          <div>
            <div className="sf-footer-logo"><img src="/images/logo.jpg" alt="মজুমদার বিল্ডার্স, বিল্ডিং নির্মাণ সামগ্রী বিক্রেতা ও সরবরাহকারী" /></div>
            <p>ইট, বালু, রড, সিমেন্ট, পাথর ও ব্লকসহ নির্মাণ সামগ্রী, নিজস্ব গাড়িতে সরবরাহ।</p>
          </div>
          <div>
            <div className="sf-footer-h">যোগাযোগ</div>
            {PHONES.map((p, i) => <div key={p}>{i === 0 ? "হটলাইন" : "মোবাইল"}: <a href={`tel:${p}`}>{toBnDigits(p)}</a></div>)}
            <div>ঠিকানা: {ADDRESS}</div>
          </div>
          <div>
            <div className="sf-footer-h">দ্রুত লিংক</div>
            <div><Link href="/#products">পণ্যের ধরন</Link></div>
            <div><Link href="/#order">অর্ডার করুন</Link></div>
            <div><Link href={me ? "/account" : "/account/login"}>{me ? "আমার অ্যাকাউন্ট" : "লগইন / সাইন আপ"}</Link></div>
          </div>
        </div>
        <div className="sf-footer-bottom"><div className="sf-wrap">© {toBnDigits(new Date().getFullYear())} মজুমদার বিল্ডার্স</div></div>
      </footer>

      <div className="callbar">
        {PHONES.map((p) => <a key={p} className="btn secondary small" href={`tel:${p}`}>📞 {toBnDigits(p)}</a>)}
      </div>
    </div>
  );
}
