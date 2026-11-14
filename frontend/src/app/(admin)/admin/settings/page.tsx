import type { Metadata } from "next";
import { t } from "@/lib/i18n";
import { SettingsScreen } from "@/features/admin-c/settings-screen";

export const metadata: Metadata = {
  title: t("nav.settings"),
  description: t("qa.pageDescription", { page: t("nav.settings") }),
};

export default function Page() {
  return <SettingsScreen />;
}
