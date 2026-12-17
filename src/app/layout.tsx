import type { Metadata, Viewport } from "next";
import { Estedad, Vazirmatn, Geist_Mono } from "next/font/google";
import { ThemeScript } from "@/components/ui/theme-script";
import { DeviceTag } from "@/components/device-tag";
import "./globals.css";

const vazirmatn = Vazirmatn({ subsets: ["arabic", "latin"], variable: "--font-vazirmatn", display: "swap" });
const estedad = Estedad({ subsets: ["arabic", "latin"], variable: "--font-estedad", display: "swap" });
const geistMono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono", display: "swap" });

const siteUrl = process.env.SITE_URL?.trim();

export const metadata: Metadata = {
  metadataBase: siteUrl ? new URL(siteUrl) : undefined,
  title: { default: "گرین کپیتال | پراپ فرم", template: "%s | گرین کپیتال" },
  description: "چالش معاملاتی گرین کپیتال: در دو فاز مهارتت را ثابت کن و با سرمایه شرکت معامله کن و ۸۰٪ سود را برداشت کن.",
  applicationName: "گرین کپیتال",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f2f6f1" },
    { media: "(prefers-color-scheme: dark)", color: "#06120c" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="fa"
      dir="rtl"
      suppressHydrationWarning
      className={`${vazirmatn.variable} ${estedad.variable} ${geistMono.variable}`}
    >
      <head>
        <ThemeScript />
      </head>
      <body className="min-h-dvh antialiased">
        {children}
        <DeviceTag />
      </body>
    </html>
  );
}
