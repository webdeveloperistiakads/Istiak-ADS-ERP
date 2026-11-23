import type { Metadata } from "next";
import { t } from "@/lib/i18n";
import { CompanySettingsPage } from "@/features/admin-c/settings/form-pages";

export const metadata: Metadata = {
  title: t("adminC.company") + " · " + t("nav.settings"),
  description: t("qa.pageDescription", { page: t("adminC.company") }),
};

export default function Page() {
  return <CompanySettingsPage />;
}
