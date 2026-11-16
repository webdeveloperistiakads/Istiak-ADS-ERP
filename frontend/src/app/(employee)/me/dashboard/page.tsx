import type { Metadata } from "next";
import { MyDashboardScreen } from "@/features/me/dashboard-screen";
import { t } from "@/lib/i18n";

export const metadata: Metadata = {
  title: t("nav.myDashboard"),
  description: t("qa.pageDescription", { page: t("nav.myDashboard") }),
};

export default function Page() {
  return <MyDashboardScreen />;
}
