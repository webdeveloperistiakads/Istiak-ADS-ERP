"use client";

import { Clock, Columns3, List } from "lucide-react";
import { useState } from "react";
import { PageHeader } from "@/components/shell/app-shell";
import { Badge, StatusBadge } from "@/components/surface/badge";
import { EmptyState } from "@/components/surface/empty-state";
import { CardHeader, GlassCard } from "@/components/surface/glass-card";
import { SegmentedControl } from "@/components/surface/segmented-control";
import { Select } from "@/components/surface/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { statuses } from "@/features/work/logic";
import type { MyData } from "@/lib/api/me-types";
import type { WorkTask } from "@/lib/api/work-types";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { TaskStatus } from "@/types";
import { useMyCommand } from "./hooks";
import { sortOpenTasks, taskGroups } from "./logic";
import { currentMoment, dueLabels, MyBoundary, taskBarTone } from "./shared";

type TaskTab = "open" | "done" | "all";
type TaskView = "list" | "kanban";

const statusText: Record<TaskStatus, string> = {
  pending: "text-white",
  in_progress: "border-warning/50 text-warning-text",
  done: "border-success/50 text-success-text",
  blocked: "border-danger/50 text-danger-text",
};

export function MyTasksScreen() {
  return <MyBoundary>{(data) => <Tasks data={data} />}</MyBoundary>;
}

function Tasks({ data }: { data: MyData }) {
  const now = currentMoment();
  const [tab, setTab] = useState<TaskTab>("open");
  const [view, setView] = useState<TaskView>("list");
  const command = useMyCommand();

  const groups = taskGroups(data.tasks, now.month);
  const dueToday = groups.open.filter((task) => task.due === now.date).length;
  const visible = {
    open: sortOpenTasks(groups.open, now.date),
    done: groups.done,
    all: [...sortOpenTasks(groups.open, now.date), ...data.tasks.filter((task) => task.status === "done")],
  }[tab];

  const subtitle = [
    t("me.tasks.openCount", { count: groups.open.length }),
    t("me.tasks.dueTodayCount", { count: dueToday }),
    data.earlyTaskRule &&
      t("me.tasks.earlyRule", {
        hours: data.earlyTaskRule.hours,
        points: data.earlyTaskRule.points,
      }),
  ]
    .filter(Boolean)
    .join(" · ");

  const statusSelect = (task: WorkTask, className?: string) => (
    <Select
      aria-label={`${t("work.status")} · ${task.title}`}
      className={cn("font-semibold", statusText[task.status], className)}
      value={task.status}
      disabled={command.isPending}
      onChange={(status) =>
        command.mutate({ kind: "taskStatus", id: task.id, status: status as TaskStatus })
      }
      options={statuses.map((status) => ({ value: status, label: t(`status.task.${status}`) }))}
    />
  );

  return (
    <>
      <PageHeader
        breadcrumb={t("nav.me")}
        title={t("me.tasks.title")}
        subtitle={subtitle}
        actions={
          <SegmentedControl
            aria-label={t("work.view")}
            value={view}
            onChange={setView}
            options={[
              {
                value: "list",
                label: (
                  <span className="flex items-center gap-2">
                    <List className="size-4" />
                    {t("me.tasks.list")}
                  </span>
                ),
              },
              {
                value: "kanban",
                label: (
                  <span className="flex items-center gap-2">
                    <Columns3 className="size-4" />
                    {t("work.kanban")}
                  </span>
                ),
              },
            ]}
          />
        }
      />

      <Tabs value={tab} onValueChange={(value) => setTab(value as TaskTab)}>
        <TabsList aria-label={t("me.tasks.filter")}>
          <TabsTrigger value="open">
            {t("status.complaint.open")}
            <Badge dot={false} className="h-5 px-2">
              {groups.open.length}
            </Badge>
          </TabsTrigger>
          <TabsTrigger value="done">
            {t("me.tasks.doneThisMonth")}
            <Badge dot={false} className="h-5 px-2">
              {groups.done.length}
            </Badge>
          </TabsTrigger>
          <TabsTrigger value="all">{t("people.all")}</TabsTrigger>
        </TabsList>
      </Tabs>

      {command.error && (
        <p role="alert" className="text-danger-text">
          {command.error.message}
        </p>
      )}

      {visible.length === 0 && (
        <GlassCard>
          <EmptyState icon={<List />} title={t("me.tasks.empty")} />
        </GlassCard>
      )}

      {view === "list" ? (
        <ul className="flex flex-col gap-3">
          {visible.map((task) => {
            const labels = dueLabels(task, now.date, now.time, true);
            return (
              <li key={task.id}>
                <GlassCard
                  padding="sm"
                  className="flex flex-col gap-4 lg:flex-row lg:items-center lg:gap-6"
                >
                  <div className="flex min-w-0 flex-1 items-stretch gap-4">
                    <span
                      aria-hidden
                      className={cn("w-1.5 shrink-0 rounded-full", taskBarTone[task.status])}
                    />
                    <div className="min-w-0">
                      <p className="text-[15px] font-semibold text-white">{task.title}</p>
                      <p className="type-label mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                        <Badge dot={false} className="h-[22px] rounded-md px-2 text-[11px]">
                          {task.client}
                        </Badge>
                        {task.assignedBy && (
                          <span>{t("me.tasks.assignedBy", { name: task.assignedBy })}</span>
                        )}
                        {task.note && <span>· {task.note}</span>}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-4 lg:contents">
                    <div className="lg:w-44">
                      <p className="type-label text-xs">{labels.due}</p>
                      <p
                        className={cn(
                          "tabular mt-1 flex items-center gap-1.5 text-sm font-semibold",
                          labels.tone,
                        )}
                      >
                        <Clock className="size-4" />
                        {labels.left}
                      </p>
                    </div>
                    {statusSelect(task, "w-40 lg:w-48")}
                  </div>
                </GlassCard>
              </li>
            );
          })}
        </ul>
      ) : (
        // No design for this view: same look as the admin Kanban board.
        <div className="grid items-start gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {statuses.map((status) => {
            const column = visible.filter((task) => task.status === status);
            return (
              <GlassCard key={status} padding="sm" className="min-w-0">
                <CardHeader
                  title={<StatusBadge kind="task" status={status} />}
                  action={<span className="type-label">{column.length}</span>}
                />
                <div className="flex max-h-[620px] flex-col gap-3 overflow-y-auto">
                  {column.map((task) => {
                    const labels = dueLabels(task, now.date, now.time, true);
                    return (
                      <GlassCard key={task.id} padding="sm">
                        <div className="flex items-center justify-between gap-2">
                          <Badge dot={false} className="max-w-32 truncate text-[10px]">
                            {task.client}
                          </Badge>
                          <span className="text-xs text-muted">{t(`work.${task.priority}`)}</span>
                        </div>
                        <p className="mt-3 font-semibold text-white">{task.title}</p>
                        <p className="type-label mt-1 text-xs">{labels.due}</p>
                        <p className={cn("tabular mb-3 mt-1 text-xs font-semibold", labels.tone)}>
                          {labels.left}
                        </p>
                        {statusSelect(task)}
                      </GlassCard>
                    );
                  })}
                  {column.length === 0 && (
                    <p className="type-label py-4 text-center text-xs">{t("me.tasks.emptyColumn")}</p>
                  )}
                </div>
              </GlassCard>
            );
          })}
        </div>
      )}
    </>
  );
}
