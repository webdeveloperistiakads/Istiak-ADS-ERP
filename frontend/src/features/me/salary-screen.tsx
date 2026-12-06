"use client";

import { Clock } from "lucide-react";
import { useState } from "react";
import { PageHeader } from "@/components/shell/app-shell";
import { PointsBadge } from "@/components/surface/badge";
import { CardHeader, GlassCard } from "@/components/surface/glass-card";
import { Select } from "@/components/surface/select";
import { PayslipButton } from "@/components/surface/payslip-button";
import { isMonthClosed, lateGroups, lateRecords, monthLabel } from "@/lib/logic/admin-c";
import type { SalaryIncrement } from "@/lib/api/admin-c-types";
import type { MyData, MyPayrollMonth } from "@/lib/api/me-types";
import { formatBdt, formatDayMonth, formatNumber, formatSigned, parseDate } from "@/lib/format";
import { t } from "@/lib/i18n";
import { pointsToBdt } from "@/lib/payroll";
import { cn } from "@/lib/utils";
import type { DateString, PointEntry } from "@/types";
import { SalaryTimeline } from "@/features/admin-c/salary-history";
import { lateWarning, monthPoints, shiftMonth } from "./logic";
import { currentMoment, MoneyRow, MyBoundary } from "./shared";

export function MySalaryScreen() {
  return <MyBoundary>{(data) => <Salary data={data} />}</MyBoundary>;
}

function lastDayOfMonth(month: string): DateString {
  const [year, monthNumber] = month.split("-").map(Number);
  return `${month}-${String(new Date(year, monthNumber, 0).getDate()).padStart(2, "0")}`;
}

/** "1 Jan 2026". */
function formatFullDate(date: DateString): string {
  return `${formatDayMonth(date)} ${parseDate(date).getFullYear()}`;
}

/** Base salary before and after each increment that has already taken effect, newest first. */
function incrementSteps(increments: SalaryIncrement[], currentBase: number, today: DateString) {
  let base = currentBase;
  return [...increments]
    .filter((item) => item.effectiveDate <= today)
    .sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate))
    .map((item) => {
      const step = { ...item, from: base - item.amount, to: base };
      base -= item.amount;
      return step;
    });
}

function Salary({ data }: { data: MyData }) {
  const now = currentMoment();
  const [month, setMonth] = useState(now.month);
  const { employee } = data;
  const row = data.payroll.find((item) => item.month === month);
  const closed = isMonthClosed(month, now.date);
  const payDay = formatDayMonth(shiftMonth(month, 1) + "-01");

  const subtitle = closed
    ? t("me.salary.introClosed", { month: monthLabel(month), payDay })
    : t("me.salary.introOpen", {
        month: monthLabel(month),
        finalDay: formatDayMonth(lastDayOfMonth(month)),
        payDay,
      });

  return (
    <>
      <PageHeader
        breadcrumb={t("nav.rewards")}
        title={t("me.salary.title")}
        subtitle={subtitle}
        actions={
          <>
            <Select
              className="w-48"
              aria-label={t("adminC.month")}
              value={month}
              onChange={setMonth}
              options={[...data.payroll]
                .reverse()
                .map((item) => ({ value: item.month, label: monthLabel(item.month) }))}
            />
            <PayslipButton month={month} disabled={!row} />
          </>
        }
      />

      {!row ? (
        <GlassCard>
          <p className="type-label py-8 text-center">{t("table.empty")}</p>
        </GlassCard>
      ) : (
        <div className="grid items-start gap-6 [&>*]:min-w-0 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
          <Breakdown data={data} row={row} />
          <div className="flex flex-col gap-6">
            <GlassCard>
              <CardHeader title={t(closed ? "me.salary.thatMonth" : "me.salary.thisMonth")} />
              <MoneyRow label={t("adminC.base")} value={formatNumber(row.base)} />
              <MoneyRow label={t("adminC.bonus")} value={formatSigned(row.bonus)} tone="success" />
              <MoneyRow
                label={t("me.salary.pointDeductions")}
                value={formatSigned(-row.pointDeductions)}
                tone="danger"
              />
              <MoneyRow
                label={t("me.salary.lateDeduction")}
                value={formatSigned(-row.lateDeductions)}
                tone="warning"
              />
              {Boolean(row.paidLeaveDays) && (
                <MoneyRow
                  label={`${t("phase8.leave.paidNote")} (${row.paidLeaveDays})`}
                  value={formatSigned(0)}
                />
              )}
              <div className="glass-tint mt-4 flex items-center justify-between gap-4 px-5 py-4">
                <span className="text-sm font-semibold text-white">{t("me.salary.net")}</span>
                <span className="tabular text-xl font-bold text-white">{formatNumber(row.net)}</span>
              </div>
            </GlassCard>

            <GlassCard>
              <CardHeader title={t("me.salary.history")} />
              <ul>
                {[...data.payroll].reverse().map((item) => {
                  const open = !isMonthClosed(item.month, now.date);
                  return (
                    <li
                      key={item.month}
                      className="flex items-center justify-between gap-4 border-b border-line-soft py-3"
                    >
                      <div>
                        <p className="text-sm font-semibold text-white">{monthLabel(item.month)}</p>
                        <p className="type-label text-xs">
                          {open
                            ? t("me.salary.estimateOpen")
                            : t("me.salary.paidOn", {
                                date: formatDayMonth(shiftMonth(item.month, 1) + "-01"),
                              })}
                        </p>
                      </div>
                      <span
                        className={cn("tabular text-sm font-semibold", open ? "text-sky-text" : "text-white")}
                      >
                        {formatNumber(item.net)}
                      </span>
                    </li>
                  );
                })}
                {incrementSteps(data.increments, employee.baseSalary, now.date).map((step) => (
                  <li
                    key={step.id}
                    className="flex items-center justify-between gap-4 border-b border-line-soft py-3 last:border-b-0"
                  >
                    <div>
                      <p className="text-sm font-semibold text-white">
                        {t("me.salary.increment", { date: formatFullDate(step.effectiveDate) })}
                      </p>
                      <p className="type-label tabular text-xs">
                        {t("me.salary.baseChange", {
                          from: formatNumber(step.from),
                          to: formatNumber(step.to),
                        })}
                      </p>
                    </div>
                    <span className="tabular text-sm font-semibold text-success-text">
                      {formatSigned(step.amount)}
                    </span>
                  </li>
                ))}
              </ul>
            </GlassCard>

            <GlassCard>
              <CardHeader title={t("salaryEdit.history")} />
              <div className="mb-4 flex justify-between gap-3 border-b border-line-soft pb-4">
                <span className="type-label">{t("adminC.currentBase")}</span>
                <strong className="text-white">
                  {employee.baseSalary > 0 ? formatBdt(employee.baseSalary) : t("salaryEdit.notSet")}
                </strong>
              </div>
              <SalaryTimeline history={data.salaryHistory ?? []} employeeId={employee.id} />
            </GlassCard>
          </div>
        </div>
      )}
    </>
  );
}

function Breakdown({ data, row }: { data: MyData; row: MyPayrollMonth }) {
  const { employee, settings } = data;
  const entries = [...monthPoints(data.points, row.month).entries].reverse();
  const earned = entries.filter((entry) => entry.points > 0);
  const deducted = entries.filter((entry) => entry.points < 0);
  const lates = lateRecords(data.attendance, employee, row.month, settings);
  const groups = lateGroups(lates, row.base, settings);
  const warning = lateWarning(row.lateDays, settings);
  const pending = groups.find((group) => !group.deducted);
  const dayAmount = formatBdt(-row.dayRate);
  const equation = [
    formatNumber(row.base),
    `+ ${formatNumber(row.bonus)}`,
    `− ${formatNumber(row.pointDeductions)}`,
    `− ${formatNumber(row.lateDeductions)}`,
  ].join(" ");

  return (
    <GlassCard className="lg:p-8">
      <div className="flex items-center justify-between gap-4 border-b border-line-soft pb-5">
        <div>
          <h2 className="type-card">{t("adminC.baseSalary")}</h2>
          <p className="type-label text-xs">{t("me.salary.fixedMonthly", { role: data.roleName })}</p>
        </div>
        <p className="tabular text-lg font-bold text-white">{formatBdt(row.base)}</p>
      </div>

      <PointSection
        title={t("me.salary.bonusTitle", { amount: formatBdt(settings.pointValue, true) })}
        total={row.bonus}
        points={row.pointsEarned}
        entries={earned}
        pointValue={(points) => pointsToBdt(points, settings)}
      />
      <PointSection
        title={t("me.salary.deductionTitle", { amount: formatBdt(-settings.pointValue, true) })}
        total={-row.pointDeductions}
        points={-row.pointsDeducted}
        entries={deducted}
        pointValue={(points) => pointsToBdt(points, settings)}
      />

      <div className="mt-6 rounded-card border border-warning/50 bg-warning/10 p-5">
        <div className="flex items-center justify-between gap-4">
          <h3 className="flex items-center gap-2.5 text-sm font-semibold text-white">
            <Clock className="size-[18px] text-warning-text" />
            {t("me.salary.lateDeduction")}
          </h3>
          <span className="tabular text-sm font-semibold text-warning-text">
            {formatSigned(-row.lateDeductions)}
          </span>
        </div>
        {groups
          .filter((group) => group.deducted)
          .map((group) => (
            <p key={group.from} className="mt-2 text-sm text-body">
              {t("me.salary.lateGroup", {
                count: group.records.length,
                dates: group.records.map((record) => formatDayMonth(record.date)).join(", "),
                amount: formatBdt(-group.amount),
              })}
            </p>
          ))}
        {groups.length === 0 && <p className="mt-2 text-sm text-body">{t("me.salary.noLates")}</p>}
        <p className="mt-2 text-xs leading-5 text-warning-text">
          {t("me.salary.lateRule", {
            base: formatNumber(row.base),
            divisor: settings.salaryDayDivisor,
          })}
          {pending &&
            " " +
              t(warning.nextLateCuts ? "me.salary.latePendingNext" : "me.salary.latePending", {
                dates: pending.records.map((record) => formatDayMonth(record.date)).join(", "),
                amount: dayAmount,
              })}
        </p>
      </div>

      <div className="glass-tint mt-5 flex flex-wrap items-center justify-between gap-4 px-5 py-5">
        <div>
          <p className="type-card">{t("me.salary.youReceive")}</p>
          <p className="type-label tabular text-xs">{equation}</p>
        </div>
        <p className="tabular text-[26px] font-bold leading-8 text-white">{formatBdt(row.net)}</p>
      </div>
    </GlassCard>
  );
}

function PointSection({
  title,
  total,
  points,
  entries,
  pointValue,
}: {
  title: string;
  /** Signed BDT total of the section. */
  total: number;
  /** Signed point total of the section. */
  points: number;
  entries: PointEntry[];
  pointValue: (points: number) => number;
}) {
  const tone = total < 0 ? "text-danger-text" : "text-success-text";
  return (
    <section className="mt-5">
      <div className="flex items-center justify-between gap-4">
        <h3 className="flex items-center gap-3 text-sm font-semibold text-white">
          <PointsBadge points={points} />
          {title}
        </h3>
        <span className={cn("tabular text-sm font-semibold", tone)}>{formatSigned(total)}</span>
      </div>
      {entries.length === 0 && <p className="type-label mt-3 text-xs">{t("me.salary.noEntries")}</p>}
      <ul className="mt-2">
        {entries.map((entry) => {
          const size = Math.abs(entry.points);
          return (
            <li
              key={entry.id}
              className="flex items-center gap-3 border-b border-line-soft py-2.5 pl-3 text-sm"
            >
              <span className="type-label tabular w-14 shrink-0 text-xs">{formatDayMonth(entry.date)}</span>
              <span className="min-w-0 flex-1 text-body">{entry.reason}</span>
              <span className={cn("tabular shrink-0 font-semibold", tone)}>
                {formatBdt(pointValue(entry.points), true)}
                {size > 1 && ` ${t("me.salary.pts", { count: size })}`}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
