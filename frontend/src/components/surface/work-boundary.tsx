"use client";

import type { WorkData } from "@/lib/api/work-types";
import type { CompanySettings, Department, Employee } from "@/types";
import { usePeople } from "@/lib/hooks/use-people";
import { QueryState } from "@/components/surface/query-state";
import { useWork } from "@/lib/hooks/use-work";
import { useCompanySettings } from "@/lib/hooks/use-company-settings";

export interface WorkView {
  data: WorkData;
  employees: Employee[];
  departments: Department[];
  settings: CompanySettings;
}

export function WorkBoundary({ children }: { children: (view: WorkView) => React.ReactNode }) {
  const people = usePeople();
  const work = useWork();
  const settings = useCompanySettings();
  if (people.error || work.error || settings.error)
    return (
      <QueryState
        error={people.error || work.error || settings.error}
        retry={() => {
          people.retry();
          void work.refetch();
          void settings.refetch();
        }}
      />
    );
  if (people.loading || !work.data || !settings.data) return <QueryState />;
  return children({
    data: work.data,
    employees: people.employees.data!,
    departments: people.departments.data!,
    settings: settings.data,
  });
}
