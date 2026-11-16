"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { MyCommand } from "@/lib/api/me-types";
import type { ComplaintQuery } from "@/lib/api/phase8-types";
import { useSession } from "@/lib/auth/session";
import type { ComplaintResolution, ComplaintValidity } from "@/types";
import { refreshData } from "./invalidate";

/** Every company complaint, sanitized for the signed-in employee. */
export function usePublicComplaints(query: ComplaintQuery) {
  const session = useSession();
  return useQuery({
    queryKey: ["complaints", "public", session.data?.username, query],
    queryFn: () => api.complaints.listPublic(query),
    placeholderData: (previous) => previous,
  });
}

/** Accounts that can be @-tagged. */
export function useMentionAccounts() {
  const session = useSession();
  return useQuery({
    queryKey: ["complaints", "accounts", session.data?.username],
    queryFn: api.complaints.mentionAccounts,
  });
}

/** Save a draft or send a complaint; lists everywhere refresh afterwards. */
export function useComplaintCommand() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (command: Extract<MyCommand, { kind: "saveComplaintDraft" | "sendComplaint" }>) =>
      api.me.execute(command),
    onSuccess: () => refreshData(client),
  });
}

/** Admin only: set progress and validity. */
export function useComplaintStatus() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; resolution: ComplaintResolution; validity: ComplaintValidity }) =>
      api.complaints.setStatus(input.id, { resolution: input.resolution, validity: input.validity }),
    onSuccess: () => refreshData(client),
  });
}
