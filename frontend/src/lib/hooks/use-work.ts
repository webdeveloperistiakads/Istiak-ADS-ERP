"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { WorkCommand } from "@/lib/api/work-types";

export function useWork() {
  return useQuery({
    queryKey: ["work"],
    queryFn: api.work.get,
  });
}

export function useWorkCommand() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (command: WorkCommand) => api.work.execute(command),
    onSuccess: async (data) => {
      client.setQueryData(["work"], data);
      await Promise.all([
        client.invalidateQueries({ queryKey: ["shell"] }),
        client.invalidateQueries({ queryKey: ["dashboard"] }),
        client.invalidateQueries({ queryKey: ["my-data"] }),
        client.invalidateQueries({ queryKey: ["admin-c"] }),
        client.invalidateQueries({ queryKey: ["salary"] }),
      ]);
    },
  });
}
