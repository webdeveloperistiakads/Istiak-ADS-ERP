import type { Metadata } from "next";
import { t } from "@/lib/i18n";
import { PointsScreen } from "@/features/work/points-screen";

export const metadata: Metadata = {
  title: t("nav.points"),
  description: t("qa.pageDescription", { page: t("nav.points") }),
};

export default function Page() {
  return <PointsScreen />;
}
