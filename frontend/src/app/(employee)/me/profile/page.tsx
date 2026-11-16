import type { Metadata } from "next";
import { MyProfileScreen } from "@/features/me/profile-screen";
import { t } from "@/lib/i18n";

export const metadata: Metadata = {
  title: t("nav.myProfile"),
  description: t("qa.pageDescription", { page: t("nav.myProfile") }),
};

export default function Page() {
  return <MyProfileScreen />;
}
