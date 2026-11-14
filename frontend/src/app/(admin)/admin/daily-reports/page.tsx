import type { Metadata } from "next";
import { t } from "@/lib/i18n";
import { ReportsScreen } from "@/features/admin-c/reports-screen";

export const metadata: Metadata = {
  title: t("nav.dailyReports"),
  description: t("qa.pageDescription", { page: t("nav.dailyReports") }),
};

export default function Page() {
  return <ReportsScreen />;
}
