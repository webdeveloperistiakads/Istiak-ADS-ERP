"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api/client";
import { ApiError } from "@/lib/api/types";
import { authRoutes, destinationFor } from "@/lib/auth/guard";
import { t } from "@/lib/i18n";
import type { SessionUser } from "@/types";

const sessionKey = ["auth", "me"] as const;

/** The signed-in user, or null. Every guard and shell reads this one query. */
export function useSession() {
  return useQuery({ queryKey: sessionKey, queryFn: api.auth.me, staleTime: Infinity });
}

/**
 * Wraps one sign-in step: on success the session is updated and the browser
 * moves to wherever that user belongs next (next step or their dashboard).
 */
function useAuthStep<Input>(mutationFn: (input: Input) => Promise<SessionUser>) {
  const queryClient = useQueryClient();
  const router = useRouter();
  return useMutation({
    mutationFn,
    onSuccess: (user) => {
      queryClient.setQueryData(sessionKey, user);
      router.replace(destinationFor(user));
    },
  });
}

export function useLogin() {
  const queryClient = useQueryClient();
  const router = useRouter();
  return useMutation({
    mutationFn: (input: { username: string; password: string; remember: boolean }) =>
      api.auth.login(input.username, input.password, input.remember),
    onSuccess: (user) => {
      // A new sign-in must never see the previous user's cached data.
      queryClient.clear();
      queryClient.setQueryData(sessionKey, user);
      // push (not replace) so Back returns from the next step to the login form.
      router.push(destinationFor(user));
    },
  });
}

export const useChangePassword = () => useAuthStep(api.auth.changePassword);
export const useConfirmTwoFactor = () => useAuthStep(api.auth.confirmTwoFactor);
export const useFinishOnboarding = () => useAuthStep<void>(api.auth.finishOnboarding);
export const useVerifyCode = () =>
  useAuthStep((input: { code: string; trustDevice: boolean }) =>
    api.auth.verifyCode(input.code, input.trustDevice),
  );

export function useTwoFactorSetup() {
  return useQuery({ queryKey: ["auth", "two-factor-setup"], queryFn: api.auth.twoFactorSetup });
}

export function useBackupCodes() {
  // Shown once: never kept after the screen is left.
  return useQuery({ queryKey: ["auth", "backup-codes"], queryFn: api.auth.backupCodes, gcTime: 0 });
}

export function useRequestPasswordReset() {
  return useMutation({ mutationFn: api.auth.requestPasswordReset });
}

/** Signs out, drops every cached query and returns to the login form. */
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

/** Turns an API failure into the sentence shown under the field. */
export function authErrorMessage(error: unknown, kind: "login" | "verify" | "setup"): string | null {
  if (!error) return null;
  if (!(error instanceof ApiError)) return t("auth.genericError");
  if (error.code === "locked") {
    const minutes = error.details.lockedMinutes ?? 15;
    return minutes === 1 ? t("auth.lockedOne") : t("auth.locked", { minutes });
  }
  const left = error.details.attemptsLeft;
  if (error.code === "invalid_credentials" && left !== undefined) {
    return left === 1 ? t("auth.login.invalidOne") : t("auth.login.invalid", { count: left });
  }
  if (error.code === "invalid_code") {
    if (kind === "setup" || left === undefined) return t("auth.setup.invalid");
    return left === 1 ? t("auth.verify.invalidOne") : t("auth.verify.invalid", { count: left });
  }
  return t("auth.genericError");
}

export const isLockedError = (error: unknown) => error instanceof ApiError && error.code === "locked";
