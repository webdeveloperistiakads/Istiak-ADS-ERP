import type { Metadata } from "next";
import { MyReportScreen } from "@/features/me/report-screen";
import { t } from "@/lib/i18n";

export const metadata: Metadata = {
  title: t("nav.dailyReport"),
  description: t("qa.pageDescription", { page: t("nav.dailyReport") }),
};

export default function Page() {
  return <MyReportScreen />;
}
