import { getPool } from "@/lib/db";
import { listPublicProducts } from "@/services/catalog";
import OrderForm from "./OrderForm";

export const dynamic = "force-dynamic";

export default async function Home() {
  const products = await listPublicProducts(getPool());
  return (
    <>
      <section style={{ margin: "0.5rem 0 1rem" }}>
        <h1>ইট, বালু, পাথর, রড ও সিমেন্ট — ঘরে পৌঁছে দিই</h1>
        <p className="muted">নিচে পণ্য ও পরিমাণ বেছে অর্ডার রিকোয়েস্ট পাঠান। আমাদের কর্মী স্টক, দর ও পরিবহন খরচ যাচাই করে কোটেশন দেবেন। আপনার সম্মতির পরই অর্ডার নিশ্চিত হবে — এখন কোনো অগ্রিম পেমেন্ট লাগবে না।</p>
      </section>
      <OrderForm products={JSON.parse(JSON.stringify(products))} />
    </>
  );
}
