import type { Metadata } from "next";
import { t } from "@/lib/i18n";
import { OvertimeScreen } from "@/features/work/overtime-screen";

export const metadata: Metadata = {
  title: t("nav.overtime"),
  description: t("qa.pageDescription", { page: t("nav.overtime") }),
};

export default function Page() {
  return <OvertimeScreen />;
}
