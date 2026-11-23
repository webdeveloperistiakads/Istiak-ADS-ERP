import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { t } from "@/lib/i18n";
import "./globals.css";
import { Providers } from "./providers";
import { PageLoader } from "@/components/shell/page-loader";

// Inter is the only font (design system, section 02).
const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });

export const metadata: Metadata = {
  title: { default: t("app.fullName"), template: `%s · ${t("app.fullName")}` },
  description: t("qa.appDescription"),
  icons: { icon: "/favicon.ico" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0b1a37",
  colorScheme: "dark",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={inter.variable}>
      {/* Browser extensions (e.g. ColorZilla's cz-shortcut-listen) add attributes to <body>
          before React hydrates. This only silences mismatches on <body>'s own attributes. */}
      <body suppressHydrationWarning>
        <PageLoader />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
