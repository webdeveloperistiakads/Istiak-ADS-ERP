"use client";

import { usePathname, useRouter } from "next/navigation";
import * as React from "react";
import { resolveRedirect } from "@/lib/auth/guard";
import { t } from "@/lib/i18n";
import { useSession } from "./hooks";

/**
 * Renders its children only when the current user may see the current page;
 * otherwise redirects (rules and tests: lib/auth/guard.ts).
 * Client-side convenience, not security.
 */
export function RouteGuard({ children }: { children?: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { data: user, isPending } = useSession();
  const redirect = isPending ? null : resolveRedirect(user ?? null, pathname);

  React.useEffect(() => {
    if (redirect) router.replace(redirect);
  }, [redirect, router]);

  if (isPending || redirect) {
    return (
      <div role="status" aria-busy className="flex min-h-dvh items-center justify-center">
        <span className="size-8 animate-spin rounded-full border-2 border-white/15 border-t-sky" />
        <span className="sr-only">{t("auth.loading")}</span>
      </div>
    );
  }
  return children;
}
