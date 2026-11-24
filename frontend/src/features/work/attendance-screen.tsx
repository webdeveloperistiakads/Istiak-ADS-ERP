"use client";

import { formatShortDate } from "@/lib/format";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarCheck,
  CheckCircle2,
  Clock3,
  Download,
  Edit2,
  LogOut,
  Palmtree,
  RefreshCw,
  UserMinus,
  XCircle,
} from "lucide-react";
import { DateRange } from "@/components/surface/date-range";
import { csvText, dateInRange } from "@/lib/logic/csv";
import { downloadCsv } from "@/lib/export";
import { PageHeader } from "@/components/shell/app-shell";
import { CardHeader, GlassCard, StatCard } from "@/components/surface/glass-card";
import { DataTable } from "@/components/surface/data-table";
import { Badge } from "@/components/surface/badge";
import { DatePicker } from "@/components/surface/date-picker";
import { Select } from "@/components/surface/select";
import { SegmentedControl } from "@/components/surface/segmented-control";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api/client";
import { addDays, formatDuration, formatTime } from "@/lib/format";
import { lateDeductionDays, latesTowardNextCut } from "@/lib/payroll";
import { todayDate } from "@/lib/clock";
import { isMockMode } from "@/lib/api/mode";
import { t } from "@/lib/i18n";
import type { AttendanceCorrection } from "@/types";
import { WorkBoundary } from "./boundary";
import { useWorkCommand } from "./hooks";
import { attendanceFlags } from "./logic";
import { lateRecords } from "@/lib/logic/admin-c";
import { CheckField, Person } from "./shared";
import { AttendanceCalendar } from "./attendance-calendar";

export function AttendanceScreen() {
  const queryClient = useQueryClient();
  const [period, setPeriod] = useState("yesterday");
  const [date, setDate] = useState(() => addDays(todayDate(), -1));
  const [department, setDepartment] = useState("all");
  const [flagsOnly, setFlagsOnly] = useState(false);
  const [view, setView] = useState<"table" | "calendar" | "corrections">("table");
  const sync = useWorkCommand();
  const [from, setFrom] = useState(() => addDays(todayDate(), -6));
  const [to, setTo] = useState(todayDate);

  const correctionsQuery = useQuery({
    queryKey: ["attendance", "corrections"],
    queryFn: () => api.attendance.corrections(),
  });
  const corrections = correctionsQuery.data ?? [];
  const pendingCount = corrections.filter((c) => c.status === "pending").length;

  const [editingRecord, setEditingRecord] = useState<{
    employeeId: string;
    employeeName: string;
    date: string;
    checkIn: string;
    checkOut: string;
    reason: string;
  } | null>(null);

  const [rejectingCorrection, setRejectingCorrection] = useState<{
    id: string;
    reason: string;
  } | null>(null);

  const editMutation = useMutation({
    mutationFn: (input: { employeeId: string; date: string; login_time?: string; logout_time?: string; reason: string }) =>
      api.attendance.edit(input.employeeId, input.date, {
        login_time: input.login_time || undefined,
        logout_time: input.logout_time || undefined,
        reason: input.reason,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["work"] });
      queryClient.invalidateQueries({ queryKey: ["attendance", "corrections"] });
      setEditingRecord(null);
    },
  });

  const approveMutation = useMutation({
    mutationFn: (correctionId: string) => api.attendance.approveCorrection(correctionId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["work"] });
      queryClient.invalidateQueries({ queryKey: ["attendance", "corrections"] });
    },
  });

  const rejectMutation = useMutation({
    mutationFn: (input: { id: string; reason: string }) => api.attendance.rejectCorrection(input.id, input.reason),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["attendance", "corrections"] });
      setRejectingCorrection(null);
    },
  });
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
                      {
                        value: "corrections",
                        label: pendingCount > 0 ? `Corrections (${pendingCount})` : "Corrections",
                      },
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
                        key: "source",
                        header: "Source",
                        cell: (r) => (
                          <Badge
                            tone={r.source === "admin_edit" ? "violet" : "neutral"}
                            title={
                              r.source === "admin_edit"
                                ? `${r.editedBy ? `By ${r.editedBy}: ` : ""}${r.editReason || ""}`
                                : "From biometric fingerprint punch"
                            }
                          >
                            {r.source === "admin_edit" ? "Edited by admin" : "Fingerprint"}
                          </Badge>
                        ),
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
                      {
                        key: "actions",
                        header: "Edit",
                        align: "right",
                        cell: (r) => (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                              setEditingRecord({
                                employeeId: r.employee.id,
                                employeeName: r.employee.fullName,
                                date: r.date,
                                checkIn: r.checkIn ?? "",
                                checkOut: r.checkOut ?? "",
                                reason: r.editReason ?? "",
                              })
                            }
                          >
                            <Edit2 className="size-4" />
                            Edit
                          </Button>
                        ),
                      },
                    ]}
                  />
                </GlassCard>
              </>
            )}

            {view === "corrections" && (
              <GlassCard padding="none">
                <CardHeader
                  className="p-5"
                  title="Employee Correction Requests"
                  action={
                    <span className="type-label">
                      {pendingCount} Pending · {corrections.length} Total
                    </span>
                  }
                />
                {corrections.length === 0 ? (
                  <div className="p-8 text-center">
                    <CheckCircle2 className="mx-auto size-8 text-success" />
                    <p className="mt-2 text-sm font-semibold text-white">No Correction Requests</p>
                    <p className="type-label mt-1 text-xs">
                      No employees have submitted attendance punch correction requests.
                    </p>
                  </div>
                ) : (
                  <DataTable
                    caption="Attendance Correction Requests"
                    rows={corrections}
                    rowKey={(r) => r.id}
                    pageSize={15}
                    columns={[
                      {
                        key: "employee",
                        header: "Employee",
                        cell: (r) => (
                          <div>
                            <p className="font-semibold text-white">{r.employeeName}</p>
                            <p className="type-label text-xs">{r.employeeId} · {r.department}</p>
                          </div>
                        ),
                      },
                      {
                        key: "date",
                        header: "Work Date",
                        cell: (r) => <span className="text-white">{formatShortDate(r.workDate)}</span>,
                      },
                      {
                        key: "field",
                        header: "Punch Field",
                        cell: (r) => (
                          <Badge tone="info">
                            {r.field.toUpperCase()}
                          </Badge>
                        ),
                      },
                      {
                        key: "change",
                        header: "Requested Change",
                        cell: (r) => (
                          <div className="text-xs">
                            <span className="text-muted line-through">{r.oldTime || "None"}</span>
                            {" → "}
                            <span className="font-bold text-sky">{r.newTime}</span>
                          </div>
                        ),
                      },
                      {
                        key: "reason",
                        header: "Reason",
                        cell: (r) => <span className="text-xs text-body">{r.reason}</span>,
                      },
                      {
                        key: "status",
                        header: "Status",
                        cell: (r) => (
                          <Badge
                            tone={
                              r.status === "approved"
                                ? "success"
                                : r.status === "rejected"
                                ? "danger"
                                : "warning"
                            }
                          >
                            {r.status === "admin_edit" ? "Admin Edit" : r.status}
                          </Badge>
                        ),
                      },
                      {
                        key: "actions",
                        header: "Actions",
                        align: "right",
                        cell: (r) =>
                          r.status === "pending" ? (
                            <div className="flex items-center justify-end gap-2">
                              <Button
                                variant="secondary"
                                size="sm"
                                disabled={approveMutation.isPending}
                                onClick={() => approveMutation.mutate(r.id)}
                              >
                                <CheckCircle2 className="size-4 text-success" />
                                Approve
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                disabled={rejectMutation.isPending}
                                onClick={() =>
                                  setRejectingCorrection({
                                    id: r.id,
                                    reason: "",
                                  })
                                }
                              >
                                <XCircle className="size-4 text-danger-text" />
                                Reject
                              </Button>
                            </div>
                          ) : (
                            <span className="text-xs text-muted">
                              {r.decidedBy ? `By ${r.decidedBy}` : "Completed"}
                            </span>
                          ),
                      },
                    ]}
                  />
                )}
              </GlassCard>
            )}

            {/* Edit Attendance Record Modal */}
            {editingRecord && (
              <Dialog open onOpenChange={() => setEditingRecord(null)}>
                <DialogContent
                  title={`Edit Attendance · ${editingRecord.employeeName}`}
                  description={`Manual correction for ${formatShortDate(editingRecord.date)}. This edit will set source to 'Edited by admin' and will never be overwritten by future syncs.`}
                >
                  <div className="flex flex-col gap-4 py-2">
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="type-label mb-1.5 block">Login Time (HH:MM)</label>
                        <Input
                          type="time"
                          value={editingRecord.checkIn}
                          onChange={(e) =>
                            setEditingRecord({ ...editingRecord, checkIn: e.target.value })
                          }
                        />
                      </div>
                      <div>
                        <label className="type-label mb-1.5 block">Logout Time (HH:MM)</label>
                        <Input
                          type="time"
                          value={editingRecord.checkOut}
                          onChange={(e) =>
                            setEditingRecord({ ...editingRecord, checkOut: e.target.value })
                          }
                        />
                      </div>
                    </div>
                    <div>
                      <label className="type-label mb-1.5 block">
                        Reason for Edit <span className="text-danger-text">* (Mandatory)</span>
                      </label>
                      <Input
                        required
                        placeholder="e.g. Employee was present on client site, terminal punch missed"
                        value={editingRecord.reason}
                        onChange={(e) =>
                          setEditingRecord({ ...editingRecord, reason: e.target.value })
                        }
                      />
                    </div>
                  </div>
                  <DialogFooter>
                    <Button variant="secondary" onClick={() => setEditingRecord(null)}>
                      Cancel
                    </Button>
                    <Button
                      disabled={!editingRecord.reason.trim() || editMutation.isPending}
                      onClick={() =>
                        editMutation.mutate({
                          employeeId: editingRecord.employeeId,
                          date: editingRecord.date,
                          login_time: editingRecord.checkIn || undefined,
                          logout_time: editingRecord.checkOut || undefined,
                          reason: editingRecord.reason.trim(),
                        })
                      }
                    >
                      Save Correction
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            )}

            {/* Reject Correction Modal */}
            {rejectingCorrection && (
              <Dialog open onOpenChange={() => setRejectingCorrection(null)}>
                <DialogContent
                  title="Reject Attendance Correction"
                  description="Provide a reason for rejecting the employee's correction request."
                >
                  <div className="flex flex-col gap-4 py-2">
                    <div>
                      <label className="type-label mb-1.5 block">Reason</label>
                      <Input
                        autoFocus
                        placeholder="e.g. Punch timestamp verified against security logs"
                        value={rejectingCorrection.reason}
                        onChange={(e) =>
                          setRejectingCorrection({
                            ...rejectingCorrection,
                            reason: e.target.value,
                          })
                        }
                      />
                    </div>
                  </div>
                  <DialogFooter>
                    <Button variant="secondary" onClick={() => setRejectingCorrection(null)}>
                      Cancel
                    </Button>
                    <Button
                      variant="danger"
                      disabled={rejectMutation.isPending}
                      onClick={() =>
                        rejectMutation.mutate({
                          id: rejectingCorrection.id,
                          reason: rejectingCorrection.reason.trim(),
                        })
                      }
                    >
                      Reject Request
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            )}
          </>
        );
      }}
    </WorkBoundary>
  );
}
