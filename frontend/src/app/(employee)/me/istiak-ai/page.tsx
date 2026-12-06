import type { Metadata } from "next";
import { IrisScreen } from "@/features/iris/iris-screen";
import { t } from "@/lib/i18n";

export const metadata: Metadata = {
  title: t("nav.iris"),
  description: t("iris.description"),
};

export default function Page() {
  return <IrisScreen role="employee" />;
}
