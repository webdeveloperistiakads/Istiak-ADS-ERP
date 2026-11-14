"use client";

import { formatShortDate } from "@/lib/format";
import { useState } from "react";
import { Clock3, Users, Hourglass, Star, Download } from "lucide-react";
import { DateRange } from "@/components/surface/date-range";
import { csvText, dateInRange } from "@/lib/logic/csv";
import { downloadCsv } from "@/lib/export";
import { todayDate } from "@/lib/clock";
import { PageHeader } from "@/components/shell/app-shell";
import { GlassCard, StatCard } from "@/components/surface/glass-card";
import { DataTable } from "@/components/surface/data-table";
import { Badge, PointsBadge } from "@/components/surface/badge";
import { SegmentedControl } from "@/components/surface/segmented-control";
import { Select } from "@/components/surface/select";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { addDays, formatDuration, formatTime } from "@/lib/format";
import { t } from "@/lib/i18n";
import { WorkBoundary } from "./boundary";
import { useWorkCommand } from "./hooks";
import { overtimeMinutes, overtimePoints, periodContains } from "./logic";
import { Person } from "./shared";

export function OvertimeScreen() {
  const [period, setPeriod] = useState("weekly");
  const [employee, setEmployee] = useState("all");
  const [selected, setSelected] = useState<string[]>([]);
  const save = useWorkCommand();
  const [from, setFrom] = useState(() => addDays(todayDate(), -6));
  const [to, setTo] = useState(todayDate);
  return (
    <WorkBoundary>
      {({ data, employees, departments }) => {
        const rows = data.overtime.filter(
          (r) =>
            (period === "custom" ? dateInRange(r.date, from, to) : periodContains(r.date, period)) &&
            (employee === "all" || r.employeeId === employee),
        );
        const pending = rows.filter((r) => r.status === "pending");
        const ids = selected.filter((id) => pending.some((r) => r.id === id));
        // Points a still-pending row would propose, after the day's approved overtime.
        const pendingPoints = (row: (typeof rows)[number]) => {
          const approvedMinutes = data.overtime
            .filter(
              (other) =>
                other.employeeId === row.employeeId && other.date === row.date && other.status === "approved",
            )
            .reduce((sum, other) => sum + overtimeMinutes(other), 0);
          return overtimePoints(overtimeMinutes(row), approvedMinutes);
        };
        const decide = (rowIds: string[], status: "approved" | "rejected") =>
          save.mutate(
            {
              kind: "overtime",
              ids: rowIds,
              status,
            },
            {
              onSuccess: () => setSelected([]),
            },
          );
        return (
          <>
            <PageHeader
              breadcrumb={t("work.breadcrumb")}
              title={t("nav.overtime")}
              subtitle={t("phase8.kpi.overtimeNote")}
              actions={
                <div className="flex flex-wrap gap-3">
                  <SegmentedControl
                    aria-label={t("work.period")}
                    value={period}
                    onChange={(v) => {
                      setPeriod(v);
                      setSelected([]);
                    }}
                    options={[
                      {
                        value: "weekly",
                        label: t("work.thisWeek"),
                      },
                      {
                        value: "monthly",
                        label: t("work.thisMonth"),
                      },
                      { value: "custom", label: t("qa.custom") },
                    ]}
                  />
                  <Button
                    variant="secondary"
                    disabled={!rows.length}
                    onClick={() =>
                      downloadCsv(
                        csvText([
                          [
                            t("people.employee"),
                            t("work.date"),
                            t("work.officeEnd"),
                            t("work.checkOut"),
                            t("nav.overtime"),
                            t("work.reasonTask"),
                            t("work.count"),
                            t("work.approval"),
                          ],
                          ...rows.map((r) => [
                            employees.find((e) => e.id === r.employeeId)?.fullName ?? r.employeeId,
                            r.date,
                            r.officeEnd,
                            r.checkOut,
                            formatDuration(overtimeMinutes(r)),
                            r.reason,
                            r.awarded,
                            r.status === "pending" ? t("phase8.kpi.pending") : t(`work.${r.status}`),
                          ]),
                        ]),
                        "IstiakAds_Overtime.csv",
                      )
                    }
                  >
                    <Download />
                    {t("dashboard.export")}
                  </Button>
                </div>
              }
            />
            {period === "custom" && (
              <GlassCard>
                <DateRange from={from} to={to} onFrom={setFrom} onTo={setTo} />
              </GlassCard>
            )}
            <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard
                icon={<Clock3 />}
                label={t("work.totalOvertime")}
                value={formatDuration(rows.reduce((sum, r) => sum + overtimeMinutes(r), 0))}
              />
              <StatCard
                icon={<Users />}
                label={t("work.peopleOvertime")}
                value={new Set(rows.map((r) => r.employeeId)).size}
                valueSuffix={"/ " + employees.length}
              />
              <StatCard
                icon={<Hourglass />}
                tone="warning"
                label={t("work.waiting")}
                value={pending.length}
                hint={t("work.approveHint")}
              />
              <StatCard
                icon={<Star />}
                tone="success"
                label={t("work.overtimePoints")}
                value={"+" + rows.reduce((sum, r) => sum + r.awarded, 0)}
                hint={t("work.overtimeRule")}
              />
            </div>
            <GlassCard padding="none">
              <div className="flex flex-wrap items-center justify-between gap-3 p-4">
                <Select
                  className="w-full sm:w-64"
                  aria-label={t("work.assignee")}
                  value={employee}
                  onChange={(v) => {
                    setEmployee(v);
                    setSelected([]);
                  }}
                  options={[
                    {
                      value: "all",
                      label: t("people.all"),
                    },
                    ...employees.map((e) => ({
                      value: e.id,
                      label: e.fullName,
                    })),
                  ]}
                />
                <Button
                  variant="secondary"
                  disabled={!ids.length || save.isPending}
                  onClick={() => decide(ids, "approved")}
                >
                  {t("work.approveSelected", {
                    count: ids.length,
                  })}
                </Button>
              </div>
              {save.error && (
                <p role="alert" className="px-4 text-danger-text">
                  {save.error.message}
                </p>
              )}
              <DataTable
                key={period + employee}
                caption={t("nav.overtime")}
                rows={rows}
                rowKey={(r) => r.id}
                pageSize={9}
                columns={[
                  {
                    key: "select",
                    header: t("people.actions"),
                    cell: (r) => (
                      <Checkbox
                        aria-label={t("work.selectRow", {
                          name: employees.find((e) => e.id === r.employeeId)?.fullName ?? r.employeeId,
                          date: r.date,
                        })}
                        disabled={r.status !== "pending" || save.isPending}
                        checked={ids.includes(r.id)}
                        onCheckedChange={(v) =>
                          setSelected(v ? [...ids, r.id] : ids.filter((id) => id !== r.id))
                        }
                      />
                    ),
                  },
                  {
                    key: "employee",
                    header: t("people.employee"),
                    sortValue: (r) => employees.find((e) => e.id === r.employeeId)?.fullName ?? "",
                    cell: (r) => {
                      const e = employees.find((e) => e.id === r.employeeId);
                      return (
                        <Person
                          employee={e}
                          department={departments.find((d) => d.id === e?.departmentId)?.name}
                        />
                      );
                    },
                  },
                  {
                    key: "date",
                    header: t("work.date"),
                    sortValue: (r) => r.date,
                    cell: (r) => formatShortDate(r.date),
                  },
                  {
                    key: "end",
                    header: t("work.officeEnd"),
                    cell: (r) => formatTime(r.officeEnd),
                  },
                  {
                    key: "checkout",
                    header: t("work.checkOut"),
                    cell: (r) => formatTime(r.checkOut),
                  },
                  {
                    key: "minutes",
                    header: t("nav.overtime"),
                    sortValue: overtimeMinutes,
                    cell: (r) => formatDuration(overtimeMinutes(r)),
                  },
                  {
                    key: "reason",
                    header: t("work.reasonTask"),
                    cell: (r) => <p className="max-w-56 whitespace-normal py-3">{r.reason}</p>,
                  },
                  {
                    key: "points",
                    header: t("work.count"),
                    cell: (r) =>
                      r.kpiStatus === "rejected" ? (
                        <Badge tone="danger">{t("phase8.kpi.rejected")}</Badge>
                      ) : r.proposedPoints && !r.awarded ? (
                        <span className="type-label">
                          {t("phase8.kpi.proposed", { count: r.proposedPoints })}
                        </span>
                      ) : (
                        <PointsBadge points={r.status === "pending" ? pendingPoints(r) : r.awarded} />
                      ),
                  },
                  {
                    key: "approval",
                    header: t("work.approval"),
                    cell: (r) =>
                      r.status === "pending" ? (
                        <div className="flex gap-2">
                          <Button
                            size="sm"
                            disabled={save.isPending}
                            onClick={() => decide([r.id], "approved")}
                          >
                            {t("work.approve")}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={save.isPending}
                            onClick={() => decide([r.id], "rejected")}
                          >
                            {t("work.reject")}
                          </Button>
                        </div>
                      ) : (
                        <Badge tone={r.status === "approved" ? "success" : "danger"}>
                          {t(`work.${r.status}`)}
                        </Badge>
                      ),
                  },
                ]}
              />
              <div className="border-t border-line-soft p-4">
                <label className="flex items-center gap-2 text-xs">
                  <Checkbox
                    aria-label={t("work.selectAll")}
                    checked={pending.length > 0 && ids.length === pending.length}
                    disabled={!pending.length || save.isPending}
                    onCheckedChange={(v) => setSelected(v ? pending.map((r) => r.id) : [])}
                  />
                  {t("work.selectAll")}
                </label>
              </div>
            </GlassCard>
          </>
        );
      }}
    </WorkBoundary>
  );
}
