import type { Metadata } from "next";
import { t } from "@/lib/i18n";
import { PointsSalarySettingsPage } from "@/features/admin-c/settings/form-pages";

export const metadata: Metadata = {
  title: t("adminC.pointsSalary") + " · " + t("nav.settings"),
  description: t("qa.pageDescription", { page: t("adminC.pointsSalary") }),
};

export default function Page() {
  return <PointsSalarySettingsPage />;
}
