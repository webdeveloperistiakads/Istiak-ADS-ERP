"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { PageHeader } from "@/components/shell/app-shell";
import { GlassCard, CardHeader } from "@/components/surface/glass-card";
import { ProductivityBoard } from "@/components/surface/productivity";
import { QueryState } from "@/components/surface/query-state";
import { SegmentedControl } from "@/components/surface/segmented-control";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api/client";
import type { AiReport } from "@/lib/api/admin-c-types";
import { useSession } from "@/lib/auth/session";
import { formatDuration } from "@/lib/format";
import { t } from "@/lib/i18n";
import { AdminBoundary } from "./boundary";

export function AiScreen() {
  const [period, setPeriod] = useState<"weekly" | "monthly">("weekly");
  return (
    <>
      <PageHeader
        breadcrumb={t("adminC.payBreadcrumb")}
        title={t("phase8.productivity.company")}
        subtitle={t("phase8.productivity.companyIntro")}
      />
      <SegmentedControl
        value={period}
        onChange={setPeriod}
        aria-label={t("work.period")}
        options={[
          { value: "weekly", label: t("work.weekly") },
          { value: "monthly", label: t("work.monthly") },
        ]}
      />
      <CompanyFacts period={period} />
      <AdminBoundary>
        {({ departments, admin }) => (
          <>
            <StoredTeamReport reports={admin.aiReports} period={period} />
            <ProductivityBoard period={period} departments={departments} admin />
          </>
        )}
      </AdminBoundary>
      <Button asChild variant="secondary">
        <Link href="/admin/daily-reports/">{t("phase8.productivity.submissions")}</Link>
      </Button>
    </>
  );
}

export function StoredTeamReport({ reports, period }: { reports: AiReport[]; period: "weekly" | "monthly" }) {
  const report = reports.filter((r) => r.period === period).sort((a, b) => b.from.localeCompare(a.from))[0];
  return (
    <GlassCard>
      <CardHeader title={t("nav.aiReports")} subtitle={report?.label} />
      <p className="type-body whitespace-pre-wrap">{report?.summary ?? "No team report is available yet."}</p>
      {report && (
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {[...report.highlights, ...report.attention].map((item, index) => (
            <div key={index}>
              <h3 className="font-semibold text-white">{item.title}</h3>
              <p className="type-body mt-1">{item.body}</p>
            </div>
          ))}
        </div>
      )}
    </GlassCard>
  );
}

function CompanyFacts({ period }: { period: "weekly" | "monthly" }) {
  const session = useSession();
  const query = useQuery({
    queryKey: ["productivity", "company-facts", session.data?.username, period],
    queryFn: async () => {
      const rows = await api.productivity.leaderboard({ period });
      return Promise.all(rows.map((r) => api.productivity.details(r.employee.id, { period })));
    },
  });
  if (query.error) return <QueryState error={query.error} retry={() => void query.refetch()} />;
  if (!query.data) return <QueryState />;
  const inputs = query.data.flatMap((r) => r.inputs);
  const facts = [
    [t("phase8.reports.daily"), `${inputs.filter((i) => i.reportSubmitted).length} / ${inputs.length}`],
    [t("phase8.reports.done"), String(inputs.reduce((sum, i) => sum + i.doneCount, 0))],
    ...(["workingSeconds", "breakSeconds", "meetingSeconds", "approvedOvertimeSeconds"] as const).map(
      (key) => [
        t(`phase8.productivity.${key}`),
        formatDuration(Math.floor(inputs.reduce((sum, i) => sum + i[key], 0) / 60)),
      ],
    ),
  ];
  return (
    <GlassCard>
      <CardHeader title={t("phase8.period.totals")} />
      <dl className="grid gap-4 sm:grid-cols-3">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt className="type-label">{label}</dt>
            <dd className="mt-2 text-xl font-semibold text-white">{value}</dd>
          </div>
        ))}
      </dl>
    </GlassCard>
  );
}
