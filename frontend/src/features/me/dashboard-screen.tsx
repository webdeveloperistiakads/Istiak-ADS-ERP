"use client";

import { Clock, Fingerprint, SquareCheck, Star, TriangleAlert, Trophy, Upload } from "lucide-react";
import Link from "next/link";
import { Badge, PointsBadge, StatusBadge } from "@/components/surface/badge";
import { CardHeader, GlassCard, StatCard } from "@/components/surface/glass-card";
import { ProgressBar } from "@/components/surface/progress-bar";
import { ProductivityCard } from "@/components/surface/productivity";
import { Button } from "@/components/ui/button";
import type { MyData, MyPayrollMonth } from "@/lib/api/me-types";
import {
  formatBdt,
  formatDayMonth,
  formatDuration,
  formatNumber,
  formatShortDate,
  formatSigned,
  formatTime,
} from "@/lib/format";
import { t } from "@/lib/i18n";
import { toMinutesRounded } from "@/lib/logic/time";
import { LunchZoneCard, useTodayTime } from "./lunch-screen";
import { cn } from "@/lib/utils";
import type { PointEntry } from "@/types";
import {
  attendanceSummary,
  dashboardTasks,
  lateWarning,
  monthPoints,
  tasksDueSummary,
  todayStatus,
} from "./logic";
import {
  currentMoment,
  dueLabels,
  formatLongDate,
  MoneyRow,
  MyBoundary,
  monthName,
  rankChange,
  relativeDay,
  shortName,
  SplitValue,
  taskBarTone,
} from "./shared";

const ROUTES = {
  report: "/me/daily-report/",
  tasks: "/me/tasks/",
  salary: "/me/salary/",
  points: "/me/points/",
};

export function MyDashboardScreen() {
  return <MyBoundary>{(data) => <Dashboard data={data} />}</MyBoundary>;
}

function greetingKey(time: string) {
  const hour = Number(time.slice(0, 2));
  if (hour < 12) return "me.dashboard.morning" as const;
  return hour < 17 ? ("me.dashboard.afternoon" as const) : ("me.dashboard.evening" as const);
}

function lastDayOfMonth(month: string): string {
  const [year, monthNumber] = month.split("-").map(Number);
  return `${month}-${String(new Date(year, monthNumber, 0).getDate()).padStart(2, "0")}`;
}

function Dashboard({ data }: { data: MyData }) {
  const now = currentMoment();
  const { employee, settings } = data;
  const officeHours = `${formatTime(employee.officeStart)} – ${formatTime(employee.officeEnd)}`;
  const month = monthName(now.month);
  const shortMonth = monthName(now.month, "short");

  const points = monthPoints(data.points, now.month);
  const attendance = attendanceSummary(data.attendance, employee, settings, now.month, now.date);
  const salary = data.payroll.find((row) => row.month === now.month);
  const warning = lateWarning(salary?.lateDays ?? attendance.lateDates.length, settings);
  const due = tasksDueSummary(data.tasks, now.date);
  const ranking = data.leaderboard.kpi.monthly;
  const myRank = ranking.find((row) => row.employee.id === employee.id);
  const change = rankChange(myRank?.rank ?? 0, myRank?.previousRank);
  const places = t(Math.abs(change.moved) === 1 ? "me.dashboard.place" : "me.dashboard.places", {
    count: Math.abs(change.moved),
  });
  const rankTrend = change.moved ? `${change.arrow} ${places}` : t("me.dashboard.sameRank");

  const submitButton = (className: string) => (
    <Button asChild size="lg" className={className}>
      <Link href={ROUTES.report}>
        <Upload />
        {t("me.dashboard.submitReport")}
      </Link>
    </Button>
  );

  const lateText = warning.nextLateCuts
    ? t("me.dashboard.nextLateCut", { amount: formatBdt(-(salary?.dayRate ?? 0)) })
    : t("me.dashboard.latesPerCut", { count: warning.perCut });

  return (
    <>
      <ProductivityCard />
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[26px] font-bold leading-9 tracking-tight text-white lg:type-display">
            {t(greetingKey(now.time), { name: employee.fullName.split(" ")[0] })}
          </h1>
          <p className="type-body mt-1 hidden flex-wrap items-center gap-2 lg:flex">
            {formatLongDate(now.date)}
            <Badge tone="info" dot={false} className="gap-1.5">
              <Clock className="size-3.5" />
              {t("me.dashboard.office", { hours: officeHours })}
            </Badge>
          </p>
          <p className="type-body mt-1 text-muted lg:hidden">
            {formatShortDate(now.date).replace(" ", ", ")} ·{" "}
            {t("me.dashboard.office", { hours: officeHours })}
          </p>
        </div>
        {submitButton("hidden lg:inline-flex")}
      </header>

      <div className="grid gap-6 [&>*]:min-w-0 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1.15fr)]">
        <TodayCard data={data} />
        <SalaryPreview salary={salary} month={month} className="hidden lg:block" />
      </div>

      {submitButton("w-full lg:hidden")}

      <LunchZoneCard data={data} />

      {/* Desktop: five stat cards */}
      <div className="hidden gap-6 lg:grid lg:grid-cols-3 xl:grid-cols-5">
        <StatCard
          icon={<Star />}
          tone="success"
          label={t("me.dashboard.kpiPoints", { month: shortMonth })}
          value={<span className="text-success-text">{formatSigned(points.totals.net)}</span>}
          trend={`${formatSigned(points.totals.earned)} / ${formatSigned(-points.totals.deducted)}`}
          trendTone="success"
        />
        <StatCard
          icon={<Trophy />}
          label={t("me.dashboard.rank")}
          value={`#${myRank?.rank ?? "—"}`}
          valueSuffix={t("me.dashboard.ofPeople", { count: ranking.length })}
          trend={rankTrend}
          trendTone={change.moved > 0 ? "success" : change.moved < 0 ? "danger" : "muted"}
        />
        <StatCard
          icon={<Clock />}
          label={t("me.dashboard.overtime", { month: shortMonth })}
          value={
            <SplitValue value={formatDuration(attendance.overtimeMinutes)} smallClassName="text-muted" />
          }
          trend={t(attendance.overtimeDays === 1 ? "me.dashboard.day" : "me.dashboard.days", {
            count: attendance.overtimeDays,
          })}
        />
        <StatCard
          icon={<SquareCheck />}
          tone="warning"
          label={t("me.dashboard.dueThisWeek")}
          value={due.thisWeek}
          trend={due.today ? t("me.dashboard.dueToday", { count: due.today }) : undefined}
          trendTone="danger"
        />
        <GlassCard
          padding="sm"
          className={cn("flex min-h-[180px] flex-col", warning.nextLateCuts && "border-warning/60")}
        >
          <div className="flex items-center justify-between gap-3">
            <span className="flex size-10 items-center justify-center rounded-button border border-warning/30 bg-warning/15 text-warning-text">
              <TriangleAlert className="size-5" />
            </span>
            {warning.nextLateCuts && (
              <Badge tone="warning" dot={false}>
                {t("me.dashboard.lateAway")}
              </Badge>
            )}
          </div>
          <p className="type-label mt-5 text-warning-text">{t("me.dashboard.lateThisMonth")}</p>
          <p className="tabular mt-0.5 flex items-baseline gap-2 text-[30px] font-bold leading-9 tracking-tight text-white">
            {warning.toward}
            <span className="text-base font-medium text-muted">
              {t("me.dashboard.ofCount", { count: warning.perCut })}
            </span>
          </p>
          <ProgressBar
            className="mt-4"
            tone="warning"
            value={(warning.toward / warning.perCut) * 100}
            label={t("me.dashboard.lateThisMonth")}
          />
          <p className="mt-3 text-xs leading-4 text-warning-text">
            {lateText} {t("me.dashboard.latesSoFar", { count: warning.lateDays, days: warning.daysCut })}
          </p>
        </GlassCard>
      </div>

      {/* Mobile: four compact cards and the late banner */}
      <div className="grid grid-cols-2 gap-4 lg:hidden">
        <MiniStat
          label={t("me.dashboard.kpiPointsShort", { month: shortMonth })}
          value={<span className="text-success-text">{formatSigned(points.totals.net)}</span>}
          hint={`${formatSigned(points.totals.earned)} / ${formatSigned(-points.totals.deducted)}`}
        />
        <MiniStat
          label={t("me.dashboard.rank")}
          value={`#${myRank?.rank ?? "—"}`}
          suffix={`/ ${ranking.length}`}
          hint={rankTrend}
          hintClassName={change.tone}
        />
        <MiniStat
          label={t("me.dashboard.overtime", { month: shortMonth })}
          value={formatDuration(attendance.overtimeMinutes)}
          hint={t(attendance.overtimeDays === 1 ? "me.dashboard.day" : "me.dashboard.days", {
            count: attendance.overtimeDays,
          })}
        />
        <MiniStat
          label={t("me.dashboard.dueThisWeekShort")}
          value={due.thisWeek}
          hint={due.today ? t("me.dashboard.dueToday", { count: due.today }) : " "}
          hintClassName="text-danger-text"
        />
      </div>
      <GlassCard
        padding="sm"
        className={cn("flex items-center gap-3 lg:hidden", warning.nextLateCuts && "border-warning/60")}
      >
        <TriangleAlert className="size-6 shrink-0 text-warning-text" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-white">
            {t("me.dashboard.lateThisMonth")} · {warning.toward}{" "}
            {t("me.dashboard.ofCount", { count: warning.perCut })}
          </p>
          <p className="text-xs text-warning-text">{lateText}</p>
        </div>
        <span className="tabular shrink-0 text-sm font-semibold text-warning-text">
          {t("me.dashboard.lateTotal", { count: warning.lateDays })}
        </span>
      </GlassCard>

      <div className="grid items-start gap-6 [&>*]:min-w-0 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1.15fr)]">
        <MyTasksCard data={data} />
        <SalaryPreview salary={salary} month={month} className="lg:hidden" compact />
        <RecentPoints entries={points.entries} today={now.date} />
      </div>
    </>
  );
}

function MiniStat({
  label,
  value,
  suffix,
  hint,
  hintClassName,
}: {
  label: string;
  value: React.ReactNode;
  suffix?: string;
  hint: string;
  hintClassName?: string;
}) {
  return (
    <GlassCard padding="sm" className="min-w-0 p-4">
      <p className="type-label truncate">{label}</p>
      <p className="tabular mt-1 flex items-baseline gap-1.5 text-2xl font-bold tracking-tight text-white">
        {value}
        {suffix && <span className="text-sm font-medium text-muted">{suffix}</span>}
      </p>
      <p className={cn("tabular mt-1 text-xs text-muted", hintClassName)}>{hint}</p>
    </GlassCard>
  );
}

const todayBadge = {
  present: { tone: "success", label: "status.attendance.on_time" },
  late: { tone: "warning", label: "status.attendance.late" },
  leave: { tone: "violet", label: "status.attendance.leave" },
  absent: { tone: "danger", label: "status.attendance.absent" },
  off: { tone: "neutral", label: "me.attendance.weeklyOff" },
  none: { tone: "neutral", label: "me.dashboard.notCheckedIn" },
} as const;

function TodayCard({ data }: { data: MyData }) {
  // Break time is subtracted, so "Worked so far" is real working time.
  const workingMinutes = toMinutesRounded(useTodayTime(data).totals.workingSeconds);
  const now = currentMoment();
  const { employee, settings } = data;
  const record = data.attendance.find((item) => item.date === now.date);
  const status = todayStatus(record, employee, settings, now.date, now.time);
  const badge = todayBadge[status.kind];
  const early = status.earlyMinutes ?? 0;
  const dash = "—";

  return (
    <GlassCard surface="tint" className="lg:p-8">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-button border border-sky/40 bg-sky/15 text-sky-text lg:size-12">
            <Fingerprint className="size-5 lg:size-6" />
          </span>
          <div>
            <h2 className="type-card">{t("common.today")}</h2>
            <p className="type-label hidden lg:block">{t("me.dashboard.fromScanner")}</p>
          </div>
        </div>
        <Badge tone={badge.tone}>{t(badge.label)}</Badge>
      </div>

      <dl className="mt-5 grid grid-cols-3 gap-3 lg:mt-7">
        <div>
          <dt className="type-label">{t("work.checkIn")}</dt>
          <dd className="mt-1">
            <SplitValue
              className="text-xl lg:text-[32px] lg:leading-10"
              value={status.checkIn ? formatTime(status.checkIn) : dash}
            />
            {status.checkIn && (
              <p
                className={cn(
                  "mt-1 hidden text-xs lg:block",
                  early >= 0 ? "text-success-text" : "text-warning-text",
                )}
              >
                {t(early >= 0 ? "me.dashboard.minEarly" : "me.dashboard.minLate", {
                  count: Math.abs(early),
                })}
              </p>
            )}
          </dd>
        </div>
        <div>
          <dt className="type-label">{t("work.checkOut")}</dt>
          <dd className="mt-1">
            <SplitValue
              className="text-xl lg:text-[32px] lg:leading-10"
              value={status.checkOut ? formatTime(status.checkOut) : dash}
            />
            <p className="type-label mt-1 hidden text-xs lg:block">
              {t("me.dashboard.officeEnds", { time: formatTime(employee.officeEnd) })}
            </p>
          </dd>
        </div>
        <div>
          <dt className="type-label">
            <span className="lg:hidden">{t("work.worked")}</span>
            <span className="hidden lg:inline">{t("me.dashboard.workedSoFar")}</span>
          </dt>
          <dd className="mt-1">
            <SplitValue
              className="text-xl lg:text-[32px] lg:leading-10"
              smallClassName="text-[0.7em] lg:text-[0.6em]"
              value={formatDuration(Math.min(status.workedMinutes, workingMinutes))}
            />
            <p className="type-label mt-1 hidden text-xs lg:block">
              {t("me.dashboard.ofHours", { hours: Math.round(status.officeMinutes / 60) })}
            </p>
          </dd>
        </div>
      </dl>

      <ProgressBar
        className="mt-5 lg:mt-6"
        size="md"
        value={status.progress}
        label={t("me.dashboard.workedSoFar")}
      />
      <div className="tabular mt-2 hidden justify-between text-xs text-body lg:flex">
        <span>{formatTime(employee.officeStart)}</span>
        <span>{formatTime(employee.officeEnd)}</span>
      </div>
    </GlassCard>
  );
}

function SalaryPreview({
  salary,
  month,
  className,
  compact = false,
}: {
  salary?: MyPayrollMonth;
  month: string;
  className?: string;
  /** Mobile wording from the PDF: "Base", "Points", "Late", "Estimate". */
  compact?: boolean;
}) {
  if (!salary) return null;
  const earnedPoints = formatSigned(salary.pointsEarned);
  const deductedPoints = formatSigned(-salary.pointsDeducted);
  const lateDays = t(salary.lateDeductionDays === 1 ? "me.dashboard.day" : "me.dashboard.days", {
    count: salary.lateDeductionDays,
  });

  return (
    <GlassCard className={className}>
      <CardHeader
        title={t(compact ? "me.dashboard.salaryShort" : "me.dashboard.salaryPreview", { month })}
        subtitle={
          compact
            ? undefined
            : t("me.dashboard.liveEstimate", { date: formatDayMonth(lastDayOfMonth(salary.month)) })
        }
        action={
          <Link href={ROUTES.salary} className="text-sm font-medium text-sky-text hover:text-white">
            {t("me.dashboard.details")}
          </Link>
        }
      />
      <MoneyRow label={t(compact ? "adminC.base" : "adminC.baseSalary")} value={formatNumber(salary.base)} />
      <MoneyRow
        label={t("me.dashboard.bonusPoints", { points: earnedPoints })}
        value={formatSigned(salary.bonus)}
        tone="success"
      />
      <MoneyRow
        label={t(compact ? "me.dashboard.pointsShort" : "me.dashboard.pointDeduction", {
          points: deductedPoints,
        })}
        value={formatSigned(-salary.pointDeductions)}
        tone="danger"
      />
      <MoneyRow
        label={t(compact ? "me.dashboard.lateShort" : "me.dashboard.lateDeduction", { days: lateDays })}
        value={formatSigned(-salary.lateDeductions)}
        tone="danger"
      />
      <div className="glass-tint mt-4 flex items-center justify-between gap-4 px-5 py-4">
        <span className="text-sm font-semibold text-white">
          {t(compact ? "me.dashboard.estimate" : "me.salary.youReceive")}
        </span>
        <span className="tabular text-xl font-bold text-white">{formatBdt(salary.net)}</span>
      </div>
    </GlassCard>
  );
}

function MyTasksCard({ data }: { data: MyData }) {
  const now = currentMoment();
  const tasks = dashboardTasks(data.tasks, now.date);

  return (
    <GlassCard>
      <CardHeader
        title={t("me.tasks.title")}
        action={
          <Link href={ROUTES.tasks} className="text-sm font-medium text-sky-text hover:text-white">
            {t("me.dashboard.allTasks")}
          </Link>
        }
      />
      {tasks.length === 0 && <p className="type-label py-6 text-center">{t("me.tasks.empty")}</p>}
      <ul>
        {tasks.map((task) => {
          const labels = dueLabels(task, now.date, now.time);
          return (
            <li
              key={task.id}
              className="flex items-center gap-3 border-b border-line-soft py-3 last:border-b-0"
            >
              <span aria-hidden className={cn("h-9 w-1 shrink-0 rounded-full", taskBarTone[task.status])} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-white">{task.title}</p>
                <p className="type-label truncate text-xs">
                  {task.client}
                  <span className="hidden sm:inline"> · {labels.due}</span>
                  <span className={cn("sm:hidden", labels.tone)}> · {labels.left}</span>
                </p>
              </div>
              <span className={cn("tabular hidden shrink-0 text-xs font-semibold sm:block", labels.tone)}>
                {labels.left}
              </span>
              <StatusBadge kind="task" status={task.status} className="shrink-0" />
            </li>
          );
        })}
      </ul>
    </GlassCard>
  );
}

function RecentPoints({ entries, today }: { entries: PointEntry[]; today: string }) {
  return (
    <GlassCard>
      <CardHeader
        title={
          <>
            <span className="lg:hidden">{t("me.dashboard.recentPointsShort")}</span>
            <span className="hidden lg:inline">{t("me.dashboard.recentPoints")}</span>
          </>
        }
        action={
          <Link href={ROUTES.points} className="text-sm font-medium text-sky-text hover:text-white">
            {t("me.points.history")}
          </Link>
        }
      />
      {entries.length === 0 && <p className="type-label py-6 text-center">{t("me.points.empty")}</p>}
      <ul>
        {entries.slice(0, 5).map((entry, index) => (
          <li
            key={entry.id}
            // The PDF's mobile card lists three entries.
            className={cn(
              "flex items-center gap-3 border-b border-line-soft py-3 last:border-b-0",
              index >= 3 && "hidden lg:flex",
            )}
          >
            <PointsBadge points={entry.points} />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-white">{entry.reason}</p>
              <p className="type-label text-xs">
                {relativeDay(entry.date, today)} ·{" "}
                {entry.source.kind === "manual"
                  ? t("me.dashboard.byPerson", { name: shortName(entry.source.by) })
                  : t("me.dashboard.byRule")}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </GlassCard>
  );
}
