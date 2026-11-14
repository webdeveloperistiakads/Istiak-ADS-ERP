import type { Metadata } from "next";
import { MyPointsScreen } from "@/features/me/points-screen";
import { t } from "@/lib/i18n";

export const metadata: Metadata = {
  title: t("nav.myPoints"),
  description: t("qa.pageDescription", { page: t("nav.myPoints") }),
};

export default function Page() {
  return <MyPointsScreen />;
}
