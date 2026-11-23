import * as React from "react";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { AttendanceStatus, ComplaintStatus, TaskStatus } from "@/types";

export type BadgeTone = "neutral" | "success" | "warning" | "danger" | "info" | "violet";

// Status colors are always a tinted fill + the lighter text shade (≥ 4.5:1 on glass).
const tones: Record<BadgeTone, string> = {
  neutral: "border-white/20 bg-white/10 text-white [--dot:var(--color-muted)]",
  success: "border-success/40 bg-success/15 text-success-text [--dot:var(--color-success)]",
  warning: "border-warning/40 bg-warning/15 text-warning-text [--dot:var(--color-warning)]",
  danger: "border-danger/40 bg-danger/15 text-danger-text [--dot:var(--color-danger)]",
  info: "border-sky/40 bg-sky/15 text-sky-text [--dot:var(--color-sky)]",
  violet: "border-violet/40 bg-violet/15 text-violet-text [--dot:var(--color-violet)]",
};

interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  /** Leading status dot (on by default). */
  dot?: boolean;
}

export function Badge({ tone = "neutral", dot = true, className, children, ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 text-xs font-semibold",
        tones[tone],
        className,
      )}
      {...props}
    >
      {dot && <span aria-hidden className="size-1.5 rounded-full bg-(--dot)" />}
      {children}
    </span>
  );
}

const taskTones: Record<TaskStatus, BadgeTone> = {
  pending: "neutral",
  in_progress: "warning",
  done: "success",
  blocked: "danger",
  pending_activation: "violet",
  not_started: "neutral",
  declined: "danger",
};
const complaintTones: Record<ComplaintStatus, BadgeTone> = {
  review: "warning",
  resolved: "success",
  unsolved: "danger",
};
const attendanceTones: Record<AttendanceStatus, BadgeTone> = {
  on_time: "success",
  late: "warning",
  absent: "danger",
  leave: "violet",
};

type StatusBadgeProps =
  | { kind: "task"; status: TaskStatus }
  | { kind: "complaint"; status: ComplaintStatus }
  | { kind: "attendance"; status: AttendanceStatus };

/** `<StatusBadge kind="task" status="in_progress" />` */
export function StatusBadge(props: StatusBadgeProps & { className?: string }) {
  if (props.kind === "task") {
    return (
      <Badge tone={taskTones[props.status]} className={props.className}>
        {t(`status.task.${props.status}`)}
      </Badge>
    );
  }
  if (props.kind === "complaint") {
    return (
      <Badge tone={complaintTones[props.status]} className={props.className}>
        {t(`status.complaint.${props.status}`)}
      </Badge>
    );
  }
  return (
    <Badge tone={attendanceTones[props.status]} className={props.className}>
      {t(`status.attendance.${props.status}`)}
    </Badge>
  );
}

/** Signed KPI points: green for +, red for −, with a true minus sign. */
export function PointsBadge({ points, className }: { points: number; className?: string }) {
  const positive = points >= 0;
  return (
    <Badge
      tone={positive ? "success" : "danger"}
      dot={false}
      className={cn("tabular h-7 min-w-11 justify-center px-3 text-[13px] font-bold", className)}
    >
      {positive ? "+" : "−"}
      {Math.abs(points)}
    </Badge>
  );
}
