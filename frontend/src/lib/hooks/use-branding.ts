"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import type { Branding } from "@/lib/api/admin-c-types";
import { api } from "@/lib/api/client";
import { useSession } from "@/lib/auth/session";

export const brandingKey = ["branding"] as const;

/** Company logo/name for signed-in screens; null logo = the built-in Istiak Ads logo. */
export function useBranding() {
  const session = useSession();
  return useQuery({
    queryKey: brandingKey,
    queryFn: api.branding.get,
    enabled: session.data?.authStep === "done",
    staleTime: 5 * 60_000,
    retry: false,
  });
}

/** After an upload/removal: every logo on screen (sidebar, top bar, tab icon) switches at once. */
export function useSetBranding() {
  const client = useQueryClient();
  return (branding: Branding) => client.setQueryData(brandingKey, branding);
}

/** Keeps the browser tab icon in step with the uploaded logo. */
export function useBrandingFavicon() {
  const { data } = useBranding();
  const href = data?.logoUrl ?? null;
  useEffect(() => {
    if (typeof document === "undefined") return;
    let link = document.querySelector<HTMLLinkElement>("link[data-company-icon]");
    if (!href) {
      link?.remove();
      return;
    }
    if (!link) {
      link = document.createElement("link");
      link.rel = "icon";
      link.dataset.companyIcon = "";
      document.head.appendChild(link);
    }
    link.href = href;
  }, [href]);
}
