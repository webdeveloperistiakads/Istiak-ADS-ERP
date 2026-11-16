import type { Metadata } from "next";
import { t } from "@/lib/i18n";
import { Suspense } from "react";
import { SalaryBreakdown } from "@/features/admin-c/salary-breakdown";
import { QueryState } from "@/features/employees/query-state";

export const metadata: Metadata = {
  title: t("nav.salary"),
  description: t("qa.pageDescription", { page: t("nav.salary") }),
};

export default function Page() {
  return (
    <Suspense fallback={<QueryState />}>
      <SalaryBreakdown />
    </Suspense>
  );
}
