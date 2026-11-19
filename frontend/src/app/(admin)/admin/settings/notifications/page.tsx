import type { Metadata } from "next";
import { t } from "@/lib/i18n";
import { NotificationsSettingsPage } from "@/features/admin-c/settings/form-pages";

export const metadata: Metadata = {
  title: t("adminC.notifications") + " · " + t("nav.settings"),
  description: t("qa.pageDescription", { page: t("adminC.notifications") }),
};

export default function Page() {
  return <NotificationsSettingsPage />;
}
