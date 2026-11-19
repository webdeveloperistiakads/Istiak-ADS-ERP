import type { Metadata } from "next";
import { t } from "@/lib/i18n";
import { LatePolicySettingsPage } from "@/features/admin-c/settings/form-pages";

export const metadata: Metadata = {
  title: t("adminC.latePolicy") + " · " + t("nav.settings"),
  description: t("qa.pageDescription", { page: t("adminC.latePolicy") }),
};

export default function Page() {
  return <LatePolicySettingsPage />;
}
