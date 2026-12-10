"use client";
export default function PrintButton() {
  return <button className="btn secondary no-print" type="button" onClick={() => window.print()}>প্রিন্ট করুন</button>;
}
