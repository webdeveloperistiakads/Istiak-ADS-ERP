import type { Metadata } from "next";
import { DashboardScreen } from "@/features/dashboard/dashboard-screen";
import { t } from "@/lib/i18n";

export const metadata: Metadata = {
  title: t("nav.dashboard"),
  description: t("qa.pageDescription", { page: t("nav.dashboard") }),
};

export default function AdminDashboardPage() {
  return <DashboardScreen />;
}
