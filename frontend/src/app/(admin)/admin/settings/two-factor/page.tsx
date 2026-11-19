import type { Metadata } from "next";
import { t } from "@/lib/i18n";
import { TwoFactorSettingsPage } from "@/features/admin-c/settings/two-factor-page";

export const metadata: Metadata = {
  title: t("adminC.twoFactor") + " · " + t("nav.settings"),
  description: t("qa.pageDescription", { page: t("adminC.twoFactor") }),
};

export default function Page() {
  return <TwoFactorSettingsPage />;
}
