import type { Metadata } from "next";
import { MyAttendanceScreen } from "@/features/me/attendance-screen";
import { t } from "@/lib/i18n";

export const metadata: Metadata = {
  title: t("nav.attendanceOvertime"),
  description: t("qa.pageDescription", { page: t("nav.attendanceOvertime") }),
};

export default function Page() {
  return <MyAttendanceScreen />;
}
