"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { UserRole } from "@/types";

export function useShellStatus() {
  return useQuery({ queryKey: ["shell", "status"], queryFn: api.shell.status });
}

export function useNotifications(panel: UserRole, enabled: boolean) {
  return useQuery({
    queryKey: ["shell", "notifications", panel],
    queryFn: api.shell.notifications,
    enabled,
  });
}
