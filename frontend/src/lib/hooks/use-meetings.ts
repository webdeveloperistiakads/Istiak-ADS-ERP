"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { DateRange, MeetingInput } from "@/lib/api/phase8-types";
import { useSession } from "@/lib/auth/session";
import { refreshData } from "./invalidate";

/** The signed-in employee's own meetings in a date range. */
export function useMyMeetings(range: DateRange) {
  const session = useSession();
  return useQuery({
    queryKey: ["meetings", "mine", session.data?.username, range.from, range.to],
    queryFn: () => api.meetings.mine(range),
  });
}

export function useSaveMeeting() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: MeetingInput) => api.meetings.save(input),
    onSuccess: () => refreshData(client),
  });
}
