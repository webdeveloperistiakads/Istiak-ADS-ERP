import type { QueryClient } from "@tanstack/react-query";

/**
 * Phase 8 actions touch several screens at once (calendars, dashboards,
 * salary, reports, leaderboards), so they refresh every data query together.
 * The session query is left alone.
 */
const dataKeys = [
  "my-data",
  "work",
  "dashboard",
  "shell",
  "kpi",
  "admin-c",
  "salary",
  "people",
  "leave",
  "calendar",
  "meetings",
  "breaks",
  "reports",
  "complaints",
  "productivity",
  "security",
] as const;

export function refreshData(client: QueryClient) {
  return Promise.all(dataKeys.map((key) => client.invalidateQueries({ queryKey: [key] })));
}
