import { Suspense } from "react";
import { EmployeeEditor } from "@/features/employees/employee-form";
import { QueryState } from "@/features/employees/query-state";

export default function Page() {
  return (
    <Suspense fallback={<QueryState />}>
      <EmployeeEditor editing />
    </Suspense>
  );
}
