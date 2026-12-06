"use client";
import { useState } from "react";
import Link from "next/link";
import { Banknote, Coins, Info, Minus, Pencil, Plus, Search, Wallet } from "lucide-react";
import { PageHeader } from "@/components/shell/app-shell";
import { Avatar } from "@/components/surface/avatar";
import { CardHeader, GlassCard, StatCard } from "@/components/surface/glass-card";
import { DataTable, type Column } from "@/components/surface/data-table";
import { Select } from "@/components/surface/select";
import { useToast } from "@/components/surface/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatBdt, formatNumber, formatSigned } from "@/lib/format";
import { MOCK_MONTH, todayDate } from "@/lib/clock";
import { isMockMode } from "@/lib/api/mode";
import { t } from "@/lib/i18n";
import type { Employee } from "@/types";
import type { PayrollRow } from "@/lib/api/admin-c-types";
import { Person } from "@/components/surface/person";
import { AdminBoundary, type AdminView } from "./boundary";
import { useAdminCommand } from "./hooks";
import { isMonthClosed, monthLabel, payrollRows, payrollTotals } from "./logic";
import { BulkSalaryDialog, unsetEmployees } from "./bulk-salary-dialog";
import { SalaryChangeDialog, currentSalary, salaryMissing, type SalaryDialogTarget } from "./salary-change-dialog";
import { SalaryTimeline } from "./salary-history";

export function recentMonths(month: string = isMockMode ? "2026-11" : todayDate().slice(0, 7), count = 12) {
  const start = new Date(month + "-01T00:00:00Z");
  return Array.from(
    {
      length: count,
    },
    (_, index) => {
      const date = new Date(start);
      date.setUTCMonth(date.getUTCMonth() - index);
      return date.toISOString().slice(0, 7);
    },
  );
}

export function SalaryScreen() {
  const [month, setMonth] = useState(isMockMode ? MOCK_MONTH : todayDate().slice(0, 7));
  const [department, setDepartment] = useState("all");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [dialog, setDialog] = useState<SalaryDialogTarget | null>(null);
  const [bulk, setBulk] = useState(false);
  const finalize = useAdminCommand();
  const toast = useToast();
  return (
    <AdminBoundary>
      {(view) => {
        const { admin, data, employees, departments } = view;
        const rows = payrollRows(employees, data, admin, month);
        const totals = payrollTotals(rows);
        const finalized = admin.finalized.some((item) => item.month === month);
        const filtered = rows.filter((row) => {
          const employee = employees.find((item) => item.id === row.employeeId)!;
          return (
            (department === "all" || employee.departmentId === department) &&
            (!search.trim() ||
              (employee.fullName + " " + employee.id).toLowerCase().includes(search.trim().toLowerCase()))
          );
        });
        const employee = employees.find((item) => item.id === selectedId) ?? employees[0];
        const moneyColumn = (
          key: "base" | "bonus" | "pointDeductions" | "lateDeductions" | "net",
          header: string,
        ): Column<PayrollRow> => ({
          key,
          header,
          align: "right",
          sortValue: (row) => row[key],
          cell: (row) => (
            <span
              className={
                key === "bonus"
                  ? "text-success-text"
                  : key === "net"
                    ? "font-semibold text-white"
                    : key === "pointDeductions" || key === "lateDeductions"
                      ? "text-danger-text"
                      : ""
              }
            >
              {key === "pointDeductions" || key === "lateDeductions"
                ? formatSigned(-row[key])
                : key === "bonus"
                  ? formatSigned(row[key])
                  : formatNumber(row[key])}
            </span>
          ),
        });
        const columns: Column<PayrollRow>[] = [
          {
            key: "employee",
            header: t("people.employee"),
            sortValue: (row) => employees.find((item) => item.id === row.employeeId)!.fullName,
            cell: (row) => <Person employee={employees.find((item) => item.id === row.employeeId)} />,
          },
          {
            ...moneyColumn("base", t("adminC.base")),
            cell: (row) => {
              const owner = employees.find((item) => item.id === row.employeeId);
              if (!owner) return formatNumber(row.base);
              const open = (mode: "set" | "edit") => (event: React.MouseEvent) => {
                event.stopPropagation();
                setSelectedId(owner.id);
                setDialog({ employee: owner, mode });
              };
              if (salaryMissing(view, owner)) {
                return (
                  <button
                    type="button"
                    className="rounded-full border border-sky px-3 py-1 text-xs font-semibold text-sky-text transition-colors hover:bg-sky/15 focus-visible:outline-none focus-visible:shadow-ring"
                    onClick={open("set")}
                  >
                    {t("salaryEdit.setSalary")}
                  </button>
                );
              }
              return (
                <span className="inline-flex items-center justify-end gap-2">
                  {row.base === 0 ? "—" : formatNumber(row.base)}
                  <button
                    type="button"
                    aria-label={`${t("salaryEdit.editSalary")}: ${owner.fullName}`}
                    title={t("salaryEdit.editSalary")}
                    className="rounded p-1 text-muted opacity-0 transition-opacity hover:text-white focus-visible:opacity-100 [@media(hover:none)]:opacity-100 [tr:hover_&]:opacity-100"
                    onClick={open("edit")}
                  >
                    <Pencil className="size-3.5" />
                  </button>
                </span>
              );
            },
          },
          moneyColumn("bonus", t("adminC.bonus")),
          moneyColumn("pointDeductions", t("adminC.pointDed")),
          moneyColumn("lateDeductions", t("adminC.lateDed")),
          {
            ...moneyColumn("net", t("adminC.net")),
            cell: (row) => {
              const owner = employees.find((item) => item.id === row.employeeId);
              return owner && salaryMissing(view, owner) ? (
                <span title={t("salaryEdit.netNotSet")} className="cursor-help text-muted">
                  —
                </span>
              ) : (
                <span className="font-semibold text-white">{formatNumber(row.net)}</span>
              );
            },
          },
          {
            key: "increment",
            header: t("adminC.lastIncrement"),
            cell: (row) => {
              const latest = admin.increments
                .filter(
                  (item) => item.employeeId === row.employeeId && item.effectiveDate.slice(0, 7) <= month,
                )
                .sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate))[0];
              return latest ? (
                <span className="whitespace-nowrap">
                  {latest.effectiveDate} · {formatSigned(latest.amount)}
                </span>
              ) : (
                "—"
              );
            },
          },
          {
            key: "breakdown",
            header: t("adminC.breakdown"),
            cell: (row) => (
              <Button asChild variant="ghost" size="sm">
                <Link
                  href={`/admin/salary/breakdown/?id=${encodeURIComponent(row.employeeId)}&month=${month}`}
                >
                  {t("adminC.breakdown")}
                </Link>
              </Button>
            ),
          },
        ];
        return (
          <>
            <PageHeader
              breadcrumb={t("adminC.payBreadcrumb")}
              title={t("nav.salary")}
              subtitle={t("adminC.salaryIntro", {
                pointValue: admin.settings.pointValue,
                lates: admin.settings.latesPerDeduction,
              })}
              actions={
                <>
                  <Select
                    aria-label={t("adminC.month")}
                    className="w-52"
                    value={month}
                    onChange={setMonth}
                    options={recentMonths().map((value) => ({
                      value,
                      label: monthLabel(value),
                    }))}
                  />
                  <Button
                    disabled={!isMonthClosed(month) || finalized || finalize.isPending}
                    onClick={() =>
                      finalize.mutate(
                        {
                          kind: "finalize",
                          month,
                        },
                        {
                          onSuccess: () =>
                            toast({
                              title: t("adminC.finalized"),
                              tone: "success",
                            }),
                        },
                      )
                    }
                  >
                    {t(finalized ? "adminC.finalized" : "adminC.finalize")}
                  </Button>
                </>
              }
            />
            {unsetEmployees(view).length > 0 && (
              <GlassCard surface="tint" padding="sm" role="status" className="flex flex-wrap items-center gap-3">
                <Banknote className="size-5 shrink-0 text-warning-text" />
                <p className="type-body flex-1">
                  {unsetEmployees(view).length === 1
                    ? t("salaryEdit.bannerOne")
                    : t("salaryEdit.banner", { count: unsetEmployees(view).length })}
                </p>
                <Button size="sm" onClick={() => setBulk(true)}>
                  {t("salaryEdit.setNow")}
                </Button>
              </GlassCard>
            )}
            <GlassCard surface="tint" padding="sm" role="status" className="flex items-center gap-3">
              <Info className="size-5 shrink-0 text-sky-text" />
              <p className="type-body">
                {t(
                  finalized
                    ? "adminC.finalizedInfo"
                    : isMonthClosed(month)
                      ? "adminC.closedMonth"
                      : "adminC.openMonth",
                  {
                    month: monthLabel(month),
                  },
                )}
              </p>
            </GlassCard>
            {finalize.error && (
              <p role="alert" className="text-danger-text">
                {finalize.error.message}
              </p>
            )}
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
              <StatCard
                icon={<Banknote />}
                label={t("adminC.basePayroll")}
                value={formatNumber(totals.base)}
                hint={t("people.count", {
                  count: rows.length,
                })}
              />
              <StatCard
                icon={<Plus />}
                tone="success"
                label={t("adminC.bonus")}
                value={formatSigned(totals.bonus)}
                hint={t("adminC.bonusHint")}
              />
              <StatCard
                icon={<Minus />}
                tone="danger"
                label={t("adminC.pointDed")}
                value={formatSigned(-totals.pointDeductions)}
                hint={t("adminC.pointHint")}
              />
              <StatCard
                icon={<Coins />}
                tone="warning"
                label={t("adminC.lateDed")}
                value={formatSigned(-totals.lateDeductions)}
                hint={t("adminC.lateHint", {
                  days: rows.reduce((sum, row) => sum + row.lateDeductionDays, 0),
                  people: rows.filter((row) => row.lateDeductionDays > 0).length,
                })}
              />
              <StatCard
                icon={<Wallet />}
                label={t("adminC.net")}
                value={formatNumber(totals.net)}
                hint={admin.settings.currency + " · " + admin.settings.name}
              />
            </div>
            <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
              <GlassCard padding="none" className="min-w-0">
                <div className="flex flex-wrap gap-3 p-4">
                  <Input
                    icon={<Search />}
                    aria-label={t("people.search")}
                    placeholder={t("people.search")}
                    className="min-w-48 flex-1"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                  />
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
                      ...departments.map((item) => ({
                        value: item.id,
                        label: item.name,
                      })),
                    ]}
                  />
                </div>
                <DataTable
                  key={month + department + search}
                  caption={t("nav.salary")}
                  columns={columns}
                  rows={filtered}
                  rowKey={(row) => row.employeeId}
                  pageSize={10}
                  selectedRowKey={employee?.id}
                  onRowSelect={(row) => setSelectedId(row.employeeId)}
                />
              </GlassCard>
              {employee && (
                <SalaryPanel employee={employee} view={view} month={month} onOpen={setDialog} />
              )}
            </div>
            <SalaryChangeDialog view={view} target={dialog} onClose={() => setDialog(null)} />
            <BulkSalaryDialog view={view} open={bulk} onClose={() => setBulk(false)} />
          </>
        );
      }}
    </AdminBoundary>
  );
}

function SalaryPanel({
  employee,
  view,
  month,
  onOpen,
}: {
  employee: Employee;
  view: AdminView;
  month: string;
  onOpen: (target: SalaryDialogTarget) => void;
}) {
  const history = view.admin.salaryHistory ?? [];
  const increments = view.admin.increments.filter((item) => item.employeeId === employee.id);
  const base = currentSalary(view, employee);
  const months = recentMonths(month, 4).reverse();
  const chart = months.map((value) => ({
    month: value,
    net:
      payrollRows(view.employees, view.data, view.admin, value).find((row) => row.employeeId === employee.id)
        ?.net ?? 0,
  }));
  const max = Math.max(1, ...chart.map((item) => item.net));
  const missing = salaryMissing(view, employee);
  const startingBase =
    employee.baseSalary -
    increments
      .filter((item) => item.effectiveDate <= (isMockMode ? "2026-11-10" : todayDate()))
      .reduce((sum, item) => sum + item.amount, 0);
  return (
    <GlassCard>
      <div className="flex items-center gap-3">
        <Avatar name={employee.fullName} tone={employee.avatarTone} />
        <div>
          <h2 className="type-card">{employee.fullName}</h2>
          <p className="type-label">{employee.joiningDate ?? employee.id}</p>
        </div>
      </div>
      <div className="mt-5 flex justify-between gap-3 border-b border-line-soft pb-5">
        <span className="type-label">{t("adminC.currentBase")}</span>
        <span className="flex items-center gap-2">
          <strong className="text-white">{missing ? t("salaryEdit.notSet") : formatBdt(base)}</strong>
          {!missing && (
            <Button size="sm" variant="secondary" onClick={() => onOpen({ employee, mode: "edit" })}>
              <Pencil />
              {t("salaryEdit.editSalary")}
            </Button>
          )}
        </span>
      </div>
      {missing && (
        <div role="note" className="well mt-5 flex flex-col gap-3 p-4">
          <div>
            <p className="font-semibold text-white">{t("salaryEdit.notSetYet")}</p>
            <p className="type-label text-xs">{t("salaryEdit.notSetHint")}</p>
          </div>
          <Button onClick={() => onOpen({ employee, mode: "set" })}>{t("salaryEdit.setSalary")}</Button>
        </div>
      )}
      <CardHeader
        className="mt-5"
        title={t("salaryEdit.history")}
        action={
          <span title={missing ? t("salaryEdit.firstFirst") : undefined}>
            <Button
              size="sm"
              variant="secondary"
              disabled={missing}
              onClick={() => onOpen({ employee, mode: "increment" })}
            >
              <Plus />
              {t("adminC.addIncrement")}
            </Button>
          </span>
        }
      />
      <SalaryTimeline
        history={history}
        employeeId={employee.id}
        legacy={increments}
        startingBase={startingBase}
        finalizedMonths={view.admin.finalized.map((item) => item.month)}
        onEdit={(entry) => onOpen({ employee, mode: "entry", entry })}
      />
      <div className="well mt-6 p-3">
        <h3 className="type-label">{t("adminC.fourMonths")}</h3>
        <svg role="img" aria-label={t("adminC.fourMonths")} viewBox="0 0 280 150" className="mt-3 w-full">
          {chart.map((item, index) => {
            const height = (item.net / max) * 96;
            return (
              <g key={item.month}>
                <title>
                  {monthLabel(item.month)}: {formatBdt(item.net)}
                </title>
                <rect
                  x={index * 68 + 10}
                  y={118 - height}
                  width="46"
                  height={height}
                  rx="4"
                  className="fill-sky"
                />
                <text
                  x={index * 68 + 33}
                  y={108 - height}
                  textAnchor="middle"
                  className="fill-body text-[10px]"
                >
                  {(item.net / 1000).toFixed(1)}k
                </text>
                <text x={index * 68 + 33} y="140" textAnchor="middle" className="fill-muted text-[10px]">
                  {monthLabel(item.month).slice(0, 3)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </GlassCard>
  );
}
