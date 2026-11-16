import type { Metadata } from "next";
import { t } from "@/lib/i18n";
import { TasksScreen } from "@/features/work/tasks-screen";

export const metadata: Metadata = {
  title: t("nav.tasks"),
  description: t("qa.pageDescription", { page: t("nav.tasks") }),
};

export default function Page() {
  return <TasksScreen />;
}
