"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { AdminCommand } from "@/lib/api/admin-c-types";

export function useAdmin() {
  return useQuery({
    queryKey: ["admin-c"],
    queryFn: api.admin.get,
  });
}

export function useAdminCommand() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (command: AdminCommand) => api.admin.execute(command),
    onSuccess: async (data) => {
      client.setQueryData(["admin-c"], data);
      const {
        name,
        timezone,
        currency,
        officeStart,
        officeEnd,
        pointValue,
        latesPerDeduction,
        salaryDayDivisor,
        graceMinutes,
      } = data.settings;
      client.setQueryData(["settings"], {
        name,
        timezone,
        currency,
        officeStart,
        officeEnd,
        pointValue,
        latesPerDeduction,
        salaryDayDivisor,
        graceMinutes,
      });
      await Promise.all([
        client.invalidateQueries({ queryKey: ["my-data"] }),
        client.invalidateQueries({
          queryKey: ["people"],
        }),
        client.invalidateQueries({
          queryKey: ["work"],
        }),
        client.invalidateQueries({
          queryKey: ["dashboard"],
        }),
        client.invalidateQueries({
          queryKey: ["shell"],
        }),
      ]);
    },
  });
}
