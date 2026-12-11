import { getPool } from "@/lib/db";
import { listPublicProducts } from "@/services/catalog";
import { toBnDigits } from "@/lib/bn";
import OrderForm from "./OrderForm";
import { currentCustomer } from "@/lib/customerSession";

export const dynamic = "force-dynamic";

const PHONE = (process.env.PUBLIC_CONTACT_PHONES ?? "01720443328").split(",")[0].trim();
const AREAS = ["হাজীগঞ্জ", "চাঁদপুর", "শাহরাস্তি", "কচুয়া", "রামগঞ্জ", "লক্ষ্মীপুর", "নোয়াখালী", "রহিমানগর", "রায়পুর", "কুমিল্লা", "লাকসাম"];

export default async function Home() {
  const me = await currentCustomer();
  const products = await listPublicProducts(getPool());
  return (
    <>
      <section className="sf-hero">
        <div className="sf-wrap sf-hero-in">
          <div className="sf-hero-text">
            <h1>নির্মাণ সামগ্রী, সময়মতো আপনার সাইটে</h1>
            <p>ইট, বালু, রড, সিমেন্ট, পাথর ও ব্লক নিজস্ব গাড়িতে হাজীগঞ্জ, চাঁদপুর, কুমিল্লা, লাকসাম, নোয়াখালীসহ {toBnDigits(AREAS.length)}টি এলাকায় পৌঁছে দিই।</p>
            <div className="sf-hero-cta">
              <a className="sf-btn big" href="#products">পণ্য দেখুন</a>
              <a className="sf-btn big ghost" href={`tel:${PHONE}`}>ফোনে অর্ডার করুন</a>
            </div>
          </div>
          <div className="sf-hero-pic">
            <img src="/images/hero.jpg" alt="বালুর স্তূপ থেকে ট্রাকে বালু লোড হচ্ছে" />
          </div>
        </div>
      </section>

      <section className="sf-trust">
        <div className="sf-wrap sf-trust-in">
          <div><b>নিজস্ব গাড়িতে ডেলিভারি</b><span>সরাসরি আপনার সাইটে</span></div>
          <div><b>{toBnDigits(AREAS.length)}টি এলাকায় সরবরাহ</b><span>হাজীগঞ্জ থেকে কুমিল্লা ও নোয়াখালী</span></div>
          <div><b>ফোনে বা ওয়েবসাইটে অর্ডার</b><span>যেভাবে সুবিধা</span></div>
          <div><b>এখন অগ্রিম টাকা লাগবে না</b><span>দর নিশ্চিত হলে তবেই অর্ডার</span></div>
        </div>
      </section>

      <div className="sf-wrap">
        <OrderForm products={JSON.parse(JSON.stringify(products))} me={me ? { name: me.name, phone: me.phone } : null} />

        <section className="sf-section">
          <h2 className="sf-h2">অর্ডার করবেন যেভাবে</h2>
          <div className="sf-grid steps">
            {[
              ["পণ্য ও পরিমাণ বাছুন", "রড, সিমেন্ট, ইট, বালু, পাথর বা ব্লক বেছে একক অনুযায়ী পরিমাণ দিন।"],
              ["ঠিকানা ও মোবাইল নম্বর দিন", "আমাদের কর্মী ফোন করে দর, পরিবহন খরচ ও ডেলিভারির সময় জানাবেন।"],
              ["গাড়িতে মাল, সুবিধামতো টাকা", "টাকা গাড়িতে, ব্যাংকে বা আমাদের অফিসে দিতে পারবেন।"],
            ].map(([t, d], i) => (
              <div className="sf-card sf-step" key={t}>
                <div className="sf-step-n">{toBnDigits(i + 1)}</div>
                <div className="sf-title">{t}</div>
                <div className="sf-sub">{d}</div>
              </div>
            ))}
          </div>
        </section>

        <section className="sf-section last">
          <h2 className="sf-h2">যেসব এলাকায় সরবরাহ করি</h2>
          <div className="sf-chips">{AREAS.map((a) => <span key={a} className="sf-chip static">{a}</span>)}</div>
        </section>
      </div>
    </>
  );
}
