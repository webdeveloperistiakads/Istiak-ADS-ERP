"use client";

import { useState } from "react";
import Link from "next/link";
import { Download, Pencil, Plus, Search, Users } from "lucide-react";
import { PageHeader } from "@/components/shell/app-shell";
import { Avatar } from "@/components/surface/avatar";
import { Badge, PointsBadge, StatusBadge } from "@/components/surface/badge";
import { DataTable, type Column } from "@/components/surface/data-table";
import { EmptyState } from "@/components/surface/empty-state";
import { GlassCard } from "@/components/surface/glass-card";
import { SegmentedControl } from "@/components/surface/segmented-control";
import { Select } from "@/components/surface/select";
import { useToast } from "@/components/surface/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useTwoFactorEnabled } from "@/lib/auth/session";
import { employeeCounts, employeeTotals, filterEmployees, type EmployeeFilters } from "@/lib/employees";
import { t } from "@/lib/i18n";
import type { Employee } from "@/types";
import { cn } from "@/lib/utils";
import { useDashboard, usePeople } from "./hooks";
import { QueryState } from "./query-state";
import { exportEmployees } from "./export";

export function EmployeesScreen() {
  const twoFactorOn = useTwoFactorEnabled();
  const people = usePeople();
  const dashboard = useDashboard();
  const toast = useToast();
  const [filters, setFilters] = useState<EmployeeFilters>({
    search: "",
    departmentId: "all",
    roleId: "all",
    status: "active",
  });

  if (people.error || dashboard.error) {
    return (
      <QueryState
        error={people.error || dashboard.error}
        retry={() => {
          people.retry();
          void dashboard.refetch();
        }}
      />
    );
  }

  if (people.loading || !dashboard.data) return <QueryState />;

  const employees = people.employees.data!;
  const departments = people.departments.data!;
  const roles = people.roles.data!;
  const totals = employeeTotals(employees);
  const counts = employeeCounts(employees, "departmentId");
  const rows = filterEmployees(employees, filters);
  const update = <K extends keyof EmployeeFilters>(key: K, value: EmployeeFilters[K]) =>
    setFilters((previous) => ({
      ...previous,
      [key]: value,
      ...(key === "departmentId" &&
      !roles.some((role) => role.id === previous.roleId && (value === "all" || role.departmentId === value))
        ? { roleId: "all" }
        : {}),
    }));

  const allColumns: Column<Employee>[] = [
    {
      key: "name",
      header: t("people.employee"),
      sortValue: (e) => e.fullName,
      cell: (e) => (
        <div className="flex items-center gap-3 py-2">
          <Avatar name={e.fullName} tone={e.avatarTone} />
          <div>
            <p className="font-semibold text-white">{e.fullName}</p>
            <p className="type-label text-xs">@{e.username}</p>
          </div>
        </div>
      ),
    },
    { key: "id", header: t("people.id"), sortValue: (e) => e.id, cell: (e) => e.id },
    {
      key: "department",
      header: t("people.department"),
      sortValue: (e) => departments.find((d) => d.id === e.departmentId)?.name ?? "",
      cell: (e) => departments.find((d) => d.id === e.departmentId)?.name,
    },
    {
      key: "role",
      header: t("people.role"),
      sortValue: (e) => roles.find((r) => r.id === e.roleId)?.name ?? "",
      cell: (e) => roles.find((r) => r.id === e.roleId)?.name,
    },
    {
      key: "hours",
      header: t("people.hours"),
      sortValue: (e) => e.officeStart,
      cell: (e) => `${e.officeStart} – ${e.officeEnd}`,
    },
    {
      key: "today",
      header: t("people.today"),
      sortValue: (e) => e.todayStatus,
      cell: (e) => <StatusBadge kind="attendance" status={e.todayStatus} />,
    },
    {
      key: "twoFactor",
      header: t("people.twoFactor"),
      sortValue: (e) => e.twoFactor,
      cell: (e) => (
        <span className={e.twoFactor === "on" ? "text-success-text" : "text-warning-text"}>
          {t(e.twoFactor === "on" ? "people.on" : "people.notSet")}
        </span>
      ),
    },
    {
      key: "kpi",
      header: t("people.kpi"),
      sortValue: (e) => {
        const s = dashboard.data.summaries.find((s) => s.employeeId === e.id);
        return s ? s.pointsEarned - s.pointsDeducted : 0;
      },
      cell: (e) => {
        const s = dashboard.data.summaries.find((s) => s.employeeId === e.id);
        return <PointsBadge points={s ? s.pointsEarned - s.pointsDeducted : 0} />;
      },
    },
    {
      key: "actions",
      header: t("people.actions"),
      cell: (e) => (
        <Button asChild variant="secondary" size="icon-sm">
          <Link
            href={`/admin/employees/edit/?id=${encodeURIComponent(e.id)}`}
            aria-label={t("people.edit", { name: e.fullName })}
          >
            <Pencil />
          </Link>
        </Button>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        breadcrumb={t("people.breadcrumb")}
        title={t("nav.employees")}
        subtitle={t("people.summary", { ...totals, departments: departments.length })}
        actions={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                exportEmployees(rows, departments, roles);
                toast({ title: t("people.exported") });
              }}
            >
              <Download />
              {t("people.export")}
            </Button>
            <Button asChild>
              <Link href="/admin/employees/new/">
                <Plus />
                {t("people.add")}
              </Link>
            </Button>
          </>
        }
      />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {[{ id: "all", name: t("people.all") }, ...departments.filter((d) => counts[d.id])].map((d) => (
          <button
            key={d.id}
            onClick={() => update("departmentId", d.id)}
            aria-pressed={filters.departmentId === d.id}
            className={cn("glass px-4 py-3 text-left", filters.departmentId === d.id && "glass-tint")}
          >
            <p className="type-label truncate">{d.name}</p>
            <div className="mt-1 flex items-baseline justify-between gap-2">
              <strong className="tabular text-xl text-white">
                {d.id === "all" ? totals.total : counts[d.id]}
              </strong>
              {d.id === "all" ? (
                <span className="type-label text-xs">{t("people.depts", { count: departments.length })}</span>
              ) : (
                <span className="type-label truncate text-xs">
                  {
                    employees
                      .find((e) => e.id === departments.find((dept) => dept.id === d.id)?.leadId)
                      ?.fullName.split(" ")[0]
                  }
                </span>
              )}
            </div>
          </button>
        ))}
      </div>
      <GlassCard padding="none" className="min-w-0">
        <div className="flex flex-wrap gap-3 p-4">
          <Input
            className="min-w-52 flex-1"
            icon={<Search />}
            aria-label={t("people.search")}
            placeholder={t("people.search")}
            value={filters.search}
            onChange={(e) => update("search", e.target.value)}
          />
          <Select
            className="w-full sm:w-48"
            aria-label={t("people.department")}
            value={filters.departmentId}
            onChange={(value) => update("departmentId", value)}
            options={[
              { value: "all", label: t("people.allDepartments") },
              ...departments.map((d) => ({ value: d.id, label: d.name })),
            ]}
          />
          <Select
            className="w-full sm:w-48"
            aria-label={t("people.role")}
            value={filters.roleId}
            onChange={(value) => update("roleId", value)}
            options={[
              { value: "all", label: t("people.allRoles") },
              ...roles
                .filter(
                  (role) => filters.departmentId === "all" || role.departmentId === filters.departmentId,
                )
                .map((r) => ({ value: r.id, label: r.name })),
            ]}
          />
          <SegmentedControl
            aria-label={t("people.active")}
            value={filters.status}
            onChange={(value) => update("status", value)}
            options={[
              { value: "active", label: t("people.active") },
              { value: "on_leave", label: t("people.on_leave") },
              { value: "all", label: t("people.all") },
            ]}
          />
        </div>
        <DataTable
          key={JSON.stringify(filters)}
          columns={twoFactorOn ? allColumns : allColumns.filter((column) => column.key !== "twoFactor")}
          rows={rows}
          rowKey={(e) => e.id}
          caption={t("nav.employees")}
          pageSize={10}
          empty={<EmptyState icon={<Users />} title={t("people.empty")} />}
        />
      </GlassCard>
      <p className="sr-only">
        <Badge>{t("people.count", { count: rows.length })}</Badge>
      </p>
    </>
  );
}
