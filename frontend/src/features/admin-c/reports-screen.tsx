"use client";

import { Eye, FileCheck, FileClock, FileX, Search } from "lucide-react";
import { useState } from "react";
import { PageHeader } from "@/components/shell/app-shell";
import { DataTable } from "@/components/surface/data-table";
import { DatePicker } from "@/components/surface/date-picker";
import { GlassCard, StatCard } from "@/components/surface/glass-card";
import { Person } from "@/components/surface/person";
import { QueryState } from "@/components/surface/query-state";
import { PeriodReports } from "@/components/surface/period-reports";
import { SegmentedControl } from "@/components/surface/segmented-control";
import {
  DailyPdfButton,
  DailyReportView,
  ReportLinkDialog,
  ReportStatusBadge,
} from "@/components/surface/report-view";
import { Select } from "@/components/surface/select";
import { WorkBoundary, type WorkView } from "@/components/surface/work-boundary";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { DailyReportV2 } from "@/lib/api/phase8-types";
import type { DailyReport } from "@/lib/api/admin-c-types";
import { useAdmin } from "./hooks";
import { todayDate } from "@/lib/clock";
import { addDays, formatDate } from "@/lib/format";
import { useAllReports } from "@/lib/hooks/use-reports";
import { t } from "@/lib/i18n";
import { dailyStatus, type DailyReportStatus, expectedReportDates } from "@/lib/logic/reports";
import { formatInstant } from "@/lib/reports/pdf-content";
import type { Employee } from "@/types";

interface Row {
  employee: Employee;
  status: DailyReportStatus;
  report?: DailyReportV2;
}

export function ReportsScreen() {
  const [kind, setKind] = useState<"daily" | "weekly" | "monthly">("daily");
  return (
    <>
      <ReportLinkDialog />
      <SegmentedControl
        value={kind}
        onChange={setKind}
        aria-label={t("phase8.reports.tabs")}
        options={[
          { value: "daily", label: t("phase8.reports.daily") },
          { value: "weekly", label: t("phase8.reports.weekly") },
          { value: "monthly", label: t("phase8.reports.monthly") },
        ]}
      />
      {kind === "daily" ? (
        <WorkBoundary>{(view) => <DailyReports view={view} />}</WorkBoundary>
      ) : (
        <PeriodReports key={kind} kind={kind} admin />
      )}
    </>
  );
}

function DailyReports({ view }: { view: WorkView }) {
  const summaries = useAdmin();
  const today = todayDate();
  const [date, setDate] = useState(() => addDays(today, -1));
  const [department, setDepartment] = useState("all");
  const [search, setSearch] = useState("");
  const [viewing, setViewing] = useState<DailyReportV2 | null>(null);
  const reports = useAllReports({ kind: "daily", from: date, to: date });

  if (reports.error) return <QueryState error={reports.error} retry={() => void reports.refetch()} />;
  if (!reports.data) return <QueryState />;

  const daily = reports.data.items.filter((item): item is DailyReportV2 => item.kind === "daily");
  const text = search.trim().toLowerCase();
  // Everyone a report is expected from on this day, plus anyone who sent one anyway.
  const rows: Row[] = view.employees
    .filter((employee) => department === "all" || employee.departmentId === department)
    .filter((employee) => !text || employee.fullName.toLowerCase().includes(text))
    .flatMap((employee) => {
      const report = daily.find((item) => item.employeeId === employee.id);
      const expected = expectedReportDates(
        employee,
        view.data.attendance,
        daily,
        { from: date, to: date },
        today,
      );
      if (!report && !expected.length) return [];
      return [{ employee, status: dailyStatus(report), report }];
    })
    .sort((a, b) => a.employee.fullName.localeCompare(b.employee.fullName));

  const count = (status: DailyReportStatus) => rows.filter((row) => row.status === status).length;
  const submitted = rows.length - count("missing");
  const departmentName = (employee: Employee) =>
    view.departments.find((item) => item.id === employee.departmentId)?.name;

  return (
    <>
      <PageHeader
        breadcrumb={t("adminC.payBreadcrumb")}
        title={t("nav.dailyReports")}
        subtitle={t("phase8.reports.adminIntro", { date: formatDate(date), submitted, total: rows.length })}
      />
      <GlassCard surface="tint" className="flex flex-wrap items-center gap-3">
        <DatePicker
          className="w-full sm:w-56"
          aria-label={t("phase8.reports.date")}
          max={today}
          value={date}
          onChange={setDate}
        />
        <Select
          className="w-full sm:w-56"
          aria-label={t("people.department")}
          value={department}
          onChange={setDepartment}
          options={[
            { value: "all", label: t("people.allDepartments") },
            ...view.departments.map((item) => ({ value: item.id, label: item.name })),
          ]}
        />
        <Input
          className="w-full sm:w-64"
          icon={<Search />}
          aria-label={t("phase8.reports.searchName")}
          placeholder={t("phase8.reports.searchName")}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </GlassCard>
      <div className="grid gap-6 sm:grid-cols-3">
        <StatCard
          className="min-h-0"
          icon={<FileCheck />}
          tone="success"
          label={t("phase8.reports.status.submitted")}
          value={String(submitted)}
        />
        <StatCard
          className="min-h-0"
          icon={<FileClock />}
          tone="warning"
          label={t("phase8.reports.status.late")}
          value={String(count("late"))}
        />
        <StatCard
          className="min-h-0"
          icon={<FileX />}
          tone="danger"
          label={t("phase8.reports.status.missing")}
          value={String(count("missing"))}
        />
      </div>
      <GlassCard padding="none" className="min-w-0 overflow-hidden">
        <DataTable
          caption={t("phase8.reports.caption", { date: formatDate(date) })}
          rows={rows}
          rowKey={(row) => row.employee.id}
          pageSize={10}
          empty={t("phase8.reports.noHistory")}
          columns={[
            {
              key: "name",
              header: t("people.employee"),
              sortValue: (row) => row.employee.fullName,
              cell: (row) => <Person employee={row.employee} department={departmentName(row.employee)} />,
            },
            {
              key: "status",
              header: t("common.status"),
              cell: (row) => <ReportStatusBadge status={row.status} />,
            },
            {
              key: "submitted",
              header: t("phase8.reports.status.submitted"),
              cell: (row) => (row.report?.submittedAt ? formatInstant(row.report.submittedAt) : "—"),
            },
            {
              key: "items",
              header: `${t("phase8.reports.done")} / ${t("phase8.reports.upcoming")}`,
              cell: (row) => (row.report ? `${row.report.done.length} / ${row.report.upcoming.length}` : "—"),
            },
            {
              key: "actions",
              header: t("people.actions"),
              cell: (row) =>
                row.report ? (
                  <div className="flex flex-wrap gap-2 py-2">
                    <Button variant="secondary" size="sm" onClick={() => setViewing(row.report!)}>
                      <Eye />
                      {t("phase8.reports.view")}
                    </Button>
                    <DailyPdfButton report={row.report} />
                  </div>
                ) : (
                  "—"
                ),
            },
          ]}
        />
      </GlassCard>
      <Dialog open={viewing !== null} onOpenChange={(open) => !open && setViewing(null)}>
        {viewing && (
          <DialogContent
            className="max-w-[640px]"
            eyebrow={viewing.nameSnapshot}
            title={t("phase8.reports.viewTitle", { date: formatDate(viewing.date) })}
          >
            <DailyReportView report={viewing} />
            <StoredDailySummary reportId={viewing.id} reports={summaries.data?.reports ?? []} />
            <div className="mt-5 flex justify-end">
              <DailyPdfButton report={viewing} />
            </div>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}

export function StoredDailySummary({ reportId, reports }: { reportId: string; reports: DailyReport[] }) {
  const summary = reports.find((report) => report.id === reportId)?.summary ?? "summary not available";
  return (
    <section className="mt-5">
      <h3 className="font-semibold text-white">{t("adminC.aiSummary")}</h3>
      <p className="type-body mt-2 whitespace-pre-wrap">{summary}</p>
    </section>
  );
}
