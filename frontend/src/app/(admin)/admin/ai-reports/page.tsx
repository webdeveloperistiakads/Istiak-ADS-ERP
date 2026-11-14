import type { Metadata } from "next";
import { t } from "@/lib/i18n";
import { AiScreen } from "@/features/admin-c/ai-screen";

export const metadata: Metadata = {
  title: t("nav.aiReports"),
  description: t("qa.pageDescription", { page: t("nav.aiReports") }),
};

export default function Page() {
  return <AiScreen />;
}
