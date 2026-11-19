import type { Metadata } from "next";
import { t } from "@/lib/i18n";
import { OfficeHoursSettingsPage } from "@/features/admin-c/settings/form-pages";

export const metadata: Metadata = {
  title: t("adminC.officeHours") + " · " + t("nav.settings"),
  description: t("qa.pageDescription", { page: t("adminC.officeHours") }),
};

export default function Page() {
  return <OfficeHoursSettingsPage />;
}
