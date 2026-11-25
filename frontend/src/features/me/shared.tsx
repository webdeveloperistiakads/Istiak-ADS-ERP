"use client";

import * as React from "react";
import { QueryState } from "@/components/surface/query-state";
import type { MyData } from "@/lib/api/me-types";
import type { WorkTask } from "@/lib/api/work-types";
import { nowTime, today } from "@/lib/clock";
import { formatDuration, formatShortDate, formatTime, parseDate, toDateString } from "@/lib/format";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { DateString, MonthString, TaskStatus } from "@/types";
import { useMyData } from "./hooks";
import { dueState } from "./logic";

/** Loads the signed-in employee's data, then renders the screen. */
export function MyBoundary({ children }: { children: (data: MyData) => React.ReactNode }) {
  const query = useMyData();
  if (query.error) return <QueryState error={query.error} retry={() => void query.refetch()} />;
  if (!query.data) return <QueryState />;
  return children(query.data);
}

/** Today and the current time, from the app clock. */
export function currentMoment() {
  const date = toDateString(today());
  return { date, month: date.slice(0, 7), time: nowTime() };
}

/** "November" or "Nov" for a `YYYY-MM` month. */
export function monthName(month: MonthString, length: "long" | "short" = "long"): string {
  return new Intl.DateTimeFormat("en-US", { month: length }).format(parseDate(month + "-01"));
}

/** "Tuesday, 10 November 2026". */
export function formatLongDate(date: DateString): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).formatToParts(parseDate(date));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("weekday")}, ${get("day")} ${get("month")} ${get("year")}`;
}

/** "Sadia Karim" → "Sadia K." */
export function shortName(fullName: string): string {
  const words = fullName.trim().split(/\s+/);
  return words.length > 1 ? `${words[0]} ${words[words.length - 1][0]}.` : fullName;
}

/** "Today" for today, otherwise "Mon 9 Nov". */
export function relativeDay(date: DateString, todayDate: DateString): string {
  return date === todayDate ? t("common.today") : formatShortDate(date);
}

export const taskBarTone: Record<TaskStatus, string> = {
  pending: "bg-muted/60",
  in_progress: "bg-warning",
  done: "bg-success",
  blocked: "bg-danger",
  pending_activation: "bg-violet/60",
  not_started: "bg-muted/60",
  declined: "bg-danger/40",
};

const leftTones = {
  danger: "text-danger-text",
  warning: "text-warning-text",
  success: "text-success-text",
  plain: "text-white",
};

/**
 * Deadline wording for one task.
 * `precise` adds hours to "1d 6h left" when the task has a deadline time.
 */
export function dueLabels(task: WorkTask, todayDate: DateString, now: string, precise = false) {
  if (!task.due) {
    return {
      due: "No due date",
      left: task.estimatedLabel ? `Est. ${task.estimatedLabel}` : "Not started",
      tone: leftTones.plain,
    };
  }
  const state = dueState(task, todayDate, now);
  const time = task.dueTime ? formatTime(task.dueTime) : "";
  const due =
    task.due === todayDate
      ? t("me.tasks.dueToday", { time }).trim()
      : time
        ? t("me.tasks.dueDateTime", { date: formatShortDate(task.due), time })
        : t("me.tasks.dueDate", { date: formatShortDate(task.due) });

  if (state.kind === "done") {
    return {
      due,
      left: t(state.early ? "me.tasks.doneEarly" : "status.task.done"),
      tone: leftTones.success,
    };
  }
  if (state.kind === "overdue") {
    return {
      due,
      left: t(state.days === 1 ? "me.tasks.overdueOne" : "me.tasks.overdueMany", {
        count: state.days,
      }),
      tone: leftTones.danger,
    };
  }
  if (state.days === 0) {
    return {
      due,
      left: t("me.tasks.left", { time: formatDuration(state.minutes) }),
      tone: leftTones.danger,
    };
  }
  if (precise && task.dueTime) {
    const days = Math.floor(state.minutes / (24 * 60));
    const hours = Math.floor((state.minutes % (24 * 60)) / 60);
    return {
      due,
      left: t("me.tasks.left", { time: `${days}d ${hours}h` }),
      tone: state.days === 1 ? leftTones.warning : leftTones.plain,
    };
  }
  return {
    due,
    left: t(state.days === 1 ? "me.tasks.dayLeft" : "me.tasks.daysLeft", { count: state.days }),
    tone: state.days === 1 ? leftTones.warning : leftTones.plain,
  };
}

/** A figure with a smaller unit after it: "9:52 AM", "1h 38m", "4h 30m". */
export function SplitValue({
  value,
  className,
  smallClassName,
}: {
  /** Two words; the second is drawn smaller. */
  value: string;
  className?: string;
  smallClassName?: string;
}) {
  const [main, ...rest] = value.split(" ");
  return (
    <span className={cn("tabular font-bold tracking-tight text-white", className)}>
      {main}
      {rest.length > 0 && (
        <span className={cn("ml-1.5 text-[0.55em] font-semibold", smallClassName)}>{rest.join(" ")}</span>
      )}
    </span>
  );
}

/** One "label … amount" line of a salary summary. */
export function MoneyRow({
  label,
  value,
  tone = "plain",
}: {
  label: React.ReactNode;
  value: string;
  tone?: "plain" | "success" | "danger" | "warning";
}) {
  const tones = {
    plain: "text-white",
    success: "text-success-text",
    danger: "text-danger-text",
    warning: "text-warning-text",
  };
  return (
    <div className="flex items-center justify-between gap-4 border-b border-line-soft py-3 text-sm">
      <span className="text-body">{label}</span>
      <span className={cn("tabular font-semibold", tones[tone])}>{value}</span>
    </div>
  );
}

/** Rank movement: "▲ 2", "▼ 1" or "—". */
export function rankChange(rank: number, previousRank?: number) {
  const moved = previousRank ? previousRank - rank : 0;
  return {
    moved,
    arrow: moved > 0 ? "▲" : moved < 0 ? "▼" : "",
    tone: moved > 0 ? "text-success-text" : moved < 0 ? "text-danger-text" : "text-muted",
  };
}
