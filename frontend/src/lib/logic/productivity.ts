import type {
  DailyReportV2,
  ProductivityInputs,
  ProductivityScore,
  ReportItem,
} from "@/lib/api/phase8-types";
import type { WorkTask } from "@/lib/api/work-types";

const nonnegative = (n: number) => (Number.isFinite(n) ? Math.max(0, n) : 0);
const unit = (n: number) => Math.min(1, nonnegative(n));
const normalized = (text: string) => text.trim().toLowerCase().replace(/\s+/g, " ");

/** Canonical task references count once; equivalent free text counts once. */
export function reportItemCounts(report: DailyReportV2 | undefined, tasks: WorkTask[]) {
  if (!report || report.status !== "submitted") return { doneCount: 0, upcomingCount: 0 };
  const completed = tasks.filter(
    (task) =>
      task.employeeId === report.employeeId && task.completed === report.date && task.status === "done",
  );
  const taskIds = new Set(completed.map((task) => task.id));
  const taskTexts = new Set(
    completed.flatMap((task) => [normalized(task.title), normalized(`${task.title} — ${task.client}`)]),
  );
  const free = new Set<string>();
  for (const item of report.done) {
    if (item.taskId && taskIds.has(item.taskId)) continue;
    const text = normalized(item.text);
    if (text && !taskTexts.has(text)) free.add(text);
  }
  const distinctItems = (items: ReportItem[]) => {
    const references = items.filter((item) => item.taskId && item.text.trim());
    const referenceTexts = new Set(references.map((item) => normalized(item.text)));
    const freeText = items
      .filter((item) => !item.taskId && item.text.trim())
      .map((item) => normalized(item.text));
    return (
      new Set(references.map((item) => item.taskId)).size +
      new Set(freeText.filter((text) => !referenceTexts.has(text))).size
    );
  };
  return { doneCount: taskIds.size + free.size, upcomingCount: distinctItems(report.upcoming) };
}

/** Transparent heuristic v1; no points, money or period-summary text inputs. */
export function scoreDay(input: ProductivityInputs) {
  const S = nonnegative(input.scheduledSeconds);
  const W = nonnegative(input.workingSeconds);
  const B = nonnegative(input.breakSeconds);
  const M = Math.min(nonnegative(input.meetingSeconds), W);
  const O = Math.min(nonnegative(input.approvedOvertimeSeconds), 10800, W);
  const reportQuality = input.reportSubmitted
    ? 0.5 + 0.3 * unit(input.doneCount / 5) + 0.2 * unit(input.upcomingCount / 3)
    : 0;
  const components = {
    reportQuality: unit(reportQuality),
    workCoverage: S > 0 ? unit(Math.max(W - O, 0) / S) : 0,
    breakEfficiency: W + B > 0 ? unit(W / (W + B)) : 0,
    overtimeContribution: unit(O / 10800),
    meetingBalance: M === 0 ? 0.5 : unit(M / 1800) * unit((0.4 * W) / M),
  };
  const evidence = input.reportSubmitted || W > 0 || B > 0 || M > 0;
  const value = Math.round(
    40 * components.reportQuality +
      30 * components.workCoverage +
      15 * components.breakEfficiency +
      10 * components.overtimeContribution +
      5 * components.meetingBalance,
  );
  return { score: S <= 0 ? null : evidence ? Math.min(100, Math.max(0, value)) : 0, components };
}

export function scorePeriod(
  employeeId: string,
  range: { from: string; to: string },
  inputs: ProductivityInputs[],
): ProductivityScore {
  const eligible = inputs.filter(
    (input) => Number.isFinite(input.scheduledSeconds) && input.scheduledSeconds > 0,
  );
  const scores = eligible.map(scoreDay);
  const components: Record<string, number> = {};
  for (const result of scores)
    for (const [key, value] of Object.entries(result.components)) {
      components[key] = (components[key] ?? 0) + value / eligible.length;
    }
  return {
    employeeId,
    ...range,
    inputs: eligible,
    formulaVersion: "v1",
    provisional: false,
    eligibleDays: eligible.length,
    components,
    score: eligible.length
      ? Math.round(scores.reduce((sum, result) => sum + result.score!, 0) / eligible.length)
      : null,
    coverage: eligible.length
      ? eligible.filter((input) => input.reportSubmitted).length / eligible.length
      : 0,
  };
}

export function competitionRanks<
  T extends { score: number | null; employee: { id: string; fullName: string } },
>(rows: T[]) {
  const sorted = [...rows].sort(
    (a, b) =>
      (b.score ?? -1) - (a.score ?? -1) ||
      a.employee.fullName.localeCompare(b.employee.fullName) ||
      a.employee.id.localeCompare(b.employee.id),
  );
  let rank = 0;
  return sorted.map((row, index) => {
    if (index === 0 || row.score !== sorted[index - 1].score) rank = index + 1;
    return { ...row, rank: row.score === null ? null : rank };
  });
}
