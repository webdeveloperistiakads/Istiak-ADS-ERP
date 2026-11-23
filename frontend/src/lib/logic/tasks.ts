import type { WorkTask } from "@/lib/api/work-types";

/** Due dates determine the section, without rewriting original deadlines. */
export function ownTaskSections(tasks: WorkTask[], date: string) {
  const pendingActivation = tasks.filter((t) => t.status === "pending_activation");
  const notStarted = tasks.filter((t) => t.status === "not_started");
  const declined = tasks.filter((t) => t.status === "declined");
  const done = tasks
    .filter((task) => task.status === "done")
    .sort((a, b) => (b.completed ?? b.due ?? "").localeCompare(a.completed ?? a.due ?? ""));

  const active = tasks.filter(
    (t) =>
      t.status !== "done" &&
      t.status !== "declined" &&
      t.status !== "pending_activation" &&
      t.status !== "not_started",
  );
  const byDate = (a: WorkTask, b: WorkTask) =>
    (a.due ?? "").localeCompare(b.due ?? "") || a.id.localeCompare(b.id);

  return {
    pendingActivation,
    notStarted,
    declined,
    today: active.filter((task) => (task.due ?? "") <= date).sort(byDate),
    upcoming: active.filter((task) => (task.due ?? "") > date).sort(byDate),
    done,
  };
}
