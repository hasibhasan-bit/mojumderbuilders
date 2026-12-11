import Link from "next/link";
import { currentCustomer } from "@/lib/customerSession";

export default async function Received({ searchParams }: { searchParams: Promise<{ ref?: string }> }) {
  const { ref } = await searchParams;
  const me = await currentCustomer();
  return (
    <div className="pub-wrap sf-page"><div className="card" style={{ textAlign: "center" }}>
      <h1>ধন্যবাদ! আপনার অর্ডার রিকোয়েস্ট পেয়েছি।</h1>
      <p>আপনার রেফারেন্স নম্বর</p>
      <p style={{ fontSize: "1.8rem", fontWeight: 700, letterSpacing: ".05em" }}>{ref}</p>
      <p className="muted">নম্বরটি লিখে বা স্ক্রিনশট নিয়ে রাখুন। আমাদের কর্মী শীঘ্রই ফোন করে দর ও ডেলিভারির সময় জানাবেন।</p>
      {me ? (
        <Link className="btn" href="/account">আমার অ্যাকাউন্টে অর্ডারটা দেখুন</Link>
      ) : (
        <>
          <Link className="btn" href={`/track?ref=${encodeURIComponent(ref ?? "")}`}>অর্ডারের অবস্থা দেখুন</Link>
          <p className="muted" style={{ marginTop: "1rem" }}>
            পরের বার থেকে সব অর্ডার এক জায়গায় দেখতে <Link href="/account/signup">একটা অ্যাকাউন্ট খুলুন</Link>।
          </p>
        </>
      )}
    </div></div>
  );
}
