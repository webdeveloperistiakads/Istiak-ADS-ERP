"use client";

import Link from "next/link";
import { useState } from "react";
import { SegmentedControl } from "@/components/surface/segmented-control";
import { CalendarCheck, Clock3, ClipboardCheck, Download, Plus, TrendingUp } from "lucide-react";
import { PageHeader } from "@/components/shell/app-shell";
import { Avatar } from "@/components/surface/avatar";
import { Badge, PointsBadge, StatusBadge } from "@/components/surface/badge";
import { CardHeader, GlassCard, StatCard } from "@/components/surface/glass-card";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/surface/toast";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { employeeTotals } from "@/lib/employees";
import { formatDisplayDate, formatDuration, formatTime } from "@/lib/format";
import { dayPeriod, MOCK_TODAY, todayDate } from "@/lib/clock";
import { useSession } from "@/lib/auth/session";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { usePeople } from "@/lib/hooks/use-people";
import { exportEmployees } from "@/lib/export";
import { QueryState } from "@/components/surface/query-state";
import { ProductivityCard } from "@/components/surface/productivity";
import { useDashboard } from "./hooks";
import { AttendanceChart } from "./attendance-chart";
import { ActiveBreaksCard } from "./active-breaks";
import { dashboardTotals, kpiLeaders } from "./logic";

function PageLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="rounded text-xs font-medium text-sky-text hover:text-white">
      {children}
    </Link>
  );
}

export function DashboardScreen() {
  const session = useSession();
  const [range, setRange] = useState("7");
  const people = usePeople();
  const dashboard = useDashboard();
  const settings = useQuery({ queryKey: ["settings"], queryFn: api.settings.get });
  const toast = useToast();

  if (people.error || dashboard.error || settings.error) {
    return (
      <QueryState
        error={people.error || dashboard.error || settings.error}
        retry={() => {
          people.retry();
          void dashboard.refetch();
          void settings.refetch();
        }}
      />
    );
  }

  if (people.loading || !dashboard.data || !settings.data) {
    return <QueryState />;
  }

  const employees = people.employees.data!;
  const departments = people.departments.data!;
  const data = dashboard.data;
  const totals = employeeTotals(employees);
  const chartDays = data.attendance.slice(-Number(range));
  const stats = dashboardTotals({ ...data, attendance: chartDays });
  const comparison = (value: number | null | undefined, weekly = false, minutes = false) => {
    if (value === null || value === undefined) return t("qa.noComparison");
    return t(weekly ? "qa.vsLastWeek" : "qa.vsYesterday", {
      change: `${value > 0 ? "▲" : value < 0 ? "▼" : "—"} ${minutes ? formatDuration(Math.abs(value)) : Math.abs(value)}`,
    });
  };
  const leaders = kpiLeaders(employees, data).slice(0, 3);
  const person = (id: string) => employees.find((e) => e.id === id)!;
  const percent = totals.total ? Math.round((totals.present / totals.total) * 100) : 0;

  return (
    <>
      <PageHeader
        breadcrumb={t("dashboard.breadcrumb")}
        title={t(`me.dashboard.${dayPeriod()}`, { name: session.data?.fullName.split(" ")[0] ?? "" })}
        subtitle={t("dashboard.subtitle", {
          date: formatDisplayDate(todayDate(), "weekday"),
          start: formatTime(settings.data.officeStart),
          end: formatTime(settings.data.officeEnd),
          count: totals.total,
        })}
        actions={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                exportEmployees(employees, departments, people.roles.data!);
                toast({ title: t("people.exported") });
              }}
            >
              <Download />
              {t("dashboard.export")}
            </Button>
            <Button asChild>
              <Link href="/admin/employees/new/">
                <Plus />
                {t("people.add")}
              </Link>
            </Button>
          </>
        }
      />
      <ProductivityCard admin />
      <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          icon={<CalendarCheck />}
          tone="success"
          label={t("dashboard.present")}
          value={totals.present}
          valueSuffix={`/ ${totals.total}`}
          trend={comparison(data.trends?.present)}
          progress={percent}
        />
        <StatCard
          icon={<Clock3 />}
          tone="warning"
          label={t("dashboard.late")}
          value={totals.late}
          trend={comparison(data.trends?.late)}
          hint={t("dashboard.lateNames", {
            names: employees
              .filter((e) => e.todayStatus === "late")
              .map((e) => e.fullName.split(" ")[0])
              .join(", "),
            minutes: settings.data.graceMinutes,
          })}
        />
        <StatCard
          icon={<TrendingUp />}
          label={t("dashboard.overtime")}
          value={formatDuration(stats.overtimeMinutes)}
          trend={comparison(data.trends?.overtimeMinutes, true, true)}
          hint={t("dashboard.overtimeHint", {
            count: stats.overtimeEmployees,
            pending: stats.overtimePending,
          })}
        />
        <StatCard
          icon={<ClipboardCheck />}
          tone="danger"
          label={t("dashboard.pending")}
          value={stats.pending}
          trend={comparison(data.trends?.pending)}
          trendTone="danger"
          hint={t("dashboard.dueWeek", { count: stats.dueWeek })}
        />
      </div>
      <ActiveBreaksCard employees={employees} />
      <div className="grid gap-6 xl:grid-cols-[1.75fr_1fr]">
        <GlassCard className="min-w-0">
          <CardHeader
            title={t("qa.attendanceTitle", { days: range })}
            subtitle={t("qa.attendanceRange", { days: range })}
            action={
              <SegmentedControl
                value={range}
                onChange={setRange}
                aria-label={t("qa.chartRange")}
                options={[
                  { value: "7", label: t("qa.sevenDays") },
                  { value: "30", label: t("qa.thirtyDays") },
                ]}
              />
            }
          />
          <AttendanceChart days={chartDays} total={totals.total} />
          <div className="type-label mt-4 flex flex-wrap gap-4 border-t border-line-soft pt-4">
            <span>{t("dashboard.average", { count: stats.averagePresent })}</span>
            <span>{t("dashboard.lateWeek", { count: stats.lateWeek })}</span>
            <span>{t("dashboard.absentWeek", { count: stats.absentWeek })}</span>
          </div>
        </GlassCard>
        <GlassCard>
          <CardHeader
            title={t("dashboard.leaders")}
            subtitle={t("dashboard.month")}
            action={<PageLink href="/admin/leaderboards/">{t("dashboard.leaderboard")}</PageLink>}
          />
          <div className="mt-10 flex min-h-64 items-end justify-center gap-3">
            {[1, 0, 2].map((rank) => {
              const leader = leaders[rank];
              if (!leader) return null;
              const employee = leader.employee;
              return (
                <div key={employee.id} className="flex min-w-0 flex-1 flex-col items-center text-center">
                  <Avatar
                    name={employee.fullName}
                    tone={employee.avatarTone}
                    size={rank === 0 ? "xl" : "lg"}
                  />
                  <p className="mt-3 text-xs font-semibold text-white">{employee.fullName}</p>
                  <p className="type-label mt-0.5 text-[10px]">
                    {departments.find((d) => d.id === employee.departmentId)?.shortName ??
                      departments.find((d) => d.id === employee.departmentId)?.name}
                  </p>
                  <div
                    className={cn(
                      "glass mt-3 w-full px-2 pt-4",
                      rank === 0 ? "h-40" : rank === 1 ? "h-32" : "h-24",
                    )}
                  >
                    <Badge tone={rank === 0 ? "warning" : "neutral"} dot={false}>
                      {rank + 1}
                    </Badge>
                    <p className="tabular mt-2 text-2xl font-bold text-white">{leader.points}</p>
                    <p className="type-label text-xs">{t("dashboard.points")}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </GlassCard>
      </div>
      <div className="grid gap-6 xl:grid-cols-3">
        <GlassCard className="min-w-0">
          <CardHeader
            title={t("dashboard.deadlines")}
            action={<PageLink href="/admin/tasks/">{t("dashboard.tasks")}</PageLink>}
          />
          <div className="divide-y divide-line-soft">
            {data.tasks
              .filter((task) => task.due >= MOCK_TODAY)
              .slice(0, 5)
              .map((task) => (
                <div key={task.id} className="flex items-center gap-3 py-4">
                  <Avatar
                    name={person(task.employeeId).fullName}
                    tone={person(task.employeeId).avatarTone}
                    size="sm"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-white" title={t(task.title)}>
                      {t(task.title)}
                    </p>
                    <p className="type-label text-xs">
                      {person(task.employeeId).fullName} · {t(task.when)}
                    </p>
                  </div>
                  <StatusBadge kind="task" status={task.status} className="h-5 px-2 text-[10px]" />
                </div>
              ))}
          </div>
        </GlassCard>
        <GlassCard className="min-w-0">
          <CardHeader
            title={t("dashboard.activity")}
            action={<PageLink href="/admin/points/">{t("dashboard.history")}</PageLink>}
          />
          <div className="divide-y divide-line-soft">
            {data.activity.map((entry, i) => (
              <div key={i} className="flex items-start gap-3 py-4">
                <PointsBadge points={entry.points} className="h-6 min-w-10 px-2 text-xs" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-white">{person(entry.employeeId).fullName}</p>
                  <p className="type-label text-xs">{t(entry.reason)}</p>
                </div>
                <span className="type-label shrink-0 text-[10px]">
                  {entry.when === "mon" ? t("dashboard.mon") : formatTime(entry.when)}
                </span>
              </div>
            ))}
          </div>
        </GlassCard>
        <GlassCard className="min-w-0">
          <CardHeader
            title={t("dashboard.complaints")}
            action={<PageLink href="/admin/complaints/">{t("dashboard.inbox")}</PageLink>}
          />
          <div className="divide-y divide-line-soft">
            {data.complaints.map((entry, i) => (
              <div key={i} className="flex items-start gap-3 py-4">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-white">{t(entry.title)}</p>
                  <p className="type-label text-xs">
                    {entry.employeeId ? person(entry.employeeId).fullName : t("dashboard.anonymous")} ·{" "}
                    {t(entry.when)}
                  </p>
                </div>
                <StatusBadge kind="complaint" status={entry.status} className="h-5 px-2 text-[10px]" />
              </div>
            ))}
          </div>
        </GlassCard>
      </div>
    </>
  );
}
