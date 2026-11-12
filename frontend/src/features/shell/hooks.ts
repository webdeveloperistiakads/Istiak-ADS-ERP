"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { UserRole } from "@/types";

export function useShellStatus(panel?: UserRole) {
  return useQuery({
    queryKey: ["shell", "status"],
    queryFn: api.shell.status,
    enabled: panel !== "employee",
  });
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
