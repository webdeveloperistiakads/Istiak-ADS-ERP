"use client";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Plus, Search } from "lucide-react";
import { PageHeader } from "@/components/shell/app-shell";
import { GlassCard, CardHeader } from "@/components/surface/glass-card";
import { DataTable } from "@/components/surface/data-table";
import { StatusBadge, Badge } from "@/components/surface/badge";
import { SegmentedControl } from "@/components/surface/segmented-control";
import { Select } from "@/components/surface/select";
import { DatePicker } from "@/components/surface/date-picker";
import { Field } from "@/components/surface/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { t } from "@/lib/i18n";
import type { WorkTask } from "@/lib/api/work-types";
import type { Employee, TaskStatus } from "@/types";
import { WorkBoundary } from "./boundary";
import { useWorkCommand } from "./hooks";
import { taskCounts, filterTasks, statuses } from "./logic";
import { taskSchema } from "./schemas";
import { CheckField, Person } from "./shared";

type TaskValues = Omit<WorkTask, "id" | "completed">;

export function TasksScreen() {
  const [view, setView] = useState("kanban");
  const [creating, setCreating] = useState<TaskStatus | null>(null);
  const [filters, setFilters] = useState({
    search: "",
    employeeId: "all",
    departmentId: "all",
    due: "all",
    overdue: false
  });
  const command = useWorkCommand();
  return <WorkBoundary>
    {({ data, employees, departments }) => {
      const rows = filterTasks(data.tasks, employees, filters),
        counts = taskCounts(rows);
      const change = (id: string, status: string) => command.mutate({
        kind: "taskStatus",
        id,
        status: status as TaskStatus
      });
      const employeeOptions = [
        {
          value: "all",
          label: t("people.all")
        },
        ...employees.map((e) => ({
          value: e.id,
          label: e.fullName
        }))
      ];
      const statusSelect = (task: WorkTask) => <Select
        aria-label={t("work.status") + " · " + task.title}
        value={task.status}
        onChange={(s) => change(task.id, s)}
        options={statuses.map((s) => ({
          value: s,
          label: t(`status.task.${s}`)
        }))}
        disabled={command.isPending}
      />;
      return <>
        <PageHeader
          breadcrumb={t("work.breadcrumb")}
          title={t("nav.tasks")}
          subtitle={t("work.taskSummary", {
            count: data.tasks.filter((r) => r.status !== "done").length,
            overdue: data.tasks.filter((r) => r.status !== "done" && r.due < "2026-11-10").length,
            due: data.tasks.filter((r) => r.status !== "done" && r.due >= "2026-11-10" && r.due <= "2026-11-13").length
          })}
          actions={<>
            <SegmentedControl
              aria-label={t("work.view")}
              value={view}
              onChange={setView}
              options={[
                {
                  value: "kanban",
                  label: t("work.kanban")
                },
                {
                  value: "table",
                  label: t("work.table")
                }
              ]}
            />
            <Button onClick={() => setCreating("pending")}>
              <Plus />
              {t("work.newTask")}
            </Button>
          </>}
        />
        <GlassCard surface="tint" className="flex flex-wrap items-center gap-3">
          <Input
            className="min-w-48 flex-1"
            icon={<Search />}
            aria-label={t("work.search")}
            placeholder={t("work.search")}
            value={filters.search}
            onChange={(e) => setFilters({
              ...filters,
              search: e.target.value
            })}
          />
          <Select
            className="w-full sm:w-44"
            aria-label={t("work.assignee")}
            value={filters.employeeId}
            onChange={(employeeId) => setFilters({
              ...filters,
              employeeId
            })}
            options={employeeOptions}
          />
          <Select
            className="w-full sm:w-48"
            aria-label={t("people.department")}
            value={filters.departmentId}
            onChange={(departmentId) => setFilters({
              ...filters,
              departmentId
            })}
            options={[
              {
                value: "all",
                label: t("people.allDepartments")
              },
              ...departments.map((d) => ({
                value: d.id,
                label: d.name
              }))
            ]}
          />
          <Select
            className="w-full sm:w-40"
            aria-label={t("work.due")}
            value={filters.due}
            onChange={(due) => setFilters({
              ...filters,
              due
            })}
            options={[
              {
                value: "all",
                label: t("people.all")
              },
              {
                value: "today",
                label: t("common.today")
              },
              {
                value: "week",
                label: t("work.thisWeek")
              }
            ]}
          />
          <CheckField
            id="overdue"
            label={t("work.overdue")}
            checked={filters.overdue}
            onChange={(overdue) => setFilters({
              ...filters,
              overdue
            })}
          />
        </GlassCard>
        {command.error && <p role="alert" className="text-danger-text">
          {command.error.message}
        </p>}
        {view === "kanban" ? <div className="grid items-start gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {statuses.map((status) => <GlassCard
            key={status}
            padding="sm"
            className="min-w-0"
          >
            <CardHeader title={<StatusBadge kind="task" status={status} />} action={<span className="type-label">
              {counts[status]}
            </span>} />
            <div className="flex max-h-[620px] flex-col gap-3 overflow-y-auto">
              {rows.filter((r) => r.status === status).map((task) => <GlassCard key={task.id} padding="sm">
                <div className="flex items-center justify-between gap-2">
                  <Badge dot={false} className="max-w-32 truncate text-[10px]">
                    {task.client}
                  </Badge>
                  <span className="text-xs text-muted">
                    {t(`work.${task.priority}`)}
                  </span>
                </div>
                <p className="mt-3 font-semibold text-white">
                  {task.title}
                </p>
                <Person employee={employees.find((e) => e.id === task.employeeId)} />
                <p className="type-label mb-3">
                  {task.due}
                </p>
                {statusSelect(task)}
              </GlassCard>)}
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="mt-3"
              onClick={() => setCreating(status)}
            >
              <Plus />
              {t("work.addTask")}
            </Button>
          </GlassCard>)}
        </div> :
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
                  cell: (r) => <div>
                    <p className="text-white">
                      {r.title}
                    </p>
                    <p className="type-label">
                      {r.client}
                    </p>
                  </div>
                },
                {
                  key: "assignee",
                  header: t("work.assignee"),
                  sortValue: (r) => employees.find((e) => e.id === r.employeeId)?.fullName ?? "",
                  cell: (r) => <Person employee={employees.find((e) => e.id === r.employeeId)} />
                },
                {
                  key: "due",
                  header: t("work.due"),
                  sortValue: (r) => r.due,
                  cell: (r) => r.due
                },
                {
                  key: "priority",
                  header: t("work.priority"),
                  sortValue: (r) => r.priority,
                  cell: (r) => t(`work.${r.priority}`)
                },
                {
                  key: "status",
                  header: t("work.status"),
                  cell: statusSelect
                }
              ]}
            />
          </GlassCard>}
        <Dialog open={creating !== null} onOpenChange={(open) => {
          if (!open)
            setCreating(null);
        }}>
          {creating && <TaskForm
            status={creating}
            employees={employees}
            close={() => setCreating(null)}
          />}
        </Dialog>
      </>;
    }}
  </WorkBoundary>;
}

function TaskForm({ status, employees, close }: {
  status: TaskStatus; employees: Employee[]; close: () => void
}) {
  const save = useWorkCommand();
  const form = useForm<TaskValues>({
    resolver: zodResolver(taskSchema),
    defaultValues: {
      title: "",
      client: "",
      employeeId: "",
      due: "2026-11-10",
      priority: "medium",
      status
    }
  });
  return <DialogContent title={t("work.newTask")}>
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={form.handleSubmit((value) => save.mutate({
        kind: "createTask",
        value
      }, {
        onSuccess: close
      }))}
    >
      {(["title", "client"] as const).map((name) => <Field
        key={name}
        htmlFor={name}
        label={t(name === "title" ? "work.title" : "work.client")}
        required
        error={form.formState.errors[name]?.message}
      >
        <Input
          id={name}
          {...form.register(name)}
          aria-invalid={Boolean(form.formState.errors[name])}
          aria-describedby={name + "-note"}
        />
      </Field>)}
      <Field
        htmlFor="task-assignee"
        label={t("work.assignee")}
        required
        error={form.formState.errors.employeeId?.message}
      >
        <Controller
          control={form.control}
          name="employeeId"
          render={({ field }) => <Select
            id="task-assignee"
            value={field.value}
            onChange={field.onChange}
            options={employees.map((e) => ({
              value: e.id,
              label: e.fullName
            }))}
          />}
        />
      </Field>
      <Field
        htmlFor="task-due"
        label={t("work.due")}
        required
        error={form.formState.errors.due?.message}
      >
        <Controller
          control={form.control}
          name="due"
          render={({ field }) => <DatePicker
            id="task-due"
            value={field.value}
            onChange={field.onChange}
          />}
        />
      </Field>
      <Field htmlFor="task-priority" label={t("work.priority")}>
        <Controller
          control={form.control}
          name="priority"
          render={({ field }) => <Select
            id="task-priority"
            value={field.value}
            onChange={field.onChange}
            options={[
              "low",
              "medium",
              "high"
            ].map((value) => ({
              value,
              label: t(`work.${value as "low" | "medium" | "high"}`)
            }))}
          />}
        />
      </Field>
      {save.error && <p role="alert" className="text-danger-text">
        {save.error.message}
      </p>}
      <DialogFooter>
        <Button variant="secondary" onClick={close}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" disabled={save.isPending}>
          {t("work.addTask")}
        </Button>
      </DialogFooter>
    </form>
  </DialogContent>;
}
