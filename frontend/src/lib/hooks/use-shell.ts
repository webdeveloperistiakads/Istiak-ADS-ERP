"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { ShellStatus, UserRole } from "@/types";

type EmployeeShellStatus = ShellStatus & { linked?: boolean; syncError?: boolean };

export function useShellStatus(panel?: UserRole) {
  const adminQuery = useQuery({
    queryKey: ["shell", "status"],
    queryFn: api.shell.status,
    enabled: panel !== "employee",
  });

  const employeeQuery = useQuery({
    queryKey: ["my-data"],
    queryFn: api.me.get,
    enabled: panel === "employee",
  });

  if (panel === "employee") {
    const myData = employeeQuery.data;
    // The employee data carries no sync time, so none is shown (never a made-up one).
    const status: EmployeeShellStatus | undefined = myData && {
      scannerOnline: true,
      lastSync: "",
      openComplaints: 0,
      linked: Boolean(myData.employee.fingerprintId),
      syncError: false,
    };
    return { data: status };
  }

  return adminQuery;
}

export function useNotifications(panel: UserRole, enabled: boolean) {
  return useQuery({
    queryKey: ["shell", "notifications", panel],
    queryFn: api.shell.notifications,
    enabled,
  });
}

/** "Mark all read" in the notifications dropdown. */
export function useMarkNotificationsRead(panel: UserRole) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: api.shell.markNotificationsRead,
    onSuccess: (items) => {
      client.setQueryData(["shell", "notifications", panel], items);
    },
  });
}
