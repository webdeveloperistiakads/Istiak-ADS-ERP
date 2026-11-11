"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { EmployeeInput } from "./schemas";

export function usePeople() {
  const employees = useQuery({ queryKey: ["people", "employees"], queryFn: api.employees.list });
  const departments = useQuery({ queryKey: ["people", "departments"], queryFn: api.departments.list });
  const roles = useQuery({ queryKey: ["people", "roles"], queryFn: api.roles.list });
  return { employees, departments, roles, loading: employees.isPending || departments.isPending || roles.isPending,
    error: employees.error || departments.error || roles.error,
    retry: () => { void employees.refetch(); void departments.refetch(); void roles.refetch(); },
  };
}

export function useDashboard() {
  return useQuery({ queryKey: ["dashboard"], queryFn: api.dashboard.get });
}

export function useSaveEmployee() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ value, editingId }: { value: EmployeeInput; editingId?: string }) => api.employees.save(value, editingId),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ["people"] }),
        client.invalidateQueries({ queryKey: ["dashboard"] }),
        client.invalidateQueries({ queryKey: ["auth", "me"] }),
      ]);
    },
  });
}
