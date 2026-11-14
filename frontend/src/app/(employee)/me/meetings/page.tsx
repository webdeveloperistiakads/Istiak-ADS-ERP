import type { Metadata } from "next";
import { MeetingsScreen } from "@/features/me/meetings-screen";
import { t } from "@/lib/i18n";

export const metadata: Metadata = {
  title: t("nav.meetingZone"),
  description: t("qa.pageDescription", { page: t("nav.meetingZone") }),
};

export default function Page() {
  return <MeetingsScreen />;
}
