"use client";

import * as React from "react";
import Link from "next/link";
import type { UserRole } from "@/types";
import { Icon } from "./ic-icons";
import "./istiak-chat.css";

export interface CreatedTask {
  title: string;
  assignee?: { name: string; department?: string };
  /** "YYYY-MM-DDTHH:MM" in business time, or empty when there is no deadline. */
  dueLocal: string;
  minutes: number;
}

function duration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h && m) return `${h}h ${m}m`;
  return h ? `${h} ${h === 1 ? "hour" : "hours"}` : `${m} min`;
}

/** "Tomorrow, 6:00 PM", "Today, 3:00 PM" or "Dec 9, 6:00 PM". */
export function deadlineLabel(dueLocal: string, now = new Date()): string {
  if (!dueLocal) return "No deadline";
  const [day, time = "18:00"] = dueLocal.split("T");
  const [y, mo, d] = day.split("-").map(Number);
  const date = new Date(y, (mo ?? 1) - 1, d ?? 1);
  if (Number.isNaN(date.getTime())) return "No deadline";
  const [hh, mm] = time.split(":").map(Number);
  const clock = new Date(2000, 0, 1, hh || 0, mm || 0).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diff = Math.round((date.getTime() - start.getTime()) / 86_400_000);
  const label =
    diff === 0
      ? "Today"
      : diff === 1
        ? "Tomorrow"
        : date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return `${label}, ${clock}`;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-[11.5px] font-semibold uppercase tracking-[.6px] text-[#8ba0c2]">{label}</span>
      <span className="flex items-center gap-2 text-sm font-semibold">{children}</span>
    </div>
  );
}

/** Shown in the chat when a task was created: everything on it comes from the saved draft. */
export function TaskCreatedCard({ task, role }: { task: CreatedTask; role: UserRole }) {
  const name = task.assignee?.name ?? "You";
  const first = name.split(/\s+/)[0];
  const mine = role === "employee" || !task.assignee;
  const href = role === "admin" ? "/admin/tasks/" : "/me/tasks/";
  return (
    <div className="ic-glass flex w-full flex-col gap-4 rounded-[18px] border-[#7fc0ee]/20 px-5 py-[18px]">
      <div className="flex items-center gap-3.5">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-[#7fc0ee]/30 bg-[radial-gradient(circle_at_30%_25%,rgba(127,192,238,.35),rgba(0,98,204,.25))] text-[#b9ddf7]">
          <Icon name="task" size={22} />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-[11.5px] font-semibold uppercase tracking-[1.2px] text-[#7fc0ee]">Task created</span>
          <span className="truncate text-[17px] font-semibold">{task.title}</span>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-4 rounded-xl border border-[#b9ddf7]/[0.08] bg-[#071631]/45 px-4 py-3.5 sm:grid-cols-4">
        <Field label="Assignee">
          <span
            aria-hidden="true"
            className="flex size-7 shrink-0 items-center justify-center rounded-full border border-[#7fc0ee]/35 bg-gradient-to-b from-[#15305a] to-[#0d2246] text-[10px] font-semibold"
          >
            {name.charAt(0).toUpperCase()}
          </span>
          <span className="flex min-w-0 flex-col leading-tight">
            <span className="truncate">{name}</span>
            {task.assignee?.department && (
              <span className="truncate text-[11.5px] font-medium text-[#8ba0c2]">{task.assignee.department}</span>
            )}
          </span>
        </Field>
        <Field label="Deadline">
          <Icon name="calendar" size={16} className="shrink-0 text-[#7fc0ee]" />
          {deadlineLabel(task.dueLocal)}
        </Field>
        <Field label="Duration">
          <Icon name="timer" size={16} className="shrink-0 text-[#7fc0ee]" />
          {duration(task.minutes)}
        </Field>
        <Field label="Created by">You</Field>
      </div>
      <div className="flex flex-wrap items-center gap-2.5">
        <span className="ic-pill ic-pill-neutral">
          <Icon name="pause" size={12} />
          {mine ? "Inactive · ready for you to start" : `Inactive · waiting for ${first} to start`}
        </span>
        <span className="flex-1" />
        <Link href={href} className="ic-btn ic-btn-primary !text-white">
          {mine ? "Start working" : "Open task"}
        </Link>
      </div>
    </div>
  );
}
