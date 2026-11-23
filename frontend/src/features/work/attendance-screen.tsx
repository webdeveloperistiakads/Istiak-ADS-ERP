"use client";

import { formatShortDate } from "@/lib/format";
import { useState } from "react";
import { CalendarCheck, Clock3, LogOut, UserMinus, Palmtree, RefreshCw, Download } from "lucide-react";
import { DateRange } from "@/components/surface/date-range";
import { csvText, dateInRange } from "@/lib/logic/csv";
import { downloadCsv } from "@/lib/export";
import { PageHeader } from "@/components/shell/app-shell";
import { GlassCard, StatCard } from "@/components/surface/glass-card";
import { DataTable } from "@/components/surface/data-table";
import { Badge } from "@/components/surface/badge";
import { DatePicker } from "@/components/surface/date-picker";
import { Select } from "@/components/surface/select";
import { SegmentedControl } from "@/components/surface/segmented-control";
import { Button } from "@/components/ui/button";
import { addDays, formatDuration, formatTime } from "@/lib/format";
import { lateDeductionDays, latesTowardNextCut } from "@/lib/payroll";
import { todayDate } from "@/lib/clock";
import { isMockMode } from "@/lib/api/mode";
import { t } from "@/lib/i18n";
import { WorkBoundary } from "./boundary";
import { useWorkCommand } from "./hooks";
import { attendanceFlags } from "./logic";
import { lateRecords } from "@/lib/logic/admin-c";
import { CheckField, Person } from "./shared";
import { AttendanceCalendar } from "./attendance-calendar";

export function AttendanceScreen() {
  const [period, setPeriod] = useState("yesterday");
  const [date, setDate] = useState(() => addDays(todayDate(), -1));
  const [department, setDepartment] = useState("all");
  const [flagsOnly, setFlagsOnly] = useState(false);
  const [view, setView] = useState<"table" | "calendar">("table");
  const sync = useWorkCommand();
  const [from, setFrom] = useState(() => addDays(todayDate(), -6));
  const [to, setTo] = useState(todayDate);
  return (
    <WorkBoundary>
      {({ data, employees, departments, settings }) => {
        const enriched = data.attendance.flatMap((r) => {
          const employee = employees.find((e) => e.id === r.employeeId);
          return employee
            ? [
                {
                  ...r,
                  employee,
                  flags: attendanceFlags(r, employee, settings),
                },
              ]
            : [];
        });
        const today = todayDate();
        const inPeriod = (recordDate: string) => {
          if (period === "custom") return dateInRange(recordDate, from, to);
          if (period === "week") return recordDate >= addDays(today, -3) && recordDate <= today;
          if (period === "month")
            return recordDate.startsWith(isMockMode ? "2026-11" : todayDate().slice(0, 7));
          return recordDate === date;
        };
        const rows = enriched.filter(
          (r) => (department === "all" || r.employee.departmentId === department) && inPeriod(r.date),
        );
        const filtered = rows.filter(
          (r) => !flagsOnly || r.flags.late || r.flags.early || r.flags.overtime || r.flags.noPunch,
        );
        const present = rows.filter((r) => r.checkIn).length,
          late = rows.filter((r) => r.flags.late).length,
          early = rows.filter((r) => r.flags.early).length;
        return (
          <>
            <PageHeader
              breadcrumb={t("work.breadcrumb")}
              title={t("nav.attendance")}
              subtitle={t("work.attendanceIntro", {
                time: formatTime(data.lastSync),
              })}
              actions={
                <>
                  <SegmentedControl
                    aria-label={t("phase8.calendar.view")}
                    value={view}
                    onChange={setView}
                    options={[
                      { value: "table", label: t("phase8.calendar.table") },
                      { value: "calendar", label: t("phase8.calendar.calendar") },
                    ]}
                  />
                  <Button
                    variant="secondary"
                    disabled={sync.isPending}
                    onClick={() =>
                      sync.mutate({
                        kind: "sync",
                      })
                    }
                  >
                    <RefreshCw />
                    {t("work.sync")}
                  </Button>
                  {view === "table" && (
                    <Button
                      variant="secondary"
                      disabled={!filtered.length}
                      onClick={() =>
                        downloadCsv(
                          csvText([
                            [
                              t("people.employee"),
                              t("work.date"),
                              t("work.checkIn"),
                              t("work.checkOut"),
                              t("work.worked"),
                              t("work.status"),
                            ],
                            ...filtered.map((r) => [
                              r.employee.fullName,
                              r.date,
                              r.checkIn ?? "",
                              r.checkOut ?? "",
                              formatDuration(r.flags.worked),
                              r.status === "leave"
                                ? t("phase8.leave.paid")
                                : r.status === "weekly_off"
                                  ? t("dashboard.weeklyOff")
                                  : t(`status.attendance.${r.status}`),
                            ]),
                          ]),
                          "IstiakAds_Attendance.csv",
                        )
                      }
                    >
                      <Download />
                      {t("dashboard.export")}
                    </Button>
                  )}
                </>
              }
            />
            {view === "calendar" ? (
              <AttendanceCalendar departments={departments} settings={settings} />
            ) : (
              <>
                <GlassCard surface="tint" className="flex flex-wrap items-center gap-3">
                  <SegmentedControl
                    className="max-w-full flex-wrap"
                    aria-label={t("work.period")}
                    value={period}
                    onChange={(v) => {
                      setPeriod(v);
                      if (v === "today") setDate(today);
                      if (v === "yesterday") setDate(addDays(today, -1));
                    }}
                    options={[
                      {
                        value: "today",
                        label: t("common.today"),
                      },
                      {
                        value: "yesterday",
                        label: t("work.yesterday"),
                      },
                      {
                        value: "week",
                        label: t("work.thisWeek"),
                      },
                      {
                        value: "month",
                        label: t("work.thisMonth"),
                      },
                      { value: "custom", label: t("qa.custom") },
                    ]}
                  />
                  {period === "custom" && <DateRange from={from} to={to} onFrom={setFrom} onTo={setTo} />}
                  {period !== "custom" && (
                    <DatePicker
                      className="w-full sm:w-56"
                      aria-label={t("work.date")}
                      value={date}
                      onChange={(v) => {
                        setDate(v);
                        setPeriod(v === today ? "today" : v === addDays(today, -1) ? "yesterday" : "date");
                      }}
                    />
                  )}
                  <Select
                    className="w-full sm:w-52"
                    aria-label={t("people.department")}
                    value={department}
                    onChange={setDepartment}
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
                  <CheckField
                    id="flags-only"
                    label={t("work.flagsOnly")}
                    checked={flagsOnly}
                    onChange={setFlagsOnly}
                  />
                </GlassCard>
                {sync.error && <p role="alert">{sync.error.message}</p>}
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
                  <StatCard
                    icon={<CalendarCheck />}
                    tone="success"
                    label={t("work.present")}
                    value={present}
                    trend={rows.length ? Math.round((present / rows.length) * 100) + "%" : "0%"}
                  />
                  <StatCard icon={<Clock3 />} tone="warning" label={t("work.lateArrivals")} value={late} />
                  <StatCard icon={<LogOut />} tone="warning" label={t("work.earlyLeaves")} value={early} />
                  <StatCard
                    icon={<UserMinus />}
                    tone="danger"
                    label={t("work.absent")}
                    value={rows.filter((r) => r.flags.noPunch).length}
                  />
                  <StatCard
                    icon={<Palmtree />}
                    label={t("work.onLeave")}
                    value={rows.filter((r) => r.status === "leave").length}
                  />
                </div>
                <GlassCard padding="none">
                  <DataTable
                    key={period + date + department + flagsOnly}
                    caption={t("nav.attendance")}
                    rows={filtered}
                    rowKey={(r) => r.employeeId + r.date}
                    pageSize={10}
                    columns={[
                      {
                        key: "employee",
                        header: t("people.employee"),
                        sortValue: (r) => r.employee.fullName,
                        cell: (r) => (
                          <Person
                            employee={r.employee}
                            department={departments.find((d) => d.id === r.employee.departmentId)?.name}
                          />
                        ),
                      },
                      {
                        key: "date",
                        header: t("work.date"),
                        sortValue: (r) => r.date,
                        cell: (r) => formatShortDate(r.date),
                      },
                      {
                        key: "office",
                        header: t("people.hours"),
                        cell: (r) => r.employee.officeStart + "–" + r.employee.officeEnd,
                      },
                      {
                        key: "in",
                        header: t("work.checkIn"),
                        sortValue: (r) => r.checkIn ?? "",
                        cell: (r) => (r.checkIn ? formatTime(r.checkIn) : "—"),
                      },
                      {
                        key: "out",
                        header: t("work.checkOut"),
                        cell: (r) => (r.checkOut ? formatTime(r.checkOut) : "—"),
                      },
                      {
                        key: "worked",
                        header: t("work.worked"),
                        sortValue: (r) => r.flags.worked,
                        cell: (r) => (r.flags.worked ? formatDuration(r.flags.worked) : "—"),
                      },
                      {
                        key: "flags",
                        header: t("work.flags"),
                        cell: (r) => (
                          <div className="flex flex-wrap gap-1 py-2">
                            {r.flags.late > 0 && (
                              <Badge tone="warning">
                                {t("work.lateFlag", {
                                  minutes: r.flags.late,
                                })}
                              </Badge>
                            )}
                            {r.flags.early > 0 && (
                              <Badge tone="warning">
                                {t("work.earlyFlag", {
                                  minutes: r.flags.early,
                                })}
                              </Badge>
                            )}
                            {r.flags.overtime > 0 && (
                              <Badge tone="info">
                                {t("work.otFlag", {
                                  time: formatDuration(r.flags.overtime),
                                })}
                              </Badge>
                            )}
                            {r.flags.noPunch && <Badge tone="danger">{t("work.noPunch")}</Badge>}
                          </div>
                        ),
                      },
                      {
                        key: "status",
                        header: t("work.status"),
                        cell: (r) => (
                          <Badge
                            tone={
                              r.status === "leave"
                                ? "violet"
                                : r.status === "weekly_off"
                                  ? "neutral"
                                  : r.flags.noPunch
                                    ? "danger"
                                    : r.flags.late
                                      ? "warning"
                                      : "success"
                            }
                          >
                            {t(
                              r.status === "leave"
                                ? "work.onLeave"
                                : r.status === "weekly_off"
                                  ? "dashboard.weeklyOff"
                                  : r.flags.noPunch
                                    ? "work.absent"
                                    : r.flags.late
                                      ? "status.attendance.late"
                                      : "work.present",
                            )}
                          </Badge>
                        ),
                      },
                      {
                        key: "lates",
                        header: t("work.lateCount"),
                        sortValue: (r) =>
                          lateRecords(data.attendance, r.employee, r.date.slice(0, 7), settings).length,
                        cell: (r) => {
                          const count = lateRecords(
                            data.attendance,
                            r.employee,
                            r.date.slice(0, 7),
                            settings,
                          ).length;
                          return (
                            <div>
                              {count}
                              {latesTowardNextCut(count, settings) > 0 && (
                                <p className="type-label text-xs text-warning-text">
                                  {t("work.nextCut", {
                                    count: settings.latesPerDeduction - latesTowardNextCut(count, settings),
                                  })}
                                </p>
                              )}
                            </div>
                          );
                        },
                      },
                      {
                        key: "deducted",
                        header: t("work.daysDeducted"),
                        cell: (r) =>
                          lateDeductionDays(
                            lateRecords(data.attendance, r.employee, r.date.slice(0, 7), settings).length,
                            settings,
                          ),
                      },
                    ]}
                  />
                </GlassCard>
              </>
            )}
          </>
        );
      }}
    </WorkBoundary>
  );
}
