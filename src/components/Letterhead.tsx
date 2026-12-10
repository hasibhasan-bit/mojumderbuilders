import { toBnDigits } from "@/lib/bn";
const PHONES = (process.env.PUBLIC_CONTACT_PHONES ?? "01720443328,01851950095").split(",");
export default function Letterhead({ title, no, unit }: { title: string; no: string; unit?: string }) {
  return (
    <div className="doc-head">
      <div>
        <h1>মজুমদার বিল্ডার্স</h1>
        <div>হাজীগঞ্জ, চাঁদপুর · {PHONES.map((p) => toBnDigits(p.trim())).join(", ")}</div>
        {unit && <div className="muted">{unit}</div>}
      </div>
      <div style={{ textAlign: "right" }}><h2 style={{ margin: 0 }}>{title}</h2><div><strong>{no}</strong></div></div>
    </div>
  );
}
