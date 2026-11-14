"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api } from "@/lib/api/client";
import type { DateRange } from "@/lib/api/phase8-types";
import { useSession } from "@/lib/auth/session";
import { liveInstant } from "@/lib/clock";
import { refreshData } from "./invalidate";

/** How often a running break is re-read, so an admin "End break" unlocks the employee. */
const POLL_MS = 15_000;

/** The signed-in employee's running break, or null. */
export function useActiveBreak() {
  const session = useSession();
  const user = session.data;
  return useQuery({
    queryKey: ["breaks", "active", user?.username],
    queryFn: api.breaks.active,
    enabled: user?.role === "employee" && user.authStep === "done",
    refetchInterval: POLL_MS,
    refetchOnWindowFocus: true,
  });
}

export function useMyBreaks(range: DateRange) {
  const session = useSession();
  return useQuery({
    queryKey: ["breaks", "mine", session.data?.username, range.from, range.to],
    queryFn: () => api.breaks.mine(range),
  });
}

/** Admin: everyone who is on a break right now. */
export function useActiveBreaks() {
  const session = useSession();
  return useQuery({
    queryKey: ["breaks", "admin-active", session.data?.username],
    queryFn: api.breaks.listActive,
    refetchInterval: POLL_MS,
  });
}

/** Admin: everyone's breaks in a date range. */
export function useAllBreaks(range: DateRange) {
  const session = useSession();
  return useQuery({
    queryKey: ["breaks", "admin", session.data?.username, range.from, range.to],
    queryFn: () => api.breaks.list(range),
    refetchInterval: POLL_MS,
  });
}

export function useStartBreak() {
  const client = useQueryClient();
  return useMutation({ mutationFn: api.breaks.start, onSuccess: () => refreshData(client) });
}

export function useStopBreak() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.breaks.stop(id),
    onSuccess: () => refreshData(client),
  });
}

export function useEndBreak() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; reason: string }) => api.breaks.end(input.id, { reason: input.reason }),
    onSuccess: () => refreshData(client),
  });
}

/** The live clock, refreshed every second while `running` is true. */
export function useLiveNow(running: boolean): string {
  const [now, setNow] = useState(liveInstant);
  useEffect(() => {
    if (!running) return;
    const tick = () => setNow(liveInstant());
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [running]);
  return now;
}
