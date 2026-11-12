"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/client";

export function useCompanySettings() {
  return useQuery({
    queryKey: ["settings"],
    queryFn: api.settings.get,
  });
}
