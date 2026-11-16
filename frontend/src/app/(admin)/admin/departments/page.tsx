import type { Metadata } from "next";
import { t } from "@/lib/i18n";
import { CatalogScreen } from "@/features/employees/catalog-screen";

export const metadata: Metadata = {
  title: t("nav.departments"),
  description: t("qa.pageDescription", { page: t("nav.departments") }),
};

export default function Page() {
  return <CatalogScreen kind="departments" />;
}
