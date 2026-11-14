"use client";
import { WorkBoundary, type WorkView } from "@/components/surface/work-boundary";
import { QueryState } from "@/components/surface/query-state";
import type { AdminData } from "@/lib/api/admin-c-types";
import { useAdmin } from "./hooks";

export interface AdminView extends WorkView {
  admin: AdminData;
}

export function AdminBoundary({ children }: { children: (view: AdminView) => React.ReactNode }) {
  const admin = useAdmin();
  if (admin.error)
    return (
      <QueryState
        error={admin.error}
        retry={() => {
          void admin.refetch();
        }}
      />
    );
  if (!admin.data) return <QueryState />;
  return (
    <WorkBoundary>
      {(view) =>
        children({
          ...view,
          admin: admin.data!,
        })
      }
    </WorkBoundary>
  );
}
