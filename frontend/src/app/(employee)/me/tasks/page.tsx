import type { Metadata } from "next";
import { MyTasksScreen } from "@/features/me/tasks-screen";
import { t } from "@/lib/i18n";

export const metadata: Metadata = {
  title: t("nav.myTasks"),
  description: t("qa.pageDescription", { page: t("nav.myTasks") }),
};

export default function Page() {
  return <MyTasksScreen />;
}
