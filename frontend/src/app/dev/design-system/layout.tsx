import type { Metadata } from "next";
import { t } from "@/lib/i18n";

export const metadata: Metadata = { title: t("qa.designTitle"), description: t("qa.appDescription") };

export default function DesignSystemLayout({ children }: { children: React.ReactNode }) {
  return children;
}
