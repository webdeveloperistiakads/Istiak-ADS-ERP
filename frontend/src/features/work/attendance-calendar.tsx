"use client";

import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { useState } from "react";
import { Avatar } from "@/components/surface/avatar";
import { Badge, type BadgeTone } from "@/components/surface/badge";
import { CardHeader, GlassCard } from "@/components/surface/glass-card";
import { QueryState } from "@/components/surface/query-state";
import { Select } from "@/components/surface/select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { CalendarEmployee } from "@/lib/api/phase8-types";
import { todayDate } from "@/lib/clock";
import { formatDate, parseDate } from "@/lib/format";
import { useAttendanceCalendar } from "@/lib/hooks/use-leave";
import { t } from "@/lib/i18n";
import { monthLabel } from "@/lib/logic/admin-c";
import { calendarCell, type CalendarCellKind, monthDates } from "@/lib/logic/leave";
import { shiftMonth } from "@/lib/logic/me";
import { cn } from "@/lib/utils";
import type { AttendanceRecord, CompanySettings, Department } from "@/types";

const cellStyle: Record<CalendarCellKind, string> = {
  present: "border-sky/40 bg-sky/15 text-sky-text",
  late: "border-warning/50 bg-warning/15 text-warning-text",
  absent: "border-danger/50 bg-danger/15 text-danger-text",
  leave: "border-violet/50 bg-violet/15 text-violet-text",
  off: "border-dashed border-white/15 bg-white/[0.03] text-muted",
  pre: "border-transparent text-muted",
  future: "border-dashed border-white/10",
  none: "border-dashed border-white/10 text-muted",
};

const badgeTone: Record<CalendarCellKind, BadgeTone> = {
  present: "info",
  late: "warning",
  absent: "danger",
  leave: "violet",
  off: "neutral",
  pre: "neutral",
  future: "neutral",
  none: "neutral",
};

const legend: CalendarCellKind[] = ["present", "late", "absent", "leave", "off", "pre"];

/** Admin calendar: every employee by name, one column per day of the month. */
export function AttendanceCalendar({
  departments,
  settings,
}: {
  departments: Department[];
  settings: CompanySettings;
}) {
  const today = todayDate();
  const currentMonth = today.slice(0, 7);
  const [month, setMonth] = useState(currentMonth);
  const [department, setDepartment] = useState("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [selectedDate, setSelectedDate] = useState(today);

  const query = useAttendanceCalendar(month, {
    departmentId: department === "all" ? undefined : department,
    search,
    page,
  });
  const result = query.data;
  const view = result?.items[0];
  const dates = monthDates(month);
  const shownDate = selectedDate.startsWith(month) ? selectedDate : dates[0];

  function changeMonth(next: string) {
    setMonth(next);
    setPage(1);
  }

  function kindOf(employee: CalendarEmployee, records: AttendanceRecord[], date: string) {
    const record = records.find((item) => item.employeeId === employee.id && item.date === date);
    return calendarCell(record, date, employee, settings, today);
  }

  const from = result ? (result.page - 1) * result.pageSize + 1 : 0;
  const to = result ? Math.min(result.total, result.page * result.pageSize) : 0;
  const lastPage = result ? Math.max(1, Math.ceil(result.total / result.pageSize)) : 1;

  return (
    <>
      <GlassCard surface="tint" className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="icon"
            aria-label={t("common.previousMonth")}
            onClick={() => changeMonth(shiftMonth(month, -1))}
          >
            <ChevronLeft />
          </Button>
          <p aria-live="polite" className="min-w-32 text-center text-sm font-semibold text-white">
            {monthLabel(month)}
          </p>
          <Button
            variant="secondary"
            size="icon"
            aria-label={t("common.nextMonth")}
            onClick={() => changeMonth(shiftMonth(month, 1))}
          >
            <ChevronRight />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={month === currentMonth}
            onClick={() => changeMonth(currentMonth)}
          >
            {t("phase8.calendar.thisMonth")}
          </Button>
        </div>
        <Select
          className="w-full sm:w-56"
          aria-label={t("people.department")}
          value={department}
          onChange={(value) => {
            setDepartment(value);
            setPage(1);
          }}
          options={[
            { value: "all", label: t("people.allDepartments") },
            ...departments.map((item) => ({ value: item.id, label: item.name })),
          ]}
        />
        <Input
          className="w-full sm:w-64"
          icon={<Search />}
          aria-label={t("phase8.leave.searchName")}
          placeholder={t("phase8.leave.searchName")}
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setPage(1);
          }}
        />
      </GlassCard>

      {query.error && <QueryState error={query.error} retry={() => void query.refetch()} />}
      {!view && !query.error && <QueryState />}

      {view && result && (
        <GlassCard className="min-w-0">
          <CardHeader
            className="flex-col sm:flex-row"
            title={monthLabel(month)}
            action={
              <ul className="flex flex-wrap gap-x-3 gap-y-1 sm:justify-end">
                {legend.map((kind) => (
                  <li key={kind} className="flex items-center gap-1.5 text-xs text-body">
                    <span className={cn("rounded border px-1 text-[10px] font-bold", cellStyle[kind])}>
                      {t(`phase8.calendar.code.${kind}`)}
                    </span>
                    {t(`phase8.calendar.label.${kind}`)}
                  </li>
                ))}
              </ul>
            }
          />
          {!view.records.length && <p className="type-label mb-3">{t("phase8.calendar.noRecords")}</p>}
          <div className="overflow-x-auto">
            <table className="border-separate border-spacing-1 text-xs">
              <caption className="sr-only">
                {t("phase8.calendar.caption", { month: monthLabel(month) })}
              </caption>
              <thead>
                <tr>
                  <th
                    scope="col"
                    className="sticky left-0 z-10 min-w-44 bg-navy-light px-2 text-left font-semibold text-muted"
                  >
                    {t("people.name")}
                  </th>
                  {dates.map((date) => (
                    <th key={date} scope="col" className="p-0 font-semibold">
                      <button
                        type="button"
                        aria-label={t("phase8.calendar.day", { date: formatDate(date) })}
                        aria-pressed={date === shownDate}
                        onClick={() => setSelectedDate(date)}
                        className={cn(
                          "tabular flex h-11 w-9 items-center justify-center rounded-md text-muted hover:text-white",
                          date === today && "text-sky-text",
                          date === shownDate && "bg-sky/20 text-white",
                        )}
                      >
                        {parseDate(date).getDate()}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {view.employees.map((employee) => (
                  <tr key={employee.id}>
                    <th
                      scope="row"
                      className="sticky left-0 z-10 bg-navy-light px-2 py-1 text-left font-normal"
                    >
                      <span className="flex items-center gap-2">
                        <Avatar name={employee.fullName} tone={employee.avatarTone} size="sm" />
                        <span className="whitespace-nowrap text-[13px] font-semibold text-white">
                          {employee.fullName}
                        </span>
                      </span>
                    </th>
                    {dates.map((date) => {
                      const kind = kindOf(employee, view.records, date);
                      return (
                        <td key={date} className="p-0">
                          <span
                            title={`${employee.fullName} · ${formatDate(date)} · ${t(`phase8.calendar.label.${kind}`)}`}
                            className={cn(
                              "flex h-8 w-9 items-center justify-center rounded-md border text-[10px] font-bold",
                              cellStyle[kind],
                            )}
                          >
                            {t(`phase8.calendar.code.${kind}`)}
                            <span className="sr-only">{t(`phase8.calendar.label.${kind}`)}</span>
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <p className="type-label">{t("phase8.calendar.roster", { from, to, total: result.total })}</p>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                size="icon-sm"
                aria-label={t("table.previous")}
                disabled={result.page <= 1}
                onClick={() => setPage(result.page - 1)}
              >
                <ChevronLeft />
              </Button>
              <Button
                variant="secondary"
                size="icon-sm"
                aria-label={t("table.next")}
                disabled={result.page >= lastPage}
                onClick={() => setPage(result.page + 1)}
              >
                <ChevronRight />
              </Button>
            </div>
          </div>
        </GlassCard>
      )}

      {view && (
        <GlassCard>
          <CardHeader
            title={t("phase8.calendar.dayList", { date: formatDate(shownDate) })}
            subtitle={t("phase8.calendar.pickDay")}
          />
          <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {view.employees.map((employee) => {
              const kind = kindOf(employee, view.records, shownDate);
              return (
                <li
                  key={employee.id}
                  className="flex items-center justify-between gap-3 rounded-button border border-line-soft px-3 py-2"
                >
                  <span className="truncate text-sm font-semibold text-white">{employee.fullName}</span>
                  <Badge tone={badgeTone[kind]}>{t(`phase8.calendar.label.${kind}`)}</Badge>
                </li>
              );
            })}
          </ul>
        </GlassCard>
      )}
    </>
  );
}
