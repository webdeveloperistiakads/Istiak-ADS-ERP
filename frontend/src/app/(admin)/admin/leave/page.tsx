import type { Metadata } from "next";
import { t } from "@/lib/i18n";
import { LeaveScreen } from "@/features/work/leave-screen";

export const metadata: Metadata = {
  title: t("nav.leave"),
  description: t("qa.pageDescription", { page: t("nav.leave") }),
};

export default function Page() {
  return <LeaveScreen />;
}
