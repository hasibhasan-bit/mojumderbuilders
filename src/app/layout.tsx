import "./globals.css";
import type { Metadata, Viewport } from "next";

export const metadata: Metadata = {
  title: "মজুমদার বিল্ডার্স — Mojumder Builders",
  description: "ইট, খোয়া, বালু, পাথর, রড, সিমেন্ট ও কংক্রিট ব্লক — হাজীগঞ্জ, চাঁদপুর। নিজস্ব গাড়িতে ডেলিভারি।",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#B3441C" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="bn">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link href="https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;500;600;700&display=swap" rel="stylesheet" />
      </head>
      <body>{children}</body>
    </html>
  );
}
