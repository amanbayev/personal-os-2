import type { Metadata, Viewport } from "next";
import { Golos_Text, Unbounded } from "next/font/google";
import "./globals.css";

const body = Golos_Text({ subsets: ["cyrillic", "latin"], variable: "--font-body", display: "swap" });
const display = Unbounded({
  subsets: ["cyrillic", "latin"],
  weight: ["600"],
  variable: "--font-display",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Персональная ОС",
  description: "Почта, встречи, протоколы, бюджет и контакты в одном месте.",
  appleWebApp: { capable: true, title: "ОС", statusBarStyle: "default" },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#eef0f4" },
    { media: "(prefers-color-scheme: dark)", color: "#0c0f15" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru" className={`${body.variable} ${display.variable}`}>
      <body>{children}</body>
    </html>
  );
}
