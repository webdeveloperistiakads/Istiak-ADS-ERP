"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/client";

export function useDashboard() {
  return useQuery({ queryKey: ["dashboard"], queryFn: api.dashboard.get });
}
