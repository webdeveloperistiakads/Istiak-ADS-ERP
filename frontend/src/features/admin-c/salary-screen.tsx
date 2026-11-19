"use client";
import { useState } from "react";
import Link from "next/link";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Banknote, Coins, Info, Minus, Plus, Search, Wallet } from "lucide-react";
import { PageHeader } from "@/components/shell/app-shell";
import { Avatar } from "@/components/surface/avatar";
import { CardHeader, GlassCard, StatCard } from "@/components/surface/glass-card";
import { DataTable, type Column } from "@/components/surface/data-table";
import { Field } from "@/components/surface/field";
import { DatePicker } from "@/components/surface/date-picker";
import { Select } from "@/components/surface/select";
import { useToast } from "@/components/surface/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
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
import { incrementSchema } from "./schemas";
import type { z } from "zod";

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
  const [selectedId, setSelectedId] = useState("IA-1024");
  const [adding, setAdding] = useState(false);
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
          moneyColumn("base", t("adminC.base")),
          moneyColumn("bonus", t("adminC.bonus")),
          moneyColumn("pointDeductions", t("adminC.pointDed")),
          moneyColumn("lateDeductions", t("adminC.lateDed")),
          moneyColumn("net", t("adminC.net")),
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
                <SalaryPanel employee={employee} view={view} month={month} onAdd={() => setAdding(true)} />
              )}
            </div>
            <Dialog open={adding} onOpenChange={setAdding}>
              {adding && employee && <IncrementForm employee={employee} close={() => setAdding(false)} />}
            </Dialog>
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
  onAdd,
}: {
  employee: Employee;
  view: AdminView;
  month: string;
  onAdd: () => void;
}) {
  const increments = view.admin.increments
    .filter((item) => item.employeeId === employee.id)
    .sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate));
  const months = recentMonths(month, 4).reverse();
  const chart = months.map((value) => ({
    month: value,
    net:
      payrollRows(view.employees, view.data, view.admin, value).find((row) => row.employeeId === employee.id)
        ?.net ?? 0,
  }));
  const max = Math.max(1, ...chart.map((item) => item.net));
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
        <strong className="text-white">{formatBdt(employee.baseSalary)}</strong>
      </div>
      <CardHeader
        className="mt-5"
        title={t("adminC.increments")}
        action={
          <Button size="sm" variant="secondary" onClick={onAdd}>
            <Plus />
            {t("adminC.addIncrement")}
          </Button>
        }
      />
      <ol className="space-y-4 border-l border-sky/40 pl-4">
        {increments.map((item) => (
          <li key={item.id}>
            <p className="flex justify-between gap-3 text-xs font-semibold text-white">
              <span>{item.reason}</span>
              <span className="text-success-text">{formatSigned(item.amount)}</span>
            </p>
            <p className="type-label mt-1 text-xs">{item.effectiveDate}</p>
          </li>
        ))}
        <li>
          <p className="text-xs font-semibold text-white">
            {t("adminC.joined")} · {formatNumber(startingBase)}
          </p>
          <p className="type-label mt-1 text-xs">{t("adminC.startingBase")}</p>
        </li>
      </ol>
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

function IncrementForm({ employee, close }: { employee: Employee; close: () => void }) {
  const save = useAdminCommand();
  const form = useForm<z.infer<typeof incrementSchema>>({
    resolver: zodResolver(incrementSchema),
    defaultValues: {
      employeeId: employee.id,
      amount: 1000,
      effectiveDate: isMockMode ? "2026-11-10" : todayDate(),
      reason: "",
    },
  });
  return (
    <DialogContent title={t("adminC.addIncrement")} description={employee.fullName}>
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={form.handleSubmit((value) =>
          save.mutate(
            {
              kind: "increment",
              ...value,
            },
            {
              onSuccess: close,
            },
          ),
        )}
      >
        <Field
          htmlFor="increment-amount"
          label={t("adminC.incrementAmount")}
          required
          error={form.formState.errors.amount?.message}
        >
          <Input
            id="increment-amount"
            type="number"
            {...form.register("amount", {
              valueAsNumber: true,
            })}
          />
        </Field>
        <Field
          htmlFor="increment-date"
          label={t("adminC.effectiveDate")}
          required
          error={form.formState.errors.effectiveDate?.message}
        >
          <Controller
            control={form.control}
            name="effectiveDate"
            render={({ field }) => (
              <DatePicker
                id="increment-date"
                value={field.value}
                onChange={field.onChange}
                min={`${isMockMode ? "2026-11" : todayDate().slice(0, 7)}-01`}
              />
            )}
          />
        </Field>
        <Field
          htmlFor="increment-reason"
          label={t("work.reason")}
          required
          error={form.formState.errors.reason?.message}
        >
          <Input id="increment-reason" {...form.register("reason")} />
        </Field>
        {save.error && (
          <p role="alert" className="text-danger-text">
            {save.error.message}
          </p>
        )}
        <DialogFooter>
          <Button variant="secondary" onClick={close}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {t("people.save")}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
