import type { Metadata } from "next";
import { TwoFactorSetup } from "@/features/auth/two-factor-setup";
import { t } from "@/lib/i18n";

export const metadata: Metadata = {
  title: t("auth.setup.title"),
  description: t("qa.pageDescription", { page: t("auth.setup.title") }),
};

export default function Page() {
  return <TwoFactorSetup />;
}
