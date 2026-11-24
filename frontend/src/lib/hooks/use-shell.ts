"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { UserRole } from "@/types";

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
    const emp = myData?.employee;
    const isLinked = Boolean(
      emp?.fingerprintId || (emp as any)?.ramsUsername || (emp as any)?.fingerprintStatus === "active"
    );
    const syncStatus = {
      scannerOnline: true,
      lastSync: (myData as any)?.lastSync || "10:00",
      openComplaints: 0,
      linked: isLinked,
      syncError: false,
    };
    return {
      ...employeeQuery,
      data: myData ? syncStatus : undefined,
    } as any;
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
