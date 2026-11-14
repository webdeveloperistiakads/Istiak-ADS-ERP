import type { Metadata } from "next";
import { t } from "@/lib/i18n";
import { Suspense } from "react";
import { EmployeeEditor } from "@/features/employees/employee-form";
import { QueryState } from "@/features/employees/query-state";

export const metadata: Metadata = {
  title: t("employeeForm.create"),
  description: t("qa.pageDescription", { page: t("employeeForm.create") }),
};

export default function Page() {
  return (
    <Suspense fallback={<QueryState />}>
      <EmployeeEditor />
    </Suspense>
  );
}
