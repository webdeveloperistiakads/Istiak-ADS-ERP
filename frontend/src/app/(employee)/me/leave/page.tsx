import type { Metadata } from "next";
import { MyLeaveScreen } from "@/features/me/leave-screen";
import { t } from "@/lib/i18n";

export const metadata: Metadata = {
  title: t("nav.myLeave"),
  description: t("qa.pageDescription", { page: t("nav.myLeave") }),
};

export default function Page() {
  return <MyLeaveScreen />;
}
