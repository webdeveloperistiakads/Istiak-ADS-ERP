"use client";

import { formatShortDate } from "@/lib/format";
import { useState } from "react";
import { Plus, Minus, Star, History } from "lucide-react";
import { PageHeader } from "@/components/shell/app-shell";
import { GlassCard, StatCard, CardHeader } from "@/components/surface/glass-card";
import { DataTable } from "@/components/surface/data-table";
import { PointsBadge } from "@/components/surface/badge";
import { SegmentedControl } from "@/components/surface/segmented-control";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { sumPoints, pointsToBdt } from "@/lib/payroll";
import { formatBdt, formatSigned, formatTime } from "@/lib/format";
import { MOCK_MONTH, todayDate } from "@/lib/clock";
import { isMockMode } from "@/lib/api/mode";
import { t } from "@/lib/i18n";
import { ManualPointsForm } from "@/components/surface/manual-points-modal";
import { WorkBoundary } from "./boundary";
import { Person } from "./shared";
import type { WorkPoint } from "@/lib/api/work-types";
import { KpiReview } from "@/components/surface/kpi-review";

export function PointsScreen() {
  const [panel, setPanel] = useState("applied");
  const [tab, setTab] = useState("all");
  const [modal, setModal] = useState<"reward" | "deduct" | null>(null);
  const [correction, setCorrection] = useState<WorkPoint | null>(null);
  return (
    <WorkBoundary>
      {({ data, employees, settings }) => {
        const month = isMockMode ? MOCK_MONTH : todayDate().slice(0, 7);
        const points = data.points.filter((r) => r.date.startsWith(month));
        const totals = sumPoints(points),
          manual = points.filter((p) => p.source.kind === "manual");
        const frequency = new Map<string, number>();
        for (const p of points)
          if (p.source.kind === "rule")
            frequency.set(p.source.ruleName, (frequency.get(p.source.ruleName) ?? 0) + 1);
        const common = [...frequency].sort((a, b) => b[1] - a[1])[0];
        const rows = points
          .filter((r) => tab === "all" || r.source.kind === (tab === "manual" ? "manual" : "rule"))
          .sort((a, b) => b.date.localeCompare(a.date) || (b.time ?? "").localeCompare(a.time ?? ""));
        return (
          <>
            <PageHeader
              breadcrumb={t("work.performance")}
              title={t("nav.points")}
              subtitle={t("work.pointsIntro")}
              actions={
                <>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setCorrection(null);
                      setModal("deduct");
                    }}
                  >
                    <Minus />
                    {t("work.deductPoints")}
                  </Button>
                  <Button
                    onClick={() => {
                      setCorrection(null);
                      setModal("reward");
                    }}
                  >
                    <Plus />
                    {t("work.givePoints")}
                  </Button>
                </>
              }
            />
            <SegmentedControl
              aria-label={t("nav.points")}
              value={panel}
              onChange={setPanel}
              options={[
                { value: "applied", label: t("phase8.kpi.applied") },
                { value: "queue", label: t("phase8.kpi.queue") },
              ]}
            />
            {panel === "queue" && (
              <KpiReview admin viewerId="admin" employees={employees} pointValue={settings.pointValue} />
            )}
            <div className={panel === "applied" ? "contents" : "hidden"}>
              <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-4">
                <StatCard
                  icon={<Plus />}
                  tone="success"
                  label={t("work.given")}
                  value={"+" + totals.earned}
                  hint={formatBdt(pointsToBdt(totals.earned, settings), true)}
                />
                <StatCard
                  icon={<Minus />}
                  tone="danger"
                  label={t("work.deducted")}
                  value={formatSigned(-totals.deducted)}
                  hint={formatBdt(pointsToBdt(-totals.deducted, settings), true)}
                />
                <StatCard
                  icon={<History />}
                  label={t("work.manualChanges")}
                  value={manual.length}
                  hint={t("work.writtenReason")}
                />
                <StatCard
                  icon={<Star />}
                  label={t("work.mostCommon")}
                  value={<span className="text-base">{common?.[0] ?? "—"}</span>}
                  hint={t("work.times", {
                    count: common?.[1] ?? 0,
                  })}
                />
              </div>
              <GlassCard padding="none">
                <div className="p-5">
                  <CardHeader
                    title={t("work.history")}
                    action={
                      <SegmentedControl
                        aria-label={t("work.source")}
                        value={tab}
                        onChange={setTab}
                        options={[
                          {
                            value: "all",
                            label: t("people.all"),
                          },
                          {
                            value: "automatic",
                            label: t("work.automatic"),
                          },
                          {
                            value: "manual",
                            label: t("work.manual"),
                          },
                        ]}
                      />
                    }
                  />
                </div>
                <DataTable
                  key={tab}
                  caption={t("work.history")}
                  rows={rows}
                  rowKey={(r) => r.id}
                  pageSize={10}
                  columns={[
                    {
                      key: "when",
                      header: t("work.when"),
                      sortValue: (r) => r.date + (r.time ?? ""),
                      cell: (r) => formatShortDate(r.date) + (r.time ? " \u00b7 " + formatTime(r.time) : ""),
                    },
                    {
                      key: "who",
                      header: t("work.who"),
                      cell: (r) => <Person employee={employees.find((e) => e.id === r.employeeId)} />,
                    },
                    {
                      key: "points",
                      header: t("work.count"),
                      sortValue: (r) => r.points,
                      cell: (r) => <PointsBadge points={r.points} />,
                    },
                    {
                      key: "why",
                      header: t("work.why"),
                      cell: (r) => <p className="max-w-80 whitespace-normal py-3">{r.reason}</p>,
                    },
                    {
                      key: "source",
                      header: t("work.source"),
                      cell: (r) => (
                        <p className="max-w-52 whitespace-normal">
                          {r.source.kind === "manual"
                            ? t("work.manual") + " · " + r.source.by
                            : t("work.rule") + " · " + r.source.ruleName}
                        </p>
                      ),
                    },
                    {
                      key: "effect",
                      header: t("work.salaryEffect"),
                      sortValue: (r) => r.points,
                      cell: (r) => (
                        <span className={r.points > 0 ? "text-success-text" : "text-danger-text"}>
                          {formatBdt(pointsToBdt(r.points, settings), true)}
                        </span>
                      ),
                    },
                    {
                      key: "correction",
                      header: t("people.actions"),
                      cell: (entry) =>
                        entry.source.kind === "manual" && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setCorrection(entry);
                              setModal(entry.points > 0 ? "deduct" : "reward");
                            }}
                          >
                            {t("work.correctEntry")}
                          </Button>
                        ),
                    },
                  ]}
                />
              </GlassCard>
            </div>
            <Dialog
              open={modal !== null}
              onOpenChange={(open) => {
                if (!open) setModal(null);
              }}
            >
              {modal && (
                <ManualPointsForm
                  direction={modal}
                  employees={employees}
                  employeeId={correction?.employeeId}
                  adjustsEntryId={correction?.id}
                  close={() => setModal(null)}
                />
              )}
            </Dialog>
          </>
        );
      }}
    </WorkBoundary>
  );
}

export { ManualPointsForm } from "@/components/surface/manual-points-modal";
