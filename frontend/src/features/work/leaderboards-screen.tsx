"use client";
import { useState } from "react";
import { PageHeader } from "@/components/shell/app-shell";
import { GlassCard, CardHeader } from "@/components/surface/glass-card";
import { LeaderboardPodium, LeaderboardTable } from "@/components/surface/leaderboards";
import { SegmentedControl } from "@/components/surface/segmented-control";
import { ProductivityBoard } from "@/components/surface/productivity";
import type { ProductivityPeriod } from "@/lib/api/phase8-types";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { t } from "@/lib/i18n";
import { WorkBoundary } from "./boundary";
import { rankEmployees } from "./logic";

export function LeaderboardsScreen() {
  const [period, setPeriod] = useState<ProductivityPeriod>("monthly");
  const [metric, setMetric] = useState<"kpi" | "productivity">("kpi");
  return (
    <WorkBoundary>
      {({ data, employees, departments }) => {
        const rows = metric === "kpi" ? rankEmployees(employees, data, "kpi", period) : [];
        const productivity = metric === "productivity";
        return (
          <>
            <PageHeader
              breadcrumb={t("work.performance")}
              title={t("nav.leaderboards")}
              subtitle={t(productivity ? "work.productivityIntro" : "work.leaderIntro")}
              actions={
                <SegmentedControl
                  aria-label={t("work.period")}
                  value={period}
                  onChange={setPeriod}
                  options={[
                    {
                      value: "weekly",
                      label: t("work.weekly"),
                    },
                    {
                      value: "monthly",
                      label: t("work.monthly"),
                    },
                    {
                      value: "all",
                      label: t("work.allTime"),
                    },
                  ]}
                />
              }
            />
            <Tabs value={metric} onValueChange={(v) => setMetric(v as typeof metric)}>
              <TabsList aria-label={t("work.metric")}>
                <TabsTrigger value="kpi">{t("work.kpi")}</TabsTrigger>
                <TabsTrigger value="productivity">{t("work.productivity")}</TabsTrigger>
              </TabsList>
            </Tabs>
            {productivity ? (
              <ProductivityBoard period={period} departments={departments} admin />
            ) : (
              <>
                <GlassCard surface="tint" className="overflow-hidden pb-0">
                  <CardHeader
                    title={t(productivity ? "work.productive" : "work.top")}
                    subtitle={t(
                      period === "weekly"
                        ? "work.weekly"
                        : period === "monthly"
                          ? "work.monthly"
                          : "work.allTime",
                    )}
                    action={
                      <span className="type-label">
                        {productivity
                          ? t("work.average", {
                              score: rows.length
                                ? Math.round(rows.reduce((sum, r) => sum + r.value, 0) / rows.length)
                                : 0,
                            })
                          : t("work.ranked", {
                              count: rows.length,
                            })}
                      </span>
                    }
                  />
                  <LeaderboardPodium
                    rows={rows.slice(0, 3)}
                    departments={departments}
                    productivity={productivity}
                  />
                </GlassCard>
                <GlassCard padding="none">
                  <LeaderboardTable
                    maximum={Math.max(1, ...rows.map((row) => Math.abs(row.value)))}
                    rows={rows.slice(3)}
                    departments={departments}
                    productivity={productivity}
                  />
                </GlassCard>
              </>
            )}
          </>
        );
      }}
    </WorkBoundary>
  );
}
