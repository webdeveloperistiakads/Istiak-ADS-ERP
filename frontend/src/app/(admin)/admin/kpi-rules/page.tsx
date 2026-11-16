import type { Metadata } from "next";
import { t } from "@/lib/i18n";
import { RulesScreen } from "@/features/work/rules-screen";

export const metadata: Metadata = {
  title: t("nav.kpiRules"),
  description: t("qa.pageDescription", { page: t("nav.kpiRules") }),
};

export default function Page() {
  return <RulesScreen />;
}
