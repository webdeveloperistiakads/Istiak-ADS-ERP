"use client";
import type { WorkData } from "@/lib/api/work-types";
import type { Department, Employee } from "@/types";
import { usePeople } from "@/features/employees/hooks";
import { QueryState } from "@/features/employees/query-state";
import { useWork } from "./hooks";

export interface WorkView {
  data: WorkData; employees: Employee[]; departments: Department[]
}

export function WorkBoundary({ children }: {
  children: (view: WorkView) => React.ReactNode
}) {
  const people = usePeople();
  const work = useWork();
  if (people.error || work.error)
    return <QueryState error={people.error || work.error} retry={() => {
      people.retry();
      void work.refetch();
    }} />;
  if (people.loading || !work.data)
    return <QueryState />;
  return children({
    data: work.data,
    employees: people.employees.data!,
    departments: people.departments.data!
  });
}
