"use client";
import { useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { Plus, Minus, Star, History } from "lucide-react";
import { PageHeader } from "@/components/shell/app-shell";
import { GlassCard, StatCard, CardHeader } from "@/components/surface/glass-card";
import { DataTable } from "@/components/surface/data-table";
import { PointsBadge } from "@/components/surface/badge";
import { Select } from "@/components/surface/select";
import { Field } from "@/components/surface/field";
import { SegmentedControl } from "@/components/surface/segmented-control";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { sumPoints, pointsToBdt } from "@/lib/payroll";
import { formatBdt, formatSigned, formatTime } from "@/lib/format";
import { t } from "@/lib/i18n";
import type { Employee } from "@/types";
import { useCompanySettings } from "@/features/settings/hooks";
import { WorkBoundary } from "./boundary";
import { useWorkCommand } from "./hooks";
import { manualPointsSchema } from "./schemas";
import { Person, CheckField, Stepper } from "./shared";

export function PointsScreen() {
  const [tab, setTab] = useState("all");
  const [modal, setModal] = useState<"reward" | "deduct" | null>(null);
  return <WorkBoundary>
    {({ data, employees, settings }) => {
      const points = data.points.filter((r) => r.date.startsWith("2026-11"));
      const totals = sumPoints(points),
        manual = points.filter((p) => p.source.kind === "manual");
      const frequency = new Map<string, number>();
      for (const p of points)
        if (p.source.kind === "rule")
          frequency.set(p.source.ruleName, (frequency.get(p.source.ruleName) ?? 0) + 1);
      const common = [...frequency].sort((a, b) => b[1] - a[1])[0];
      const rows = points.filter((r) => tab === "all" || r.source.kind === (tab === "manual" ? "manual" : "rule")).sort((a, b) => b.date.localeCompare(a.date) || (b.time ?? "").localeCompare(a.time ?? ""));
      return <>
        <PageHeader
          breadcrumb={t("work.performance")}
          title={t("nav.points")}
          subtitle={t("work.pointsIntro")}
          actions={<>
            <Button variant="secondary" onClick={() => setModal("deduct")}>
              <Minus />
              {t("work.deductPoints")}
            </Button>
            <Button onClick={() => setModal("reward")}>
              <Plus />
              {t("work.givePoints")}
            </Button>
          </>}
        />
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
            value={<span className="text-base">
              {common?.[0] ?? "—"}
            </span>}
            hint={t("work.times", {
              count: common?.[1] ?? 0
            })}
          />
        </div>
        <GlassCard padding="none">
          <div className="p-5">
            <CardHeader title={t("work.history")} action={<SegmentedControl
              aria-label={t("work.source")}
              value={tab}
              onChange={setTab}
              options={[
                {
                  value: "all",
                  label: t("people.all")
                },
                {
                  value: "automatic",
                  label: t("work.automatic")
                },
                {
                  value: "manual",
                  label: t("work.manual")
                }
              ]}
            />} />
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
                cell: (r) => r.date + (r.time ? " " + formatTime(r.time) : "")
              },
              {
                key: "who",
                header: t("work.who"),
                cell: (r) => <Person employee={employees.find((e) => e.id === r.employeeId)} />
              },
              {
                key: "points",
                header: t("work.count"),
                sortValue: (r) => r.points,
                cell: (r) => <PointsBadge points={r.points} />
              },
              {
                key: "why",
                header: t("work.why"),
                cell: (r) => <p className="max-w-80 whitespace-normal py-3">
                  {r.reason}
                </p>
              },
              {
                key: "source",
                header: t("work.source"),
                cell: (r) => <p className="max-w-52 whitespace-normal">
                  {r.source.kind === "manual" ? t("work.manual") + " · " + r.source.by : t("work.rule") + " · " + r.source.ruleName}
                </p>
              },
              {
                key: "effect",
                header: t("work.salaryEffect"),
                sortValue: (r) => r.points,
                cell: (r) => <span className={r.points > 0 ? "text-success-text" : "text-danger-text"}>
                  {formatBdt(pointsToBdt(r.points, settings), true)}
                </span>
              }
            ]}
          />
        </GlassCard>
        <Dialog open={modal !== null} onOpenChange={(open) => {
          if (!open)
            setModal(null);
        }}>
          {modal && <ManualPointsForm
            direction={modal}
            employees={employees}
            close={() => setModal(null)}
          />}
        </Dialog>
      </>;
    }}
  </WorkBoundary>;
}

export function ManualPointsForm({ direction, employees, close, employeeId = "" }: {
  direction: "reward" | "deduct"; employees: Employee[]; close: () => void; employeeId?: string
}) {
  const save = useWorkCommand();
  const settings = useCompanySettings();
  const form = useForm<z.infer<typeof manualPointsSchema>>({
    resolver: zodResolver(manualPointsSchema),
    defaultValues: {
      employeeId,
      direction,
      points: 2,
      reason: "",
      notify: true
    }
  });
  const values = useWatch({
    control: form.control
  });
  const signed = (values.points ?? 0) * (values.direction === "reward" ? 1 : -1);
  return <DialogContent eyebrow={t("work.manualEyebrow")} title={t("work.manualTitle")}>
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={form.handleSubmit((value) => save.mutate({
        kind: "manual",
        value
      }, {
        onSuccess: close
      }))}
    >
      <Field
        htmlFor="manual-employee"
        label={t("people.employee")}
        required
        error={form.formState.errors.employeeId?.message}
      >
        <Controller
          control={form.control}
          name="employeeId"
          render={({ field }) => <Select
            id="manual-employee"
            value={field.value}
            onChange={field.onChange}
            options={employees.map((e) => ({
              value: e.id,
              label: e.fullName + " · " + e.id
            }))}
          />}
        />
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field htmlFor="manual-direction" label={t("work.type")}>
          <Controller
            control={form.control}
            name="direction"
            render={({ field }) => <Select
              id="manual-direction"
              value={field.value}
              onChange={field.onChange}
              options={[
                {
                  value: "reward",
                  label: t("work.add")
                },
                {
                  value: "deduct",
                  label: t("work.deduct")
                }
              ]}
            />}
          />
        </Field>
        <Field
          htmlFor="manual-points"
          label={t("work.count")}
          required
          error={form.formState.errors.points?.message}
        >
          <Controller
            control={form.control}
            name="points"
            render={({ field }) => <Stepper
              id="manual-points"
              value={field.value}
              onChange={field.onChange}
            />}
          />
        </Field>
      </div>
      <Field
        htmlFor="manual-reason"
        label={t("work.reason")}
        required
        error={form.formState.errors.reason?.message}
        hint={<span className="flex justify-between gap-3">
          <span>
            {t("work.reasonHint")}
          </span>
          <span className="shrink-0">
            {values.reason?.length ?? 0} / 200</span>
        </span>}
      >
        <Textarea
          id="manual-reason"
          maxLength={200}
          {...form.register("reason")}
          aria-invalid={Boolean(form.formState.errors.reason)}
          aria-describedby="manual-reason-note"
        />
      </Field>
      <GlassCard
        surface="tint"
        padding="sm"
        className="flex justify-between gap-3"
      >
        <span>
          {t("work.salaryEffect")}
        </span>
        <strong className={signed >= 0 ? "text-success-text" : "text-danger-text"}>
          {formatBdt(pointsToBdt(signed, settings.data), true)}
        </strong>
      </GlassCard>
      <Controller
        control={form.control}
        name="notify"
        render={({ field }) => <CheckField
          id="manual-notify"
          label={t("work.notify")}
          checked={field.value}
          onChange={field.onChange}
        />}
      />
      {save.error && <p role="alert" className="text-danger-text">
        {save.error.message}
      </p>}
      <DialogFooter>
        <Button variant="secondary" onClick={close}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" disabled={save.isPending}>
          {t("work.manualSave", {
            points: formatSigned(signed)
          })}
        </Button>
      </DialogFooter>
    </form>
  </DialogContent>;
}
