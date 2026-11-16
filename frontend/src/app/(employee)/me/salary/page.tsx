import type { Metadata } from "next";
import { MySalaryScreen } from "@/features/me/salary-screen";
import { t } from "@/lib/i18n";

export const metadata: Metadata = {
  title: t("nav.mySalary"),
  description: t("qa.pageDescription", { page: t("nav.mySalary") }),
};

export default function Page() {
  return <MySalaryScreen />;
}
