"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { MyCommand } from "@/lib/api/me-types";

const myDataKey = ["my-data"] as const;

/** The signed-in employee's own data: the only data the employee panel reads. */
export function useMyData() {
  return useQuery({ queryKey: myDataKey, queryFn: api.me.get });
}

export function useMyCommand() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (command: MyCommand) => api.me.execute(command),
    onSuccess: (result) => {
      client.setQueryData(myDataKey, result.data);
    },
  });
}
