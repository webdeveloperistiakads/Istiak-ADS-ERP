import type { Metadata } from "next";
import { MyLeaderboardsScreen } from "@/features/me/leaderboards-screen";
import { t } from "@/lib/i18n";

export const metadata: Metadata = {
  title: t("nav.leaderboards"),
  description: t("qa.pageDescription", { page: t("nav.leaderboards") }),
};

export default function Page() {
  return <MyLeaderboardsScreen />;
}
