"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { UserRole } from "@/types";

/** Mock usernames that open each panel (see lib/api/mock/mock-adapter.ts). */
const panelUsername: Record<UserRole, string> = {
  admin: "sadia.karim",
  employee: "rahim.uddin",
};

/**
 * Signed-in user for a panel.
 *
 * PHASE 1 ONLY: there is no login screen yet, so when nobody is signed in (or the
 * signed-in mock user belongs to the other panel) this signs in the panel's mock
 * user. Phase 2 replaces that fallback with a route guard that redirects to /login.
 */
export function useSessionUser(panel: UserRole) {
  return useQuery({
    queryKey: ["auth", "me", panel],
    queryFn: async () => {
      const user = await api.auth.me();
      return user?.role === panel ? user : api.auth.login(panelUsername[panel], "");
    },
  });
}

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

/** Signs out and drops every cached query so the next user starts clean. */
export function useLogout(onDone: () => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: api.auth.logout,
    onSuccess: () => {
      queryClient.clear();
      onDone();
    },
  });
}
