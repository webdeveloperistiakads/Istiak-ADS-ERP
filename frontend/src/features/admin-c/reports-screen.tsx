"use client";
import { useState } from "react";
import { ChevronLeft, ChevronRight, Download, FileText, Sparkles } from "lucide-react";
import { PageHeader } from "@/components/shell/app-shell";
import { Avatar } from "@/components/surface/avatar";
import { Badge } from "@/components/surface/badge";
import { CardHeader, GlassCard } from "@/components/surface/glass-card";
import { DatePicker } from "@/components/surface/date-picker";
import { Select } from "@/components/surface/select";
import { SegmentedControl } from "@/components/surface/segmented-control";
import { EmptyState } from "@/components/surface/empty-state";
import { useToast } from "@/components/surface/toast";
import { Button } from "@/components/ui/button";
import { formatDate, formatTime } from "@/lib/format";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { AdminBoundary } from "./boundary";
import { reportCounts, reportStatus } from "./logic";

export function ReportsScreen() {
  const [date, setDate] = useState("2026-11-09");
  const [department, setDepartment] = useState("all");
  const [tab, setTab] = useState("submitted");
  const [selectedId, setSelectedId] = useState("");
  const [limit, setLimit] = useState(8);
  const [page, setPage] = useState(1);
  const toast = useToast();
  const reset = () => {
    setSelectedId("");
    setLimit(8);
    setPage(1);
  };
  return <AdminBoundary>
    {({ admin, employees, departments }) => {
      const reports = admin.reports.filter((report) => report.date === date &&
        (department === "all" || employees.find((employee) => employee.id === report.employeeId)?.departmentId === department));
      const counts = reportCounts(reports);
      const filtered = reports.filter((report) => tab === "submitted" ? Boolean(report.submittedAt) : reportStatus(report) === tab);
      const selected = filtered.find((report) => report.id === selectedId) ?? filtered[0];
      const employee = employees.find((item) => item.id === selected?.employeeId);
      const current = selected ? Math.min(page, selected.pages.length) : 1;
      const filename = employee && selected ? employee.fullName.toLowerCase().replaceAll(" ", "-") + "-" + selected.date + ".pdf" : "";
      return <>
        <PageHeader
          breadcrumb={t("adminC.payBreadcrumb")}
          title={t("nav.dailyReports")}
          subtitle={t("adminC.reportsIntro", {
            date: formatDate(date),
            submitted: counts.submitted,
            total: reports.length
          })}
          actions={<Button
            variant="secondary"
            disabled={!counts.submitted}
            onClick={() => toast({
              title: t("adminC.mockDownload")
            })}
          >
            <Download />
            {t("adminC.downloadZip")}
          </Button>}
        />
        <GlassCard surface="tint" className="flex flex-wrap items-center gap-3">
          <DatePicker
            className="w-full sm:w-56"
            aria-label={t("work.date")}
            value={date}
            onChange={(value) => {
              setDate(value);
              reset();
            }}
          />
          <Select
            className="w-full sm:w-56"
            aria-label={t("people.department")}
            value={department}
            onChange={(value) => {
              setDepartment(value);
              reset();
            }}
            options={[
              {
                value: "all",
                label: t("people.allDepartments")
              },
              ...departments.map((item) => ({
                value: item.id,
                label: item.name
              }))
            ]}
          />
          <SegmentedControl
            aria-label={t("adminC.status")}
            className="max-w-full flex-wrap"
            value={tab}
            onChange={(value) => {
              setTab(value);
              reset();
            }}
            options={([
              "submitted",
              "late",
              "missing"
            ] as const).map((value) => ({
              value,
              label: t(`adminC.${value}`) + " · " + counts[value]
            }))}
          />
        </GlassCard>
        <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
          <GlassCard padding="none" className="min-w-0 overflow-hidden">
            {filtered.slice(0, limit).map((report) => {
              const person = employees.find((item) => item.id === report.employeeId);
              const status = reportStatus(report);
              return <button
                key={report.id}
                aria-pressed={selected?.id === report.id}
                onClick={() => {
                  setSelectedId(report.id);
                  setPage(1);
                }}
                className={cn("flex w-full items-center gap-3 border-b border-line-soft p-4 text-left hover:bg-white/5", selected?.id === report.id && "bg-sky-soft")}
              >
                <span className="glass-tint flex size-10 shrink-0 items-center justify-center">
                  <FileText className="size-5 text-sky-text" />
                </span>
                <span className="min-w-0 flex-1">
                  <strong className="block text-sm text-white">
                    {person?.fullName}
                  </strong>
                  <span className="type-label mt-1 block truncate text-xs">
                    {report.submittedAt ? person?.fullName.toLowerCase().replaceAll(" ", "-") + "-" + report.date + ".pdf · " + report.sizeMb + " MB" : t("adminC.noReport")}
                  </span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-2">
                  {report.submittedAt && <span className="type-label text-xs">
                    {report.submittedAt.slice(0, 10) !== report.date ? report.submittedAt.slice(5, 10) + " · " : ""}
                    {formatTime(report.submittedAt.slice(11, 16))}
                  </span>}
                  <Badge tone={status === "submitted" ? "success" : status === "late" ? "warning" : "danger"}>
                    {t(status === "submitted" ? "status.attendance.on_time" : status === "late" ? "adminC.late" : "adminC.missing")}
                  </Badge>
                </span>
              </button>;
            })}
            {!filtered.length && <EmptyState icon={<FileText />} title={t("table.empty")} />}
            <div className="flex flex-wrap items-center justify-between gap-3 p-4">
              <span className="type-label">
                {t("adminC.reportsShown", {
                  shown: Math.min(limit, filtered.length),
                  total: filtered.length
                })}
              </span>
              {limit < filtered.length && <Button
                size="sm"
                variant="ghost"
                onClick={() => setLimit(limit + 8)}
              >
                {t("adminC.loadMore")}
              </Button>}
            </div>
          </GlassCard>
          <GlassCard className="min-w-0">
            {selected?.submittedAt && employee ? <>
              <div className="mb-5 flex items-center gap-3">
                <Avatar name={employee.fullName} tone={employee.avatarTone} />
                <div className="min-w-0">
                  <h2 className="type-card">
                    {employee.fullName} · {selected.date}
                  </h2>
                  <p className="type-label truncate text-xs">
                    {filename} · {t("adminC.pages", {
                      count: selected.pages.length
                    })} · {selected.sizeMb} MB</p>
                </div>
              </div>
              <div className="well p-4" aria-label={t("adminC.reportPreview")}>
                <div className="mx-auto aspect-[0.707] w-full max-w-sm rounded-sm bg-white p-6 text-navy sm:p-8">
                  <p className="mb-3 text-[10px] font-semibold">
                    {admin.settings.name}
                  </p>
                  <div className="flex justify-between gap-3 border-b border-navy/15 pb-4 text-[10px]">
                    <strong>
                      {t("adminC.dailyWorkReport")}
                    </strong>
                    <span>
                      {selected.date}
                    </span>
                  </div>
                  <p className="mt-4 text-[10px]">
                    {employee.fullName} · {departments.find((item) => item.id === employee.departmentId)?.name}
                  </p>
                  <div className="mt-8 space-y-6">
                    {selected.pages[current - 1].map((line, index) => <div key={index}>
                      <p className="text-[10px] leading-relaxed">
                        {line}
                      </p>
                      <div aria-hidden className="mt-2 h-1 rounded bg-navy/10" />
                      <div aria-hidden className="mt-2 h-1 w-4/5 rounded bg-navy/10" />
                    </div>)}
                  </div>
                </div>
                <div className="mt-4 flex items-center justify-center gap-3">
                  <Button
                    variant="secondary"
                    size="icon-sm"
                    aria-label={t("adminC.previousPage")}
                    disabled={current === 1}
                    onClick={() => setPage(current - 1)}
                  >
                    <ChevronLeft />
                  </Button>
                  <span className="type-label">
                    {t("adminC.page", {
                      page: current,
                      total: selected.pages.length
                    })}
                  </span>
                  <Button
                    variant="secondary"
                    size="icon-sm"
                    aria-label={t("adminC.nextPage")}
                    disabled={current === selected.pages.length}
                    onClick={() => setPage(current + 1)}
                  >
                    <ChevronRight />
                  </Button>
                </div>
              </div>
              <GlassCard
                surface="tint"
                padding="sm"
                className="mt-4"
              >
                <CardHeader title={<span className="flex items-center gap-2">
                  <Sparkles className="size-4 text-sky-text" />
                  {t("adminC.aiSummary")}
                </span>} />
                <p className="type-body">
                  {selected.summary}
                </p>
              </GlassCard>
            </> : <EmptyState icon={<FileText />} title={t("adminC.chooseReport")} />}
          </GlassCard>
        </div>
      </>;
    }}
  </AdminBoundary>;
}
