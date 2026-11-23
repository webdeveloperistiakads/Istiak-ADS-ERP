import type { Metadata } from "next";
import { t } from "@/lib/i18n";
import { StellarSettingsPage } from "@/features/admin-c/settings/stellar-page";

export const metadata: Metadata = {
  title: t("adminC.stellar") + " · " + t("nav.settings"),
  description: t("qa.pageDescription", { page: t("adminC.stellar") }),
};

export default function Page() {
  return <StellarSettingsPage />;
}
