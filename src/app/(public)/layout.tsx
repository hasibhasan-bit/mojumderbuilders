import Link from "next/link";
import { toBnDigits } from "@/lib/bn";

const PHONES = (process.env.PUBLIC_CONTACT_PHONES ?? "01720443328,01851950095").split(",").map((p) => p.trim());

export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <header className="pub-header">
        <div className="pub-wrap" style={{ padding: 0, display: "flex", justifyContent: "space-between", alignItems: "center", gap: "1rem", flexWrap: "wrap" }}>
          <Link href="/" style={{ fontWeight: 700, fontSize: "1.15rem" }}>মজুমদার বিল্ডার্স</Link>
          <nav style={{ display: "flex", gap: "1rem" }}>
            <Link href="/">পণ্য ও অর্ডার</Link>
            <Link href="/track">অর্ডারের অবস্থা</Link>
          </nav>
        </div>
      </header>
      <main className="pub-wrap">{children}</main>
      <footer className="pub-wrap muted" style={{ paddingBottom: "5rem" }}>
        মজুমদার বিল্ডার্স, হাজীগঞ্জ, চাঁদপুর। যোগাযোগ: {PHONES.map((p, i) => <span key={p}>{i > 0 && ", "}<a href={`tel:${p}`}>{toBnDigits(p)}</a></span>)}
      </footer>
      <div className="callbar">
        {PHONES.map((p) => <a key={p} className="btn secondary small" href={`tel:${p}`}>📞 {toBnDigits(p)}</a>)}
      </div>
    </>
  );
}
