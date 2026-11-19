"use client";

import { formatShortDate } from "@/lib/format";
import { useState } from "react";

import { Search } from "lucide-react";
import { PageHeader } from "@/components/shell/app-shell";
import { GlassCard, CardHeader } from "@/components/surface/glass-card";
import { DataTable } from "@/components/surface/data-table";
import { StatusBadge, Badge } from "@/components/surface/badge";
import { SegmentedControl } from "@/components/surface/segmented-control";
import { Select } from "@/components/surface/select";
import { Input } from "@/components/ui/input";
import { t } from "@/lib/i18n";
import { todayDate } from "@/lib/clock";
import { addDays } from "@/lib/format";
import { WorkBoundary } from "./boundary";
import { taskCounts, filterTasks, statuses } from "./logic";
import { Person } from "@/components/surface/person";
import { CheckField } from "@/components/surface/check-field";

export function TasksScreen() {
  const [view, setView] = useState("kanban");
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
        const rows = filterTasks(data.tasks, employees, filters, today),
          counts = taskCounts(rows);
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
                count: data.tasks.filter((r) => r.status !== "done").length,
                overdue: data.tasks.filter((r) => r.status !== "done" && r.due < today).length,
                due: data.tasks.filter(
                  (r) => r.status !== "done" && r.due >= today && r.due <= addDays(today, 3),
                ).length,
              })}
              actions={
                <>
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
                </>
              }
            />
            <p className="type-label">{t("phase8.tasks.readOnly")}</p>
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
              <div className="grid items-start gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {statuses.map((status) => (
                  <GlassCard key={status} padding="sm" className="min-w-0">
                    <CardHeader
                      title={<StatusBadge kind="task" status={status} />}
                      action={<span className="type-label">{counts[status]}</span>}
                    />
                    <div className="flex max-h-[620px] flex-col gap-3 overflow-y-auto">
                      {rows
                        .filter((r) => r.status === status)
                        .map((task) => (
                          <GlassCard key={task.id} padding="sm">
                            <div className="flex items-center justify-between gap-2">
                              <Badge dot={false} className="max-w-32 truncate text-[10px]">
                                {task.client}
                              </Badge>
                              <span className="text-xs text-muted">{t(`work.${task.priority}`)}</span>
                            </div>
                            <p className="mt-3 font-semibold text-white">{task.title}</p>
                            <Person employee={employees.find((e) => e.id === task.employeeId)} />
                            <p className="type-label mb-3">{formatShortDate(task.due)}</p>
                            <StatusBadge kind="task" status={task.status} />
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
                          <p className="text-white">{r.title}</p>
                          <p className="type-label">{r.client}</p>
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
                      sortValue: (r) => r.due,
                      cell: (r) => r.due,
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
                  ]}
                />
              </GlassCard>
            )}
          </>
        );
      }}
    </WorkBoundary>
  );
}
