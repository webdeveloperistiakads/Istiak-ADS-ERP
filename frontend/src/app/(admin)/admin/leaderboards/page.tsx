import type { Metadata } from "next";
import { t } from "@/lib/i18n";
import { LeaderboardsScreen } from "@/features/work/leaderboards-screen";

export const metadata: Metadata = {
  title: t("nav.leaderboards"),
  description: t("qa.pageDescription", { page: t("nav.leaderboards") }),
};

export default function Page() {
  return <LeaderboardsScreen />;
}
