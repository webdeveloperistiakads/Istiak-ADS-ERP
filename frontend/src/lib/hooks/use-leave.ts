"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { CalendarQuery, LeaveInput } from "@/lib/api/phase8-types";
import { useSession } from "@/lib/auth/session";
import { refreshData } from "./invalidate";

/** The signed-in employee's own leave requests. */
export function useMyLeave() {
  const session = useSession();
  return useQuery({
    queryKey: ["leave", "mine", session.data?.username],
    queryFn: api.leave.mine,
  });
}

/** Admin: everyone's leave requests. */
export function useLeaveRequests() {
  const session = useSession();
  return useQuery({
    queryKey: ["leave", "admin", session.data?.username],
    queryFn: () => api.leave.list(),
  });
}

export function useApplyLeave() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: LeaveInput) => api.leave.apply(input),
    onSuccess: () => refreshData(client),
  });
}

export function useLeaveDecision() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; status: "approved" | "rejected"; reason?: string }) =>
      api.leave.decide(input.id, { status: input.status, reason: input.reason }),
    onSuccess: () => refreshData(client),
  });
}

/** Admin: one page of the employee-by-day attendance calendar. */
export function useAttendanceCalendar(month: string, query: CalendarQuery) {
  const session = useSession();
  return useQuery({
    queryKey: ["calendar", "admin", session.data?.username, month, query],
    queryFn: () => api.calendar.list(month, query),
    placeholderData: (previous) => previous,
  });
}
