import type { Metadata, Viewport } from "next";
import { Onest, Sofia_Sans_Condensed } from "next/font/google";
import "./globals.css";

const body = Onest({ subsets: ["cyrillic", "latin"], variable: "--font-body", display: "swap" });
const display = Sofia_Sans_Condensed({
  subsets: ["cyrillic", "latin"],
  weight: ["600", "700", "800"],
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
    { media: "(prefers-color-scheme: light)", color: "#f1f4ef" },
    { media: "(prefers-color-scheme: dark)", color: "#0c1614" },
  ],
};

const THEME_SCRIPT = `try{var t=localStorage.getItem("theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru" className={`${body.variable} ${display.variable}`} suppressHydrationWarning>
      <head>
        {/* Applies the saved theme before the first paint, so the page does not flash. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
