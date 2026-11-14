import type { Metadata } from "next";
import { t } from "@/lib/i18n";
import { ComplaintsScreen } from "@/features/admin-c/complaints-screen";

export const metadata: Metadata = {
  title: t("nav.complaints"),
  description: t("qa.pageDescription", { page: t("nav.complaints") }),
};

export default function Page() {
  return <ComplaintsScreen />;
}
