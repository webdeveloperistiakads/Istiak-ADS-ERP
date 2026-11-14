import type { Metadata } from "next";
import { t } from "@/lib/i18n";
import { SalaryScreen } from "@/features/admin-c/salary-screen";

export const metadata: Metadata = {
  title: t("nav.salary"),
  description: t("qa.pageDescription", { page: t("nav.salary") }),
};

export default function Page() {
  return <SalaryScreen />;
}
