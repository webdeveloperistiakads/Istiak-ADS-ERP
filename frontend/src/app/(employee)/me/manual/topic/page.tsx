import type { Metadata } from "next";
import { Suspense } from "react";
import { ManualTopicScreen } from "@/features/manual/manual-screen";
import { t } from "@/lib/i18n";

export const metadata: Metadata = {
  title: t("nav.manual"),
  description: t("qa.pageDescription", { page: t("nav.manual") }),
};

export default function Page() {
  return (
    <Suspense>
      <ManualTopicScreen panel="employee" />
    </Suspense>
  );
}
