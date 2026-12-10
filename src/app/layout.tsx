import "./globals.css";
import type { Metadata, Viewport } from "next";

export const metadata: Metadata = {
  title: "মজুমদার বিল্ডার্স — Mojumder Builders",
  description: "ইট, খোয়া, বালু, পাথর, রড, সিমেন্ট ও কংক্রিট ব্লক — হাজীগঞ্জ, চাঁদপুর। নিজস্ব গাড়িতে ডেলিভারি।",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#8a2b0e" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="bn">
      <body>{children}</body>
    </html>
  );
}
