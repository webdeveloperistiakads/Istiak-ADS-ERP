"use client";
import { useState } from "react";
import { Activity, CalendarCheck, Clock3, Download, FileText, Sparkles } from "lucide-react";
import { PageHeader } from "@/components/shell/app-shell";
import { Badge } from "@/components/surface/badge";
import { CardHeader, GlassCard, StatCard } from "@/components/surface/glass-card";
import { Avatar } from "@/components/surface/avatar";
import { ProgressBar } from "@/components/surface/progress-bar";
import { Select } from "@/components/surface/select";
import { SegmentedControl } from "@/components/surface/segmented-control";
import { useToast } from "@/components/surface/toast";
import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n";
import { formatSigned } from "@/lib/format";
import { AdminBoundary } from "./boundary";

export function AiScreen() {
  const [period, setPeriod] = useState("weekly");
  const [selectedId, setSelectedId] = useState("week-45");
  const toast = useToast();
  return <AdminBoundary>{({ admin, employees, departments }) => {
    const options = admin.aiReports.filter((report) => report.period === period);
    const report = options.find((item) => item.id === selectedId) ?? options.at(-1)!;
    const score = report.departments.length ? Math.round(report.departments.reduce((sum, item) => sum + item.score, 0) / report.departments.length) : 0;
    const submittedPercent = report.expectedReports ? Math.round(report.submittedReports / report.expectedReports * 100) : 0;
    const onTime = report.tasks.length ? Math.round(report.tasks.filter((task) => task.onTime).length / report.tasks.length * 100) : 0;
    const line = report.trend.map((item, index) => `${40 + index * 78},${220 - (item.score - 60) / 30 * 180}`).join(" ");
    return <>
      <PageHeader breadcrumb={t("adminC.payBreadcrumb")} title={t("adminC.aiTitle", {
        period: report.label
      })}
        subtitle={t("adminC.aiIntro", {
          from: report.from,
          to: report.to
        })} />
      <div className="flex flex-wrap gap-3">
        <SegmentedControl aria-label={t("work.period")} value={period} onChange={setPeriod} options={[
          {
            value: "weekly",
            label: t("work.weekly")
          },
          {
            value: "monthly",
            label: t("work.monthly")
          }
        ]} />
        <Select className="w-full sm:w-60" aria-label={t("adminC.week")} value={report.id} onChange={setSelectedId} options={options.map((item) => ({
          value: item.id,
          label: item.label
        }))} />
        <Button onClick={() => toast({
          title: t("adminC.mockDownload")
        })}><Download />{t("adminC.downloadPdf")}</Button>
      </div>
      <GlassCard surface="tint">
        <CardHeader title={<span className="flex items-center gap-2"><Sparkles className="size-5 text-sky-text" />{t("adminC.summary")}</span>} />
        <p className="type-body">{report.summary}</p>
        <div className="mt-4 flex flex-wrap gap-2">{report.suggestions.map((suggestion) => <Badge key={suggestion} tone="info" dot={false} className="h-auto whitespace-normal py-1">{t("adminC.suggest", {
          text: suggestion
        })}</Badge>)}</div>
      </GlassCard>
      <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={<Activity />} label={t("adminC.productivity")} value={score} valueSuffix="/ 100" />
        <StatCard icon={<CalendarCheck />} label={t("adminC.tasksCompleted")} value={report.tasks.length} hint={t("adminC.onTimeTasks", {
          percent: onTime
        })} />
        <StatCard icon={<FileText />} label={t("adminC.reportsSubmitted")} value={submittedPercent + "%"} hint={t("adminC.reportsRatio", {
          submitted: report.submittedReports,
          expected: report.expectedReports
        })} />
        <StatCard icon={<Clock3 />} tone="warning" label={t("adminC.lateCheckins")} value={report.lateEvents.length} />
      </div>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <GlassCard className="min-w-0">
          <CardHeader title={t("adminC.eightWeeks")} subtitle={t("adminC.chartHint")} action={<Badge tone="info" dot={false}>{report.trend.at(-1)?.score}</Badge>} />
          <svg className="w-full" role="img" aria-label={t("adminC.eightWeeks")} viewBox="0 0 640 270">
            {[
              60,
              70,
              80,
              90
            ].map((value) => (
              <g key={value}>
                <line
                  x1="36"
                  x2="620"
                  y1={220 - (value - 60) / 30 * 180}
                  y2={220 - (value - 60) / 30 * 180}
                  className="stroke-line-soft"
                  strokeDasharray="3 3"
                />
                <text x="25" y={224 - (value - 60) / 30 * 180} textAnchor="end" className="fill-muted text-xs">
                  {value}
                </text>
              </g>
            ))}
            <polyline points={line} fill="none" className="stroke-sky" strokeWidth="3" />
            {report.trend.map((item, index) => (
              <g key={item.label}>
                <title>{item.label}: {item.score}</title>
                <circle
                  cx={40 + index * 78}
                  cy={220 - (item.score - 60) / 30 * 180}
                  r={index === report.trend.length - 1 ? 6 : 4}
                  className="fill-sky"
                />
                <text x={40 + index * 78} y="255" textAnchor="middle" className="fill-muted text-xs">
                  {item.label}
                </text>
              </g>
            ))}
          </svg>
        </GlassCard>
        <GlassCard>
          <CardHeader title={t("adminC.byDepartment")} subtitle={report.label} />
          <div className="space-y-5">{report.departments.map((item) => <div key={item.departmentId}>
            <div className="mb-2 flex justify-between gap-3 text-xs">
              <span>{departments.find((department) => department.id === item.departmentId)?.name}</span>
              <strong className="text-white">
                {item.score}{" "}
                <span className={item.score >= item.previous ? "text-success-text" : "text-danger-text"}>
                  {formatSigned(item.score - item.previous)}
                </span>
              </strong>
            </div>
            <ProgressBar value={item.score} label={departments.find((department) => department.id === item.departmentId)?.name ?? item.departmentId} />
          </div>)}</div>
        </GlassCard>
      </div>
      <div className="grid gap-6 xl:grid-cols-2">
        {([["highlights", report.highlights], ["attention", report.attention]] as const).map(([kind, items]) => <GlassCard key={kind}>
          <CardHeader title={t(kind === "highlights" ? "adminC.highlights" : "adminC.attention")} action={<Badge tone={kind === "highlights" ? "success" : "warning"} dot={false}>{items.length}</Badge>} />
          <div className="divide-y divide-line-soft">{items.map((item) => {
            const employee = employees.find((person) => person.id === item.employeeId);
            return (
              <div key={item.employeeId} className="flex items-start gap-3 py-4">
                <Avatar name={employee?.fullName ?? item.title} tone={employee?.avatarTone} />
                <div>
                  <p className="font-semibold text-white">{item.title}</p>
                  <p className="type-label mt-1">{item.body}</p>
                </div>
              </div>
            );
          })}</div>
        </GlassCard>)}
      </div>
      <p className="type-label">{t("adminC.aiFooter")}</p>
    </>;
  }}</AdminBoundary>;
}
