"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { DailyDraftInput, PeriodDraftInput, ReportQuery } from "@/lib/api/phase8-types";
import { useSession } from "@/lib/auth/session";
import { refreshData } from "./invalidate";

/** The signed-in employee's report for one day (saved, submitted or auto-filled). */
export function useDailyDraft(date: string) {
  const session = useSession();
  return useQuery({
    queryKey: ["reports", "draft", session.data?.username, date],
    queryFn: () => api.reports.dailyDraft(date),
  });
}

export function useMyReports(query: ReportQuery, enabled = true) {
  const session = useSession();
  return useQuery({
    queryKey: ["reports", "mine", session.data?.username, query],
    queryFn: () => api.reports.mine(query),
    enabled,
  });
}

/** Admin: everyone's submitted reports. */
export function useAllReports(query: ReportQuery, enabled = true) {
  const session = useSession();
  return useQuery({
    queryKey: ["reports", "admin", session.data?.username, query],
    queryFn: () => api.reports.list(query),
    enabled,
  });
}

export function useSaveDailyDraft() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: DailyDraftInput) => api.reports.saveDailyDraft(input),
    onSuccess: () => refreshData(client),
  });
}

/** Saves the lists, then locks the report. */
export function useSubmitDaily() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: DailyDraftInput) => {
      const draft = await api.reports.saveDailyDraft(input);
      return api.reports.submitDaily(draft.id);
    },
    onSuccess: () => refreshData(client),
  });
}

export function usePeriodActions() {
  const client = useQueryClient();
  const generate = useMutation({
    mutationFn: api.reports.generatePeriod,
    onSuccess: () => refreshData(client),
  });
  const save = useMutation({
    mutationFn: ({ id, input }: { id: string; input: PeriodDraftInput }) =>
      api.reports.savePeriodDraft(id, input),
    onSuccess: () => refreshData(client),
  });
  const submit = useMutation({ mutationFn: api.reports.submitPeriod, onSuccess: () => refreshData(client) });
  return { generate, save, submit };
}
