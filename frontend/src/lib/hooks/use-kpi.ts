"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { useSession } from "@/lib/auth/session";

export function useKpiCandidates(admin: boolean, viewerId: string) {
  const session = useSession();
  return useQuery({
    queryKey: ["kpi", admin ? "admin" : "mine", session.data?.username ?? viewerId],
    enabled: session.data?.authStep === "done",
    queryFn: () => (admin ? api.kpi.candidates() : api.kpi.mine()),
  });
}

export function useKpiDecision() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; status: "approved" | "rejected"; reason?: string }) =>
      api.kpi.decide(input.id, input),
    onSuccess: async () => {
      await Promise.all(
        ["kpi", "work", "my-data", "dashboard", "admin-c", "shell", "salary"].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      );
    },
  });
}
