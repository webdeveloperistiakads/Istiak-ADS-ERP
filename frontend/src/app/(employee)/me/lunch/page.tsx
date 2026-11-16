import type { Metadata } from "next";
import { LunchScreen } from "@/features/me/lunch-screen";
import { t } from "@/lib/i18n";

export const metadata: Metadata = {
  title: t("nav.lunchZone"),
  description: t("qa.pageDescription", { page: t("nav.lunchZone") }),
};

export default function Page() {
  return <LunchScreen />;
}
