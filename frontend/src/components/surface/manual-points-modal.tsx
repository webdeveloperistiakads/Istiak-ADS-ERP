"use client";

import { useForm, Controller, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/surface/field";
import { Select } from "@/components/surface/select";
import { Textarea } from "@/components/ui/input";
import { GlassCard } from "@/components/surface/glass-card";
import { CheckField } from "@/components/surface/check-field";
import { Stepper } from "@/components/surface/stepper";
import { manualPointsSchema } from "@/lib/schemas/work";
import { useWorkCommand } from "@/lib/hooks/use-work";
import { useCompanySettings } from "@/lib/hooks/use-company-settings";
import { formatBdt, formatSigned } from "@/lib/format";
import { pointsToBdt } from "@/lib/payroll";
import { t } from "@/lib/i18n";
import type { Employee } from "@/types";
import { useState } from "react";

export function ManualPointsForm({
  direction,
  employees,
  close,
  employeeId = "",
  adjustsEntryId,
}: {
  direction: "reward" | "deduct";
  employees: Employee[];
  close: () => void;
  employeeId?: string;
  adjustsEntryId?: string;
}) {
  const [requestKey] = useState(() => crypto.randomUUID());
  const save = useWorkCommand();
  const settings = useCompanySettings();
  const form = useForm<z.infer<typeof manualPointsSchema>>({
    resolver: zodResolver(manualPointsSchema),
    defaultValues: {
      employeeId,
      direction,
      points: 2,
      reason: "",
      notify: true,
      adjustsEntryId,
    },
  });
  const values = useWatch({
    control: form.control,
  });
  const signed = (values.points ?? 0) * (values.direction === "reward" ? 1 : -1);

  return (
    <DialogContent eyebrow={t("work.manualEyebrow")} title={t("work.manualTitle")}>
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={form.handleSubmit((value) => {
          save.mutate(
            {
              kind: "manual",
              idempotencyKey: requestKey,
              value,
            },
            {
              onSuccess: close,
            },
          );
        })}
      >
        <p className="type-label">{t("work.additiveOnly")}</p>
        {adjustsEntryId && <p className="type-label">{t("work.correctionFor", { id: adjustsEntryId })}</p>}
        <Field
          htmlFor="manual-employee"
          label={t("people.employee")}
          required
          error={form.formState.errors.employeeId?.message}
        >
          <Controller
            control={form.control}
            name="employeeId"
            render={({ field }) => (
              <Select
                id="manual-employee"
                value={field.value}
                onChange={field.onChange}
                disabled={Boolean(adjustsEntryId)}
                options={employees.map((e) => ({
                  value: e.id,
                  label: e.fullName + " · " + e.id,
                }))}
              />
            )}
          />
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field htmlFor="manual-direction" label={t("work.type")}>
            <Controller
              control={form.control}
              name="direction"
              render={({ field }) => (
                <Select
                  id="manual-direction"
                  value={field.value}
                  onChange={field.onChange}
                  options={[
                    {
                      value: "reward",
                      label: t("work.add"),
                    },
                    {
                      value: "deduct",
                      label: t("work.deduct"),
                    },
                  ]}
                />
              )}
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
              render={({ field }) => (
                <Stepper id="manual-points" value={field.value} onChange={field.onChange} />
              )}
            />
          </Field>
        </div>
        <Field
          htmlFor="manual-reason"
          label={t("work.reason")}
          required
          error={form.formState.errors.reason?.message}
          hint={
            <span className="flex justify-between gap-3">
              <span>{t("work.reasonHint")}</span>
              <span className="shrink-0">{values.reason?.length ?? 0} / 200</span>
            </span>
          }
        >
          <Textarea
            id="manual-reason"
            maxLength={200}
            {...form.register("reason")}
            aria-invalid={Boolean(form.formState.errors.reason)}
            aria-describedby="manual-reason-note"
          />
        </Field>
        <GlassCard surface="tint" padding="sm" className="flex justify-between gap-3">
          <span>{t("work.salaryEffect")}</span>
          <strong className={signed >= 0 ? "text-success-text" : "text-danger-text"}>
            {formatBdt(pointsToBdt(signed, settings.data), true)}
          </strong>
        </GlassCard>
        <Controller
          control={form.control}
          name="notify"
          render={({ field }) => (
            <CheckField
              id="manual-notify"
              label={t("work.notify")}
              checked={field.value}
              onChange={field.onChange}
            />
          )}
        />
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
            {t("work.manualSave", {
              points: formatSigned(signed),
            })}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
