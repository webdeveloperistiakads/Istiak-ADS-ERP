import type { Metadata } from "next";
import { WelcomeNotice } from "@/features/auth/welcome-notice";
import { t } from "@/lib/i18n";

export const metadata: Metadata = {
  title: t("auth.welcome.submit"),
  description: t("qa.pageDescription", { page: t("auth.welcome.submit") }),
};

export default function Page() {
  return <WelcomeNotice />;
}
