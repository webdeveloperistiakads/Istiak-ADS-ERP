import { Suspense } from "react";
import { SalaryBreakdown } from "@/features/admin-c/salary-breakdown";
import { QueryState } from "@/features/employees/query-state";

export default function Page() {
  return (
    <Suspense fallback={<QueryState />}>
      <SalaryBreakdown />
    </Suspense>
  );
}
