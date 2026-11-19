import type { Metadata } from "next";
import { t } from "@/lib/i18n";
import { SettingsRedirect } from "@/features/admin-c/settings/settings-redirect";

export const metadata: Metadata = {
  title: t("nav.settings"),
  description: t("qa.pageDescription", { page: t("nav.settings") }),
};

/** Static export: no server redirects. The client sends /admin/settings/(#section) to its page. */
export default function Page() {
  return <SettingsRedirect />;
}
