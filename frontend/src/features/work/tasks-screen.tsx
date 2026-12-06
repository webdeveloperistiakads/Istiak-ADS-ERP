"use client";

import { formatShortDate } from "@/lib/format";
import * as React from "react";
import { useState } from "react";

import { Search, Sparkles, XCircle } from "lucide-react";
import { PageHeader } from "@/components/shell/app-shell";
import { GlassCard, CardHeader } from "@/components/surface/glass-card";
import { DataTable } from "@/components/surface/data-table";
import { StatusBadge, Badge } from "@/components/surface/badge";
import { SegmentedControl } from "@/components/surface/segmented-control";
import { Select } from "@/components/surface/select";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n";
import { todayDate } from "@/lib/clock";
import { addDays } from "@/lib/format";
import { WorkBoundary } from "./boundary";
import { adminTaskCounts, filterTasks, adminKanbanStatuses } from "./logic";
import { Person } from "@/components/surface/person";
import { CheckField } from "@/components/surface/check-field";
import { DeclineDialog } from "@/features/me/decline-dialog";
import { useTaskAction } from "@/lib/hooks/use-tasks";
import type { WorkTask } from "@/lib/api/work-types";

function TaskCountdown({ dueAt, overdue }: { dueAt?: string | null; overdue?: boolean }) {
  const [now, setNow] = useState(() => Date.now());

  React.useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  if (!dueAt) return null;

  const target = new Date(dueAt).getTime();
  const diffMs = target - now;

  if (diffMs <= 0 || overdue) {
    const pastMinutes = Math.floor(Math.abs(diffMs) / (60 * 1000));
    const h = Math.floor(pastMinutes / 60);
    const m = pastMinutes % 60;
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-danger/40 bg-danger/15 px-2 py-0.5 text-[11px] font-semibold text-danger-text">
        Overdue {h > 0 ? `${h}h ` : ""}{m}m
      </span>
    );
  }

  const remainingMinutes = Math.floor(diffMs / (60 * 1000));
  const h = Math.floor(remainingMinutes / 60);
  const m = remainingMinutes % 60;
  return (
    <span className="inline-flex items-center gap-1 rounded-md border border-warning/40 bg-warning/15 px-2 py-0.5 text-[11px] font-semibold text-warning-text">
      ⏱ {h > 0 ? `${h}h ` : ""}{m}m left
    </span>
  );
}

export function TasksScreen() {
  const [view, setView] = useState("kanban");
  const [decliningTask, setDecliningTask] = useState<WorkTask | null>(null);
  const action = useTaskAction();
  const [filters, setFilters] = useState({
    search: "",
    employeeId: "all",
    departmentId: "all",
    due: "all",
    overdue: false,
  });

  return (
    <WorkBoundary>
      {({ data, employees, departments }) => {
        const today = todayDate();
        const rows = filterTasks(data.tasks, employees, filters, today);
        const counts = adminTaskCounts(rows);
        const employeeOptions = [
          {
            value: "all",
            label: t("people.all"),
          },
          ...employees.map((e) => ({
            value: e.id,
            label: e.fullName,
          })),
        ];

        return (
          <>
            <PageHeader
              breadcrumb={t("work.breadcrumb")}
              title={t("nav.tasks")}
              subtitle={t("work.taskSummary", {
                count: data.tasks.filter((r) => r.status !== "done" && r.status !== "declined").length,
                overdue: data.tasks.filter(
                  (r) => r.status === "in_progress" && r.due && r.due < today,
                ).length,
                due: data.tasks.filter(
                  (r) =>
                    r.status !== "done" &&
                    r.status !== "declined" &&
                    r.due &&
                    r.due >= today &&
                    r.due <= addDays(today, 3),
                ).length,
              })}
              actions={
                <SegmentedControl
                  aria-label={t("work.view")}
                  value={view}
                  onChange={setView}
                  options={[
                    {
                      value: "kanban",
                      label: t("work.kanban"),
                    },
                    {
                      value: "table",
                      label: t("work.table"),
                    },
                  ]}
                />
              }
            />

            <GlassCard surface="tint" className="flex flex-wrap items-center gap-3">
              <Input
                className="min-w-48 flex-1"
                icon={<Search />}
                aria-label={t("work.search")}
                placeholder={t("work.search")}
                value={filters.search}
                onChange={(e) =>
                  setFilters({
                    ...filters,
                    search: e.target.value,
                  })
                }
              />
              <Select
                className="w-full sm:w-44"
                aria-label={t("work.assignee")}
                value={filters.employeeId}
                onChange={(employeeId) =>
                  setFilters({
                    ...filters,
                    employeeId,
                  })
                }
                options={employeeOptions}
              />
              <Select
                className="w-full sm:w-48"
                aria-label={t("people.department")}
                value={filters.departmentId}
                onChange={(departmentId) =>
                  setFilters({
                    ...filters,
                    departmentId,
                  })
                }
                options={[
                  {
                    value: "all",
                    label: t("people.allDepartments"),
                  },
                  ...departments.map((d) => ({
                    value: d.id,
                    label: d.name,
                  })),
                ]}
              />
              <Select
                className="w-full sm:w-40"
                aria-label={t("work.due")}
                value={filters.due}
                onChange={(due) =>
                  setFilters({
                    ...filters,
                    due,
                  })
                }
                options={[
                  {
                    value: "all",
                    label: t("people.all"),
                  },
                  {
                    value: "today",
                    label: t("common.today"),
                  },
                  {
                    value: "week",
                    label: t("work.thisWeek"),
                  },
                ]}
              />
              <CheckField
                id="overdue"
                label={t("work.overdue")}
                checked={filters.overdue}
                onChange={(overdue) =>
                  setFilters({
                    ...filters,
                    overdue,
                  })
                }
              />
            </GlassCard>

            {view === "kanban" ? (
              <div className="grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
                {adminKanbanStatuses.map((status) => (
                  <GlassCard key={status} padding="sm" className="min-w-0">
                    <CardHeader
                      title={<StatusBadge kind="task" status={status} />}
                      action={<span className="type-label">{counts[status] ?? 0}</span>}
                    />
                    <div className="flex max-h-[620px] flex-col gap-3 overflow-y-auto">
                      {rows
                        .filter((r) => r.status === status)
                        .map((task) => (
                          <GlassCard key={task.id} padding="sm">
                            <div className="flex items-center justify-between gap-1.5 flex-wrap">
                              {task.client ? (
                                <Badge dot={false} className="max-w-28 truncate text-[10px]">
                                  {task.client}
                                </Badge>
                              ) : null}
                              {task.source === "iris" && (
                                <Badge tone="violet" className="gap-1 text-[10px]">
                                  <Sparkles className="size-2.5" /> Istiak AI
                                </Badge>
                              )}
                              <span className="text-[11px] text-muted">{t(`work.${task.priority}`)}</span>
                            </div>

                            <p className="mt-2.5 font-semibold text-white text-xs">{task.title}</p>
                            <div className="my-2">
                              <Person employee={employees.find((e) => e.id === task.employeeId)} />
                            </div>

                            {task.status === "in_progress" ? (
                              <div className="mb-2">
                                <TaskCountdown
                                  dueAt={task.dueAt}
                                  overdue={Boolean(task.overdue || (task.due && task.due < today))}
                                />
                              </div>
                            ) : task.estimatedLabel ? (
                              <p className="type-label mb-2 text-[11px]">
                                Estimated: {task.estimatedLabel}
                              </p>
                            ) : task.due ? (
                              <p className="type-label mb-2 text-[11px]">{formatShortDate(task.due)}</p>
                            ) : null}

                            {task.status === "declined" ? (
                              <div className="mt-2 rounded-md bg-white/5 p-2 text-[11px]">
                                {task.declineReason && (
                                  <p className="text-white/80 italic">&ldquo;{task.declineReason}&rdquo;</p>
                                )}
                                <p className="text-[10px] text-muted mt-1">
                                  Declined by {task.declinedBy || "User"}
                                </p>
                              </div>
                            ) : (
                              <StatusBadge kind="task" status={task.status} />
                            )}

                            {/* Admin decline button for assigned tasks */}
                            {!task.isSelfCreated &&
                              (task.status === "pending_activation" || task.status === "in_progress") && (
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => setDecliningTask(task)}
                                disabled={action.isPending}
                                className="mt-2.5 text-danger-text hover:border-danger/40 text-xs w-full py-1 h-7"
                              >
                                <XCircle className="size-3 mr-1" />
                                Decline
                              </Button>
                            )}
                          </GlassCard>
                        ))}
                    </div>
                  </GlassCard>
                ))}
              </div>
            ) : (
              <GlassCard padding="none">
                <DataTable
                  caption={t("nav.tasks")}
                  rows={rows}
                  rowKey={(r) => r.id}
                  pageSize={10}
                  columns={[
                    {
                      key: "title",
                      header: t("work.title"),
                      sortValue: (r) => r.title,
                      cell: (r) => (
                        <div>
                          <div className="flex items-center gap-1.5">
                            <p className="text-white font-medium">{r.title}</p>
                            {r.source === "iris" && (
                              <Badge tone="violet" className="gap-1 text-[10px]">
                                <Sparkles className="size-2.5" /> Istiak AI
                              </Badge>
                            )}
                          </div>
                          {r.client && <p className="type-label text-xs">{r.client}</p>}
                        </div>
                      ),
                    },
                    {
                      key: "assignee",
                      header: t("work.assignee"),
                      sortValue: (r) => employees.find((e) => e.id === r.employeeId)?.fullName ?? "",
                      cell: (r) => <Person employee={employees.find((e) => e.id === r.employeeId)} />,
                    },
                    {
                      key: "due",
                      header: t("work.due"),
                      sortValue: (r) => r.dueAt ?? r.due ?? "",
                      cell: (r) =>
                        r.status === "in_progress" ? (
                          <TaskCountdown
                            dueAt={r.dueAt}
                            overdue={Boolean(r.overdue || (r.due && r.due < today))}
                          />
                        ) : r.estimatedLabel ? (
                          <span>Est: {r.estimatedLabel}</span>
                        ) : (
                          r.due ?? "—"
                        ),
                    },
                    {
                      key: "priority",
                      header: t("work.priority"),
                      sortValue: (r) => r.priority,
                      cell: (r) => t(`work.${r.priority}`),
                    },
                    {
                      key: "status",
                      header: t("work.status"),
                      cell: (task) => <StatusBadge kind="task" status={task.status} />,
                    },
                    {
                      key: "actions",
                      header: "Actions",
                      cell: (task) =>
                        !task.isSelfCreated &&
                        (task.status === "pending_activation" || task.status === "in_progress") ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => setDecliningTask(task)}
                            disabled={action.isPending}
                            className="text-danger-text hover:border-danger/40 text-xs h-7 px-2"
                          >
                            Decline
                          </Button>
                        ) : task.status === "declined" ? (
                          <span className="text-[11px] text-danger-text">Declined</span>
                        ) : null,
                    },
                  ]}
                />
              </GlassCard>
            )}

            {/* Admin Decline Dialog */}
            <DeclineDialog
              key={decliningTask?.id}
              task={decliningTask}
              partnerName={employees.find((e) => e.id === decliningTask?.employeeId)?.fullName}
              onClose={() => setDecliningTask(null)}
              onConfirm={(reason, faceToFaceConfirmed) => {
                if (decliningTask) {
                  action.mutate(
                    {
                      kind: "decline",
                      id: decliningTask.id,
                      reason,
                      faceToFaceConfirmed,
                    },
                    {
                      onSuccess: () => setDecliningTask(null),
                    },
                  );
                }
              }}
              isSubmitting={action.isPending}
            />
          </>
        );
      }}
    </WorkBoundary>
  );
}
