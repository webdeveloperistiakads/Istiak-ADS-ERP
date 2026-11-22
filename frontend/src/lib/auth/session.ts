"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api/client";

import { authRoutes } from "@/lib/auth/guard";

export const sessionKey = ["auth", "me"] as const;

/** The signed-in user, or null. Every guard and shell reads this one query. */
export function useSession() {
  return useQuery({ queryKey: sessionKey, queryFn: api.auth.me, staleTime: Infinity });
}

/** False when the server has Google Authenticator turned off (TWO_FACTOR_ENABLED=false). */
export function useTwoFactorEnabled(): boolean {
  return useSession().data?.twoFactorEnabled !== false;
}

export function useLogout() {
  const queryClient = useQueryClient();
  const router = useRouter();
  return useMutation({
    mutationFn: api.auth.logout,
    onSuccess: () => {
      queryClient.clear();
      queryClient.setQueryData(sessionKey, null);
      router.replace(authRoutes.login);
    },
  });
}
