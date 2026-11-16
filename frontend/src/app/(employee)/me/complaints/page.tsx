import type { Metadata } from "next";
import { MyComplaintsScreen } from "@/features/me/complaints-screen";
import { t } from "@/lib/i18n";

export const metadata: Metadata = {
  title: t("nav.complaintZone"),
  description: t("qa.pageDescription", { page: t("nav.complaintZone") }),
};

export default function Page() {
  return <MyComplaintsScreen />;
}
