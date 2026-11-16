"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { TaskInput } from "@/lib/api/phase8-types";
import type { TaskStatus } from "@/types";

export type TaskAction =
  | { kind: "create"; input: TaskInput }
  | { kind: "reschedule"; id: string; due: string }
  | { kind: "status"; id: string; status: TaskStatus };

export function useTaskAction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (action: TaskAction) => {
      if (action.kind === "create") return api.tasks.create(action.input);
      if (action.kind === "reschedule") return api.tasks.reschedule(action.id, action.due);
      return api.tasks.setStatus(action.id, action.status);
    },
    onSuccess: async () => {
      await Promise.all(
        ["my-data", "work", "dashboard", "shell", "kpi"].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      );
    },
  });
}
