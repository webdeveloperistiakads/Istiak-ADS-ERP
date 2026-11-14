"use client";

import { formatShortDate } from "@/lib/format";

import { useState } from "react";
import { GlassCard, CardHeader } from "./glass-card";
import { Badge, PointsBadge } from "./badge";
import { Field } from "./field";
import { Select } from "./select";
import { DataTable } from "./data-table";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { useKpiCandidates, useKpiDecision } from "@/lib/hooks/use-kpi";
import type { KpiCandidate } from "@/lib/api/phase8-types";
import type { Employee } from "@/types";
import { formatBdt } from "@/lib/format";
import { t } from "@/lib/i18n";

export function KpiReview({
  admin = false,
  viewerId,
  employees = [],
  pointValue,
}: {
  admin?: boolean;
  viewerId: string;
  employees?: Employee[];
  pointValue: number;
}) {
  const query = useKpiCandidates(admin, viewerId);
  const decision = useKpiDecision();
  const [filter, setFilter] = useState("pending");
  const [selected, setSelected] = useState<{
    candidate: KpiCandidate;
    status: "approved" | "rejected";
  } | null>(null);
  const [reason, setReason] = useState("");
  const rows = (query.data ?? [])
    .filter((candidate) => filter === "all" || candidate.status === filter)
    .sort((a, b) => b.eventDate.localeCompare(a.eventDate) || a.id.localeCompare(b.id));
  const actions = (candidate: KpiCandidate) =>
    candidate.status === "pending" && (
      <div className="flex flex-wrap gap-3">
        {(["approved", "rejected"] as const).map((status) => (
          <Button
            key={status}
            variant={status === "approved" ? "primary" : "danger"}
            onClick={() => {
              setSelected({ candidate, status });
              setReason("");
              decision.reset();
            }}
          >
            {t(status === "approved" ? "phase8.kpi.approve" : "phase8.kpi.reject")}
          </Button>
        ))}
      </div>
    );
  return (
    <GlassCard>
      <CardHeader title={t(admin ? "phase8.kpi.queue" : "phase8.kpi.ownQueue")} />
      <p className="type-label mb-4">{t("phase8.kpi.pendingNote")}</p>
      <Select
        className="mb-4 w-full sm:w-52"
        aria-label={t("common.status")}
        value={filter}
        onChange={setFilter}
        options={[
          { value: "pending", label: t("phase8.kpi.pending") },
          { value: "approved", label: t("phase8.kpi.approved") },
          { value: "rejected", label: t("phase8.kpi.rejected") },
          { value: "all", label: t("phase8.kpi.all") },
        ]}
      />
      {query.isPending && (
        <p role="status" className="type-label">
          {t("phase8.kpi.loading")}
        </p>
      )}
      {query.error && (
        <p role="alert" className="text-danger-text">
          {query.error.message}
        </p>
      )}
      {admin && (
        <div className="hidden lg:block">
          <DataTable
            caption={t("phase8.kpi.queue")}
            rows={rows}
            rowKey={(candidate) => candidate.id}
            pageSize={10}
            columns={[
              {
                key: "name",
                header: t("people.employee"),
                cell: (candidate) =>
                  employees.find((employee) => employee.id === candidate.employeeId)?.fullName ??
                  candidate.employeeId,
              },
              {
                key: "date",
                header: t("work.date"),
                cell: (candidate) => formatShortDate(candidate.eventDate),
              },
              { key: "rule", header: t("work.rule"), cell: (candidate) => candidate.ruleName },
              {
                key: "reason",
                header: t("work.reason"),
                cell: (candidate) => (
                  <p className="max-w-64 whitespace-normal">
                    {candidate.reason}
                    {candidate.decisionReason && " · " + candidate.decisionReason}
                  </p>
                ),
              },
              {
                key: "points",
                header: t("work.count"),
                cell: (candidate) => <PointsBadge points={candidate.proposedPoints} />,
              },
              {
                key: "salary",
                header: t("work.salaryEffect"),
                cell: (candidate) => formatBdt(candidate.proposedPoints * pointValue, true),
              },
              {
                key: "status",
                header: t("common.status"),
                cell: (candidate) => t(`phase8.kpi.${candidate.status}`),
              },
              { key: "actions", header: t("people.actions"), cell: actions },
            ]}
          />
        </div>
      )}
      <ul className={admin ? "grid gap-4 lg:hidden" : "grid gap-4 lg:grid-cols-2"}>
        {rows.map((candidate) => (
          <li key={candidate.id} className="rounded-card border border-line-soft p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="font-semibold text-white">
                {admin
                  ? (employees.find((employee) => employee.id === candidate.employeeId)?.fullName ??
                    candidate.employeeId)
                  : candidate.ruleName}
              </p>
              <Badge
                tone={
                  candidate.status === "pending"
                    ? "warning"
                    : candidate.status === "approved"
                      ? "success"
                      : "danger"
                }
              >
                {t(`phase8.kpi.${candidate.status}`)}
              </Badge>
            </div>
            <p className="type-label mt-2">
              {formatShortDate(candidate.eventDate)} · {candidate.ruleName}
            </p>
            <p className="type-body my-3">{candidate.reason}</p>
            <div className="flex flex-wrap items-center gap-3">
              <PointsBadge points={candidate.proposedPoints} />
              <span className="type-label">{formatBdt(candidate.proposedPoints * pointValue, true)}</span>
            </div>
            {candidate.decisionReason && <p className="type-body mt-3">{candidate.decisionReason}</p>}
            {admin && <div className="mt-4">{actions(candidate)}</div>}
          </li>
        ))}
      </ul>
      {!query.isPending && !rows.length && <p className="type-label py-6">{t("phase8.kpi.empty")}</p>}
      <Dialog
        open={selected !== null}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
      >
        {selected && (
          <DialogContent
            title={t(selected.status === "approved" ? "phase8.kpi.approve" : "phase8.kpi.reject")}
            description={selected.candidate.reason}
          >
            <form
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                decision.mutate(
                  { id: selected.candidate.id, status: selected.status, reason },
                  { onSuccess: () => setSelected(null) },
                );
              }}
            >
              <Field
                htmlFor="kpi-decision-reason"
                label={t("phase8.kpi.decisionReason")}
                required={selected.status === "rejected"}
              >
                <Textarea
                  id="kpi-decision-reason"
                  required={selected.status === "rejected"}
                  maxLength={1000}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                />
              </Field>
              {decision.error && (
                <p role="alert" className="text-danger-text">
                  {decision.error.message}
                </p>
              )}
              <DialogFooter>
                <Button type="submit" disabled={decision.isPending}>
                  {t(selected.status === "approved" ? "phase8.kpi.approve" : "phase8.kpi.reject")}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        )}
      </Dialog>
    </GlassCard>
  );
}
