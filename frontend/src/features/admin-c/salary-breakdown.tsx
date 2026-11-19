"use client";

import { formatDayMonth } from "@/lib/format";

import { formatShortDate } from "@/lib/format";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Download, Plus, Users } from "lucide-react";
import { PageHeader } from "@/components/shell/app-shell";
import { Badge, PointsBadge } from "@/components/surface/badge";
import { CardHeader, GlassCard } from "@/components/surface/glass-card";
import { DataTable } from "@/components/surface/data-table";
import { EmptyState } from "@/components/surface/empty-state";
import { useToast } from "@/components/surface/toast";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { ManualPointsForm } from "@/components/surface/manual-points-modal";
import { formatBdt, formatNumber, formatSigned, formatTime } from "@/lib/format";
import { pointsToBdt, latesTowardNextCut } from "@/lib/payroll";
import { MOCK_MONTH, todayDate } from "@/lib/clock";
import { isMockMode } from "@/lib/api/mode";
import { t } from "@/lib/i18n";
import { AdminBoundary } from "./boundary";
import { lateGroups, lateRecords, monthLabel, payrollRows } from "./logic";

export function SalaryBreakdown() {
  const params = useSearchParams();
  const id = params.get("id");
  const liveMonth = isMockMode ? MOCK_MONTH : todayDate().slice(0, 7);
  const value = params.get("month") ?? liveMonth;
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(value) ? value : liveMonth;
  const [adjusting, setAdjusting] = useState(false);
  const toast = useToast();
  return (
    <AdminBoundary>
      {({ admin, data, employees, departments }) => {
        const employee = employees.find((item) => item.id === id);
        if (!employee)
          return (
            <EmptyState
              icon={<Users />}
              title={t("people.missing")}
              action={
                <Button asChild>
                  <Link href="/admin/salary/">{t("nav.salary")}</Link>
                </Button>
              }
            />
          );
        const row = payrollRows(employees, data, admin, month).find(
          (item) => item.employeeId === employee.id,
        )!;
        const finalized = admin.finalized.find((item) => item.month === month);
        const policy = finalized?.policy ?? admin.settings;
        const points = (finalized?.points ?? data.points)
          .filter((item) => item.employeeId === employee.id && item.date.startsWith(month))
          .sort((a, b) => a.date.localeCompare(b.date));
        const lates = lateRecords(finalized?.attendance ?? data.attendance, employee, month, policy);
        const groups = lateGroups(lates, row.base, policy);
        const partial = latesTowardNextCut(row.lateDays, policy);
        const equation = [
          {
            label: t("adminC.baseSalary"),
            amount: row.base,
            sign: "",
          },
          {
            label: t("adminC.bonus"),
            amount: row.bonus,
            sign: "+",
          },
          {
            label: t("adminC.pointDed"),
            amount: row.pointDeductions,
            sign: "−",
          },
          {
            label: t("adminC.lateDed"),
            amount: row.lateDeductions,
            sign: "−",
          },
          {
            label: t("adminC.net"),
            amount: row.net,
            sign: "=",
          },
        ];
        return (
          <>
            <PageHeader
              breadcrumb={t("adminC.salaryBreakdown")}
              title={t("adminC.breakdownTitle", {
                name: employee.fullName,
                month: monthLabel(month),
              })}
              subtitle={
                employee.id +
                " · " +
                departments.find((item) => item.id === employee.departmentId)?.name +
                " · " +
                t("adminC.dayRate", {
                  rate: formatBdt(row.dayRate),
                  divisor: policy.salaryDayDivisor,
                }) +
                (row.paidLeaveDays ? ` · ${t("phase8.leave.paidNote")} (${row.paidLeaveDays})` : "")
              }
              actions={
                <>
                  <Button
                    variant="secondary"
                    onClick={() =>
                      toast({
                        title: t("adminC.mockDownload"),
                      })
                    }
                  >
                    <Download />
                    {t("adminC.payslip")}
                  </Button>
                  <Button
                    disabled={
                      month !== (isMockMode ? MOCK_MONTH : todayDate().slice(0, 7)) || Boolean(finalized)
                    }
                    onClick={() => setAdjusting(true)}
                  >
                    <Plus />
                    {t("adminC.manualAdjustment")}
                  </Button>
                </>
              }
            />
            <GlassCard surface="tint" className="grid gap-4 sm:grid-cols-3 xl:grid-cols-5">
              {equation.map((item, index) => (
                <div key={item.label} className="flex items-center gap-4">
                  {item.sign && <span className="text-xl text-muted">{item.sign}</span>}
                  <div>
                    <p className="type-label">{item.label}</p>
                    <p
                      className={
                        index === 4
                          ? "tabular text-2xl font-bold text-sky-text"
                          : "tabular text-2xl font-bold text-white"
                      }
                    >
                      {formatNumber(item.amount)}
                    </p>
                  </div>
                </div>
              ))}
            </GlassCard>
            <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
              <div className="flex min-w-0 flex-col gap-6">
                {[true, false].map((positive) => {
                  const entries = points.filter((point) => (positive ? point.points > 0 : point.points < 0));
                  return (
                    <GlassCard key={String(positive)} padding="none" className="min-w-0">
                      <div className="p-5">
                        <CardHeader
                          title={t(positive ? "adminC.bonusSection" : "adminC.pointSection")}
                          subtitle={t("adminC.pointRate", {
                            value: policy.pointValue,
                          })}
                          action={
                            <span className={positive ? "text-success-text" : "text-danger-text"}>
                              {formatBdt(positive ? row.bonus : -row.pointDeductions, true)}
                            </span>
                          }
                        />
                      </div>
                      <DataTable
                        caption={t(positive ? "adminC.bonusSection" : "adminC.pointSection")}
                        rows={entries}
                        rowKey={(point) => point.id}
                        columns={[
                          {
                            key: "date",
                            header: t("work.date"),
                            cell: (point) => formatShortDate(point.date),
                          },
                          {
                            key: "reason",
                            header: t("work.reason"),
                            cell: (point) => (
                              <p className="max-w-72 whitespace-normal py-3">{point.reason}</p>
                            ),
                          },
                          {
                            key: "source",
                            header: t("work.source"),
                            cell: (point) => (
                              <p className="max-w-48 whitespace-normal text-xs">
                                {point.source.kind === "manual"
                                  ? t("work.manual") + " · " + point.source.by
                                  : t("work.rule") + " · " + point.source.ruleName}
                              </p>
                            ),
                          },
                          {
                            key: "points",
                            header: t("work.count"),
                            cell: (point) => <PointsBadge points={point.points} />,
                          },
                          {
                            key: "amount",
                            header: t("adminC.amount"),
                            cell: (point) => formatBdt(pointsToBdt(point.points, policy), true),
                          },
                        ]}
                      />
                    </GlassCard>
                  );
                })}
                <GlassCard padding="none">
                  <div className="p-5">
                    <CardHeader
                      title={t("adminC.lateSection")}
                      subtitle={t("adminC.lateRate", {
                        lates: policy.latesPerDeduction,
                        minutes: policy.graceMinutes,
                      })}
                      action={
                        <span className="text-warning-text">{formatBdt(-row.lateDeductions, true)}</span>
                      }
                    />
                  </div>
                  <DataTable
                    caption={t("adminC.lateSection")}
                    rows={groups}
                    rowKey={(group) => String(group.from)}
                    columns={[
                      {
                        key: "group",
                        header: t("adminC.group"),
                        cell: (group) =>
                          t("adminC.lateGroup", {
                            from: group.from,
                            to: group.to,
                          }),
                      },
                      {
                        key: "dates",
                        header: t("adminC.lateDates"),
                        cell: (group) => (
                          <div className="flex flex-col gap-1 py-3">
                            {group.records.map((record) => (
                              <Badge key={record.date} tone="warning">
                                {formatDayMonth(record.date)} · {formatTime(record.checkIn!)}
                              </Badge>
                            ))}
                          </div>
                        ),
                      },
                      {
                        key: "rule",
                        header: t("work.rule"),
                        cell: (group) =>
                          group.deducted
                            ? t("adminC.lateRule", {
                                count: policy.latesPerDeduction,
                              })
                            : t("adminC.notDeducted", {
                                count: group.records.length,
                                total: policy.latesPerDeduction,
                              }),
                      },
                      {
                        key: "days",
                        header: t("adminC.days"),
                        cell: (group) => (group.deducted ? 1 : 0),
                      },
                      {
                        key: "amount",
                        header: t("adminC.amount"),
                        cell: (group) => formatBdt(-group.amount, true),
                      },
                    ]}
                  />
                </GlassCard>
              </div>
              <aside className="flex flex-col gap-6">
                <GlassCard>
                  <CardHeader title={t("adminC.summary")} />
                  <dl className="grid grid-cols-[1fr_auto] gap-3 text-xs">
                    {equation.map((item) => (
                      <div key={item.label} className="contents">
                        <dt className="text-muted">{item.label}</dt>
                        <dd className="tabular text-right font-semibold text-white">
                          {item.sign === "−"
                            ? formatSigned(-item.amount)
                            : item.sign === "+"
                              ? formatSigned(item.amount)
                              : formatNumber(item.amount)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  <p className="type-label mt-5 border-t border-line-soft pt-4">
                    {t("adminC.rates")} ·{" "}
                    {t("adminC.pointRate", {
                      value: policy.pointValue,
                    })}{" "}
                    ·{" "}
                    {t("adminC.dayRate", {
                      rate: formatBdt(row.dayRate),
                      divisor: policy.salaryDayDivisor,
                    })}
                  </p>
                </GlassCard>
                <GlassCard>
                  <CardHeader title={t("adminC.status")} />
                  <dl className="grid grid-cols-[1fr_auto] gap-3 text-xs">
                    <dt className="text-muted">{t("adminC.payroll")}</dt>
                    <dd>
                      <Badge tone={finalized ? "success" : "warning"}>
                        {t(finalized ? "adminC.finalized" : "adminC.open")}
                      </Badge>
                    </dd>
                    <dt className="text-muted">{t("adminC.employeeVisible")}</dt>
                    <dd>{t("adminC.yesLive")}</dd>
                    <dt className="text-muted">{t("adminC.latePolicy")}</dt>
                    <dd>
                      {t("adminC.lateRule", {
                        count: policy.latesPerDeduction,
                      })}
                    </dd>
                  </dl>
                  {policy.latesPerDeduction - partial === 1 && (
                    <p className="mt-5 rounded-button border border-warning/30 bg-warning/15 p-3 text-xs text-warning-text">
                      {t("adminC.oneLateAway", {
                        name: employee.fullName.split(" ")[0],
                        amount: formatBdt(-row.dayRate, true),
                      })}
                    </p>
                  )}
                </GlassCard>
              </aside>
            </div>
            <Dialog open={adjusting} onOpenChange={setAdjusting}>
              {adjusting && (
                <ManualPointsForm
                  employeeId={employee.id}
                  direction="reward"
                  employees={employees}
                  close={() => setAdjusting(false)}
                />
              )}
            </Dialog>
          </>
        );
      }}
    </AdminBoundary>
  );
}
