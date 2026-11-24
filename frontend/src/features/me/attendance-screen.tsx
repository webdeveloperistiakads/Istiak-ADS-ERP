"use client";

import { CheckCircle2, ChevronLeft, ChevronRight, Clock, Download, PlusCircle, XCircle } from "lucide-react";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PageHeader } from "@/components/shell/app-shell";
import { Badge, type BadgeTone } from "@/components/surface/badge";
import { DataTable } from "@/components/surface/data-table";
import { CardHeader, GlassCard } from "@/components/surface/glass-card";
import { ProgressBar } from "@/components/surface/progress-bar";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api/client";
import { monthLabel } from "@/lib/logic/admin-c";
import type { MyData } from "@/lib/api/me-types";
import {
  formatBdt,
  formatDayMonth,
  formatDuration,
  formatShortDate,
  formatTime,
  parseDate,
} from "@/lib/format";
import { t } from "@/lib/i18n";
import { toMinutes } from "@/lib/payroll";
import { cn } from "@/lib/utils";
import type { AttendanceCorrection, AttendanceRecord } from "@/types";
import { downloadCsv } from "./export";
import {
  attendanceSummary,
  calendarWeeks,
  type CalendarDay,
  countedOvertime,
  dayKind,
  type DayKind,
  lateNote,
  lateWarning,
  minutesToTime,
  shiftMonth,
  workedMinutes,
} from "./logic";
import { currentMoment, monthName, MyBoundary, SplitValue } from "./shared";

const DASH = "—";
const weekdayKeys = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;

const kindStyle: Record<
  DayKind,
  { cell: string; dot: string; label?: "present" | "late" | "absent" | "leave" | "off" }
> = {
  present: { cell: "border-sky/40 bg-sky/15 text-sky-text", dot: "bg-sky", label: "present" },
  late: { cell: "border-warning/50 bg-warning/15 text-warning-text", dot: "bg-warning", label: "late" },
  absent: { cell: "border-danger/50 bg-danger/15 text-danger-text", dot: "bg-danger", label: "absent" },
  leave: { cell: "border-violet/50 bg-violet/15 text-violet-text", dot: "bg-violet", label: "leave" },
  off: {
    cell: "border-dashed border-white/15 bg-white/[0.03] text-muted",
    dot: "border border-white/40",
    label: "off",
  },
  none: { cell: "border-dashed border-white/10 bg-white/[0.03] text-muted", dot: "" },
};

const badgeTone: Record<DayKind, BadgeTone> = {
  present: "success",
  late: "warning",
  absent: "danger",
  leave: "violet",
  off: "neutral",
  none: "neutral",
};

export function MyAttendanceScreen() {
  return <MyBoundary>{(data) => <Attendance data={data} />}</MyBoundary>;
}

function ordinal(value: number): string {
  const tens = value % 100;
  if (tens >= 11 && tens <= 13) return `${value}th`;
  return `${value}${["th", "st", "nd", "rd"][value % 10] ?? "th"}`;
}

function Attendance({ data }: { data: MyData }) {
  const queryClient = useQueryClient();
  const now = currentMoment();
  const [month, setMonth] = useState(now.month);
  const { employee, settings } = data;

  const correctionsQuery = useQuery({
    queryKey: ["me", "corrections"],
    queryFn: () => api.attendance.myCorrections(),
  });
  const myCorrections = correctionsQuery.data ?? [];

  const [reqModal, setReqModal] = useState<{
    date: string;
    field: "login" | "logout";
    time: string;
    reason: string;
  } | null>(null);

  const reqMutation = useMutation({
    mutationFn: (input: { date: string; field: "login" | "logout"; new_time: string; reason: string }) =>
      api.attendance.requestCorrection(input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["me", "corrections"] });
      setReqModal(null);
    },
  });

  const summary = attendanceSummary(data.attendance, employee, settings, month, now.date);
  const warning = lateWarning(summary.lateDates.length, settings);
  const dayRate = data.payroll.find((row) => row.month === month)?.dayRate ?? 0;
  const cutAmount = formatBdt(-dayRate);
  const weeks = calendarWeeks(month, data.attendance, employee, settings, now.date);
  const records = data.attendance
    .filter((record) => record.date.startsWith(month) && record.date <= now.date)
    .sort((a, b) => b.date.localeCompare(a.date));

  const graceEnd = formatTime(minutesToTime(toMinutes(employee.officeStart) + settings.graceMinutes));
  const lateDatesText = summary.lateDates
    .map((date, index) => {
      const day = String(parseDate(date).getDate());
      return lateNote(index + 1, settings) === "cut" ? t("me.attendance.cutDay", { day }) : day;
    })
    .join(", ");

  function statusLabel(record: AttendanceRecord): string {
    const kind = dayKind(record, record.date, employee, settings, now.date);
    if (kind === "off") return t("me.attendance.weeklyOff");
    if (kind === "none") return t("me.dashboard.notCheckedIn");
    if (kind === "present") return t("status.attendance.on_time");
    if (kind !== "late") return t(`status.attendance.${kind}`);
    const lateNumber = summary.lateDates.indexOf(record.date) + 1;
    const note = lateNote(lateNumber, settings);
    if (note === "cut") return t("me.attendance.lateCut");
    if (note === "counted") return t("me.attendance.lateNth", { nth: ordinal(lateNumber) });
    return t("status.attendance.late");
  }

  function exportRecords() {
    downloadCsv(`attendance-${month}.csv`, [
      [
        t("work.date"),
        t("me.attendance.in"),
        t("me.attendance.out"),
        t("work.worked"),
        t("me.attendance.ot"),
        t("common.status"),
      ],
      ...records.map((record) => [
        record.date,
        record.checkIn ?? "",
        record.checkOut ?? "",
        formatDuration(workedMinutes(record, now.date, now.time)),
        formatDuration(countedOvertime(record, employee)),
        statusLabel(record),
      ]),
    ]);
  }

  return (
    <>
      <PageHeader
        breadcrumb={t("nav.me")}
        title={t("me.attendance.title")}
        subtitle={t("me.attendance.intro", {
          start: formatTime(employee.officeStart),
          end: formatTime(employee.officeEnd),
          grace: graceEnd,
        })}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="icon"
              aria-label={t("common.previousMonth")}
              onClick={() => setMonth(shiftMonth(month, -1))}
            >
              <ChevronLeft />
            </Button>
            <p
              aria-live="polite"
              className="flex h-11 min-w-36 items-center justify-center rounded-button border border-white/20 bg-white/10 px-4 text-sm font-semibold text-white"
            >
              {monthLabel(month)}
            </p>
            <Button
              variant="secondary"
              size="icon"
              aria-label={t("common.nextMonth")}
              disabled={month >= now.month}
              onClick={() => setMonth(shiftMonth(month, 1))}
            >
              <ChevronRight />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={month === now.month}
              onClick={() => setMonth(now.month)}
            >
              {t("phase8.calendar.thisMonth")}
            </Button>
          </div>
        }
      />

      <GlassCard
        className={cn(
          "flex flex-col gap-5 lg:flex-row lg:items-center",
          warning.lateDays > 0 && "border-warning/60 bg-warning/[0.07]",
        )}
      >
        <span className="tabular flex size-14 shrink-0 items-center justify-center rounded-card border border-warning/40 bg-warning/20 text-2xl font-bold text-warning-text">
          {warning.lateDays}
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[17px] font-semibold text-white">
            {t(warning.daysCut === 1 ? "me.attendance.lateDaysOne" : "me.attendance.lateDays", {
              count: warning.lateDays,
              days: warning.daysCut,
            })}
            {warning.nextLateCuts && (
              <Badge tone="warning" dot={false}>
                {t("me.attendance.oneMoreLate")}
              </Badge>
            )}
          </p>
          <p className="type-body mt-1">
            {t("me.attendance.rule", {
              count: settings.latesPerDeduction,
              amount: cutAmount,
              grace: graceEnd,
              reset: formatDayMonth(shiftMonth(month, 1) + "-01"),
            })}
          </p>
        </div>
        <div className="w-full shrink-0 lg:w-52">
          <p className="flex justify-between text-xs font-semibold text-warning-text">
            <span className="text-body">{t("me.attendance.towardCut")}</span>
            <span className="tabular">
              {warning.toward} {t("me.dashboard.ofCount", { count: warning.perCut })}
            </span>
          </p>
          <ProgressBar
            className="mt-2"
            tone="warning"
            value={(warning.toward / warning.perCut) * 100}
            label={t("me.attendance.towardCut")}
          />
          {summary.lateDates.length > 0 && (
            <p className="type-label mt-2 text-xs">
              {t("me.attendance.lateOn", {
                days: lateDatesText,
                month: monthName(month, "short"),
              })}
            </p>
          )}
        </div>
      </GlassCard>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5 xl:gap-6">
        <Stat
          label={t("work.present")}
          value={String(summary.presentDays)}
          suffix={t("me.attendance.ofDays", { count: summary.workingDays })}
        />
        <Stat
          label={t("status.attendance.late")}
          value={String(warning.lateDays)}
          valueClassName="text-warning-text"
          suffix={
            warning.daysCut
              ? t(warning.daysCut === 1 ? "me.attendance.dayCut" : "me.attendance.daysCut", {
                  count: warning.daysCut,
                })
              : undefined
          }
          suffixClassName="text-warning-text"
        />
        <Stat
          label={t("status.attendance.leave")}
          value={String(summary.leaveDays)}
          valueClassName="text-violet-text"
        />
        <Stat
          label={t("me.attendance.avgCheckIn")}
          value={summary.averageCheckIn ? formatTime(summary.averageCheckIn) : DASH}
          split
        />
        <Stat
          label={t("nav.overtime")}
          value={formatDuration(summary.overtimeMinutes)}
          valueClassName="text-sky-text"
        />
      </div>

      <div className="grid items-start gap-6 [&>*]:min-w-0 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <GlassCard>
          <CardHeader
            className="flex-col sm:flex-row"
            title={monthLabel(month)}
            action={
              <ul className="flex flex-wrap gap-x-3 gap-y-1 sm:justify-end">
                {(["present", "late", "absent", "leave", "off"] as const).map((kind) => (
                  <li key={kind} className="flex items-center gap-1.5 text-xs text-body">
                    <span aria-hidden className={cn("size-2 rounded-[3px]", kindStyle[kind].dot)} />
                    {t(`me.attendance.legend.${kind}`)}
                  </li>
                ))}
              </ul>
            }
          />
          {!data.attendance.some((record) => record.date.startsWith(month)) && (
            <p className="type-label mb-3">{t("phase8.calendar.noRecords")}</p>
          )}
          <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
            {weekdayKeys.map((key) => (
              <p key={key} className="pb-1 text-center text-xs font-semibold text-muted">
                {t(`me.attendance.weekday.${key}`)}
              </p>
            ))}
            {weeks
              .flat()
              .map((day, index) =>
                day ? <DayCell key={day.date} day={day} /> : <span key={`pad-${index}`} aria-hidden />,
              )}
          </div>
        </GlassCard>

        <GlassCard padding="none" className="min-w-0 overflow-hidden">
          <CardHeader
            className="mb-0 items-center p-[22px]"
            title={t("me.attendance.records")}
            action={
              <Button variant="ghost" size="sm" disabled={records.length === 0} onClick={exportRecords}>
                <Download />
                {t("me.attendance.export")}
              </Button>
            }
          />
          <DataTable
            caption={t("me.attendance.records")}
            rows={records}
            rowKey={(record) => record.date}
            columns={[
              {
                key: "date",
                header: t("work.date"),
                cell: (record) => <span className="text-white">{formatShortDate(record.date)}</span>,
              },
              {
                key: "in",
                header: t("me.attendance.in"),
                cell: (record) => (
                  <span
                    className={cn(
                      dayKind(record, record.date, employee, settings, now.date) === "late" &&
                        "text-warning-text",
                    )}
                  >
                    {record.checkIn ? formatTime(record.checkIn) : DASH}
                  </span>
                ),
              },
              {
                key: "out",
                header: t("me.attendance.out"),
                cell: (record) => {
                  if (record.checkOut) return formatTime(record.checkOut);
                  if (record.checkIn && record.date === now.date) {
                    return (
                      <span className="flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
                        <span className="size-2 rounded-full bg-emerald-400 animate-pulse" />
                        Still in office
                      </span>
                    );
                  }
                  return DASH;
                },
              },
              {
                key: "worked",
                header: t("work.worked"),
                align: "right",
                cell: (record) => {
                  const minutes = workedMinutes(record, now.date, now.time);
                  return minutes ? formatDuration(minutes) : DASH;
                },
              },
              {
                key: "ot",
                header: t("me.attendance.ot"),
                align: "right",
                cell: (record) => {
                  const minutes = countedOvertime(record, employee);
                  return minutes ? <strong className="text-white">{formatDuration(minutes)}</strong> : DASH;
                },
              },
              {
                key: "status",
                header: t("common.status"),
                cell: (record) => (
                  <Badge tone={badgeTone[dayKind(record, record.date, employee, settings, now.date)]}>
                    {statusLabel(record)}
                  </Badge>
                ),
              },
              {
                key: "action",
                header: "Correction",
                align: "right",
                cell: (record) => (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      setReqModal({
                        date: record.date,
                        field: record.checkIn ? "logout" : "login",
                        time: record.checkIn ? "19:00" : "10:00",
                        reason: "",
                      })
                    }
                  >
                    Request
                  </Button>
                ),
              },
            ]}
          />
        </GlassCard>
      </div>

      {/* Submitted Correction Requests */}
      <GlassCard padding="none" className="mt-6">
        <CardHeader
          className="p-5"
          title="My Correction Requests"
          action={
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                setReqModal({
                  date: now.date,
                  field: "login",
                  time: "10:00",
                  reason: "",
                })
              }
            >
              <PlusCircle className="size-4" />
              New Correction Request
            </Button>
          }
        />
        {myCorrections.length === 0 ? (
          <div className="p-6 text-center text-xs text-muted">
            You have not submitted any attendance correction requests.
          </div>
        ) : (
          <DataTable
            caption="My Correction Requests"
            rows={myCorrections}
            rowKey={(c) => c.id}
            pageSize={5}
            columns={[
              {
                key: "date",
                header: "Date",
                cell: (c) => <span className="font-semibold text-white">{formatShortDate(c.workDate)}</span>,
              },
              {
                key: "field",
                header: "Field",
                cell: (c) => (
                  <Badge tone="info">
                    {c.field.toUpperCase()}
                  </Badge>
                ),
              },
              {
                key: "time",
                header: "Requested Time",
                cell: (c) => (
                  <span className="tabular font-medium text-white">
                    {c.oldTime ? `${c.oldTime} → ` : ""}{c.newTime}
                  </span>
                ),
              },
              {
                key: "reason",
                header: "Reason",
                cell: (c) => <span className="text-xs text-body">{c.reason}</span>,
              },
              {
                key: "status",
                header: "Status",
                cell: (c) => (
                  <Badge
                    tone={
                      c.status === "approved"
                        ? "success"
                        : c.status === "rejected"
                        ? "danger"
                        : "warning"
                    }
                  >
                    {c.status}
                  </Badge>
                ),
              },
              {
                key: "decision",
                header: "Review Details",
                cell: (c) => (
                  <span className="text-xs text-muted">
                    {c.decisionReason ? c.decisionReason : c.status === "pending" ? "Awaiting admin review" : "Decided"}
                  </span>
                ),
              },
            ]}
          />
        )}
      </GlassCard>

      {/* Request Correction Modal */}
      {reqModal && (
        <Dialog open onOpenChange={() => setReqModal(null)}>
          <DialogContent
            title="Request Attendance Correction"
            description="Submit a correction if a fingerprint punch was missed or recorded incorrectly."
          >
            <div className="flex flex-col gap-4 py-2">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="type-label mb-1.5 block">Date (YYYY-MM-DD)</label>
                  <Input
                    type="date"
                    value={reqModal.date}
                    onChange={(e) => setReqModal({ ...reqModal, date: e.target.value })}
                  />
                </div>
                <div>
                  <label className="type-label mb-1.5 block">Punch Field</label>
                  <select
                    className="flex h-11 w-full rounded-button border border-line-soft bg-navy/80 px-3.5 text-sm text-white focus:outline-none focus:ring-1 focus:ring-sky"
                    value={reqModal.field}
                    onChange={(e) =>
                      setReqModal({
                        ...reqModal,
                        field: e.target.value as "login" | "logout",
                      })
                    }
                  >
                    <option value="login">Login</option>
                    <option value="logout">Logout</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="type-label mb-1.5 block">Correct Time (HH:MM)</label>
                <Input
                  type="time"
                  value={reqModal.time}
                  onChange={(e) => setReqModal({ ...reqModal, time: e.target.value })}
                />
              </div>
              <div>
                <label className="type-label mb-1.5 block">
                  Reason for Request <span className="text-danger-text">* (Mandatory)</span>
                </label>
                <Input
                  required
                  placeholder="e.g. Fingerprint scanner failed to scan at 10:05 AM"
                  value={reqModal.reason}
                  onChange={(e) => setReqModal({ ...reqModal, reason: e.target.value })}
                />
              </div>
            </div>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setReqModal(null)}>
                Cancel
              </Button>
              <Button
                disabled={!reqModal.reason.trim() || !reqModal.time || reqMutation.isPending}
                onClick={() =>
                  reqMutation.mutate({
                    date: reqModal.date,
                    field: reqModal.field,
                    new_time: reqModal.time,
                    reason: reqModal.reason.trim(),
                  })
                }
              >
                Submit Request
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

function Stat({
  label,
  value,
  suffix,
  split = false,
  valueClassName,
  suffixClassName,
}: {
  label: string;
  value: string;
  suffix?: string;
  /** Draws the second word smaller ("10:00 AM"). */
  split?: boolean;
  valueClassName?: string;
  suffixClassName?: string;
}) {
  return (
    <GlassCard padding="sm" className="min-w-0">
      <p className="type-label">{label}</p>
      <p className="tabular mt-1 flex flex-wrap items-baseline gap-x-2 text-2xl font-bold tracking-tight text-white">
        {split ? (
          <SplitValue value={value} smallClassName="text-muted" />
        ) : (
          <span className={valueClassName}>{value}</span>
        )}
        {suffix && <span className={cn("text-sm font-medium text-muted", suffixClassName)}>{suffix}</span>}
      </p>
    </GlassCard>
  );
}

function DayCell({ day }: { day: CalendarDay }) {
  const style = kindStyle[day.kind];
  const label = day.isToday ? t("common.today") : style.label ? t(`me.attendance.legend.${style.label}`) : "";

  return (
    <div
      className={cn(
        "flex aspect-square min-h-11 flex-col justify-between overflow-hidden rounded-[10px] border p-1 sm:p-2.5",
        style.cell,
        day.isFuture && day.kind === "none" && "opacity-60",
        day.isToday && "border-2 border-sky bg-sky/15 text-white shadow-ring",
      )}
    >
      <span
        className={cn(
          "tabular text-xs font-semibold sm:text-sm",
          day.kind !== "none" && day.kind !== "off" && "text-white",
        )}
      >
        {day.day}
      </span>
      <span className="whitespace-nowrap text-[8px] font-semibold leading-[10px] sm:text-[11px] sm:leading-4">
        {label}
        {day.overtime && !day.isToday && <span className="block">· {t("me.attendance.ot")}</span>}
      </span>
    </div>
  );
}
