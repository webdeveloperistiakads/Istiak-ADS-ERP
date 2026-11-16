import type { WorkTask } from "@/lib/api/work-types";

/** Due dates determine the section, without rewriting original deadlines. */
export function ownTaskSections(tasks: WorkTask[], date: string) {
  const open = tasks.filter((task) => task.status !== "done");
  const byDate = (a: WorkTask, b: WorkTask) => a.due.localeCompare(b.due) || a.id.localeCompare(b.id);
  return {
    today: open.filter((task) => task.due <= date).sort(byDate),
    upcoming: open.filter((task) => task.due > date).sort(byDate),
    done: tasks
      .filter((task) => task.status === "done")
      .sort((a, b) => (b.completed ?? b.due).localeCompare(a.completed ?? a.due)),
  };
}
