import type { Metadata } from "next";
import { t } from "@/lib/i18n";
import { AttendanceScreen } from "@/features/work/attendance-screen";

export const metadata: Metadata = {
  title: t("nav.attendance"),
  description: t("qa.pageDescription", { page: t("nav.attendance") }),
};

export default function Page() {
  return <AttendanceScreen />;
}
