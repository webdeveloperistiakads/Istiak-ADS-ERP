import type { Metadata } from "next";
import { t } from "@/lib/i18n";
import { EmployeesScreen } from "@/features/employees/employees-screen";

export const metadata: Metadata = {
  title: t("nav.employees"),
  description: t("qa.pageDescription", { page: t("nav.employees") }),
};

export default function Page() {
  return <EmployeesScreen />;
}
