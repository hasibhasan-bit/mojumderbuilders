import Link from "next/link";
import { fmtQty, fmtTk, fmtDate, fmtDateTime } from "@/lib/bn";
import { ORDER_STATUS_BN, DELIVERY_STATUS_BN, SOURCE_BN } from "@/services/orders";

export const Tk = ({ v }: { v: any }) => <span className="num">{fmtTk(v)}</span>;
export const Qty = ({ v, u }: { v: any; u?: string }) => <span className="num">{fmtQty(v)}{u ? ` ${u}` : ""}</span>;
export const DateBn = ({ v }: { v: any }) => <>{fmtDate(v)}</>;
export const DateTimeBn = ({ v }: { v: any }) => <>{fmtDateTime(v)}</>;

const STATUS_CLS: Record<string, string> = {
  request: "info", quoted: "warn", accepted: "warn", confirmed: "ok", completed: "", cancelled: "err",
  not_started: "", partial: "warn", delivered: "ok", draft: "warn", posted: "ok", in_transit: "warn", partially_received: "warn", received: "ok",
  open: "info", partially_received_po: "warn", validated: "warn", approved: "info", rejected: "err",
};
const OTHER_BN: Record<string, string> = {
  draft: "খসড়া", posted: "পোস্ট হয়েছে", in_transit: "পথে", partially_received: "আংশিক গ্রহণ", received: "গৃহীত", open: "চলমান",
  closed: "বন্ধ", validated: "যাচাই হয়েছে", approved: "অনুমোদিত", rejected: "বাতিল", sent: "পাঠানো", superseded: "পুরোনো", cancelled: "বাতিল",
};
export function Status({ s, kind }: { s: string; kind?: "order" | "delivery" | "source" }) {
  const label = kind === "delivery" ? DELIVERY_STATUS_BN[s] : kind === "source" ? SOURCE_BN[s] : ORDER_STATUS_BN[s] ?? OTHER_BN[s] ?? s;
  return <span className={`badge ${STATUS_CLS[s] ?? ""}`}>{label ?? s}</span>;
}

export function PageHead({ title, children, back }: { title: string; children?: React.ReactNode; back?: string }) {
  return (
    <div className="topbar">
      <div>{back && <Link href={back} className="muted">← ফিরে যান</Link>}<h1>{title}</h1></div>
      <div className="row" style={{ flex: "0 1 auto" }}>{children}</div>
    </div>
  );
}

export function Denied({ message }: { message: string }) {
  return <div className="alert err">{message}</div>;
}

export function Empty({ children = "কোনো তথ্য নেই" }: { children?: React.ReactNode }) {
  return <p className="muted">{children}</p>;
}
