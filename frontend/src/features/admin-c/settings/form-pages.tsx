"use client";
import { useState } from "react";
import { Controller, useForm, useWatch, type UseFormReturn } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Badge } from "@/components/surface/badge";
import { CardHeader, GlassCard } from "@/components/surface/glass-card";
import { Field } from "@/components/surface/field";
import { TimePicker } from "@/components/surface/time-picker";
import { useToast } from "@/components/surface/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import type { AdminSettings } from "@/lib/api/admin-c-types";
import { formatTime } from "@/lib/format";
import { t } from "@/lib/i18n";
import { DEFAULT_SALARY_POLICY, toMinutes } from "@/lib/payroll";
import { useAdminCommand } from "../hooks";
import { settingsSchema } from "../schemas";
import {
  dirtySections,
  SECTION_FIELDS,
  sectionPayload,
  type FormSection,
  type SettingsValues,
} from "../settings-sections";
import { useSettingsDirty } from "./leave-guard";
import { LogoControls } from "./logo-controls";
import { AdminSettingsData } from "./skeleton";

const errorText = (error: unknown) => (error instanceof Error && error.message) || t("auth.genericError");

interface SectionForm {
  form: UseFormReturn<SettingsValues>;
  dirty: boolean;
  saving: boolean;
  error: string;
  submit: () => Promise<boolean>;
}

/** One page's form: server values in, only this page's fields saved, Save state and errors. */
function useSectionForm(section: FormSection, server: AdminSettings): SectionForm {
  const save = useAdminCommand();
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const form = useForm<SettingsValues>({
    resolver: zodResolver(settingsSchema),
    defaultValues: settingsSchema.parse(server),
  });
  const dirty = dirtySections(form.formState.dirtyFields).includes(section);

  /** Validates and saves this page; true when the server accepted it. */
  async function submit(): Promise<boolean> {
    if (!(await form.trigger([...SECTION_FIELDS[section]]))) return false;
    setSaving(true);
    setError("");
    try {
      const data = await save.mutateAsync({
        kind: "settings",
        value: sectionPayload(server, form.getValues(), section),
      });
      const saved = settingsSchema.parse(data.settings);
      for (const field of SECTION_FIELDS[section]) form.resetField(field, { defaultValue: saved[field] });
      toast({ title: t("adminC.settingsSaved"), tone: "success" });
      return true;
    } catch (failure) {
      const message = errorText(failure);
      setError(message);
      toast({ title: message, tone: "danger" });
      return false;
    } finally {
      setSaving(false);
    }
  }

  useSettingsDirty(section, dirty, submit);
  return { form, dirty, saving, error, submit };
}

/** Card header badge for unsaved edits. */
const unsavedBadge = (dirty: boolean) =>
  dirty ? <Badge tone="warning">{t("adminC.unsavedBadge")}</Badge> : undefined;

/** Card footer: the server's error message and the page's own Save button. */
function SectionFooter({ state, extra }: { state: SectionForm; extra?: React.ReactNode }) {
  return (
    <div className="mt-5 flex flex-col gap-3">
      {state.error && (
        <p role="alert" className="text-sm text-danger-text">
          {state.error}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-3">
        {extra}
        <Button
          disabled={state.saving || !state.dirty}
          aria-busy={state.saving}
          onClick={() => void state.submit()}
        >
          {state.saving ? t("adminC.saving") : t("adminC.saveSection")}
        </Button>
      </div>
    </div>
  );
}

function NumberField({
  state,
  name,
  label,
}: {
  state: SectionForm;
  name: "graceMinutes" | "latesPerDeduction" | "pointValue";
  label: string;
}) {
  const { form } = state;
  return (
    <Field htmlFor={name} label={label} error={form.formState.errors[name]?.message}>
      <Input
        id={name}
        type="number"
        inputMode="numeric"
        {...form.register(name, { valueAsNumber: true })}
        aria-invalid={Boolean(form.formState.errors[name])}
        aria-describedby={name + "-note"}
      />
    </Field>
  );
}

export function CompanySettingsPage() {
  return (
    <AdminSettingsData page="company">{(admin) => <CompanyCard server={admin.settings} />}</AdminSettingsData>
  );
}

function CompanyCard({ server }: { server: AdminSettings }) {
  const state = useSectionForm("company", server);
  const { form } = state;
  return (
    <GlassCard>
      <CardHeader
        title={t("adminC.company")}
        subtitle={t("adminC.companyHint")}
        action={unsavedBadge(state.dirty)}
      />
      <LogoControls />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          htmlFor="company-name"
          label={t("adminC.companyName")}
          required
          error={form.formState.errors.name?.message}
        >
          <Input id="company-name" {...form.register("name")} />
        </Field>
        <Field htmlFor="company-phone" label={t("adminC.phone")} error={form.formState.errors.phone?.message}>
          <Input id="company-phone" type="tel" autoComplete="tel" {...form.register("phone")} />
        </Field>
        <Field
          htmlFor="company-address"
          className="sm:col-span-2"
          label={t("adminC.address")}
          error={form.formState.errors.address?.message}
        >
          <Input id="company-address" {...form.register("address")} />
        </Field>
        <Field htmlFor="company-timezone" label={t("adminC.timezone")}>
          <Input id="company-timezone" value={server.timezone} readOnly />
        </Field>
        <Field htmlFor="company-currency" label={t("adminC.currency")}>
          <Input id="company-currency" value={server.currency} readOnly />
        </Field>
      </div>
      <SectionFooter state={state} />
    </GlassCard>
  );
}

export function LatePolicySettingsPage() {
  return (
    <AdminSettingsData page="late-policy">
      {(admin) => <LatePolicyCard server={admin.settings} />}
    </AdminSettingsData>
  );
}

function LatePolicyCard({ server }: { server: AdminSettings }) {
  const state = useSectionForm("late-policy", server);
  const { form } = state;
  const [graceMinutes, latesPerDeduction] = useWatch({
    control: form.control,
    name: ["graceMinutes", "latesPerDeduction"],
  });
  const start = toMinutes(server.officeStart ?? "10:00") + (Number(graceMinutes) || 0);
  const lateTime =
    String(Math.floor(start / 60) % 24).padStart(2, "0") + ":" + String(start % 60).padStart(2, "0");
  return (
    <GlassCard>
      <CardHeader
        title={t("adminC.latePolicy")}
        subtitle={t("adminC.latePolicyHint")}
        action={unsavedBadge(state.dirty)}
      />
      <div className="grid gap-4 sm:grid-cols-3">
        <NumberField state={state} name="graceMinutes" label={t("adminC.lateAfter")} />
        <NumberField state={state} name="latesPerDeduction" label={t("adminC.latesPerCut")} />
        <p className="type-body self-center">{t("adminC.fixedDayRate")}</p>
      </div>
      <div className="mt-5 flex items-start justify-between gap-4">
        <div>
          <label htmlFor="late-kpi" className="text-sm font-semibold text-white">
            {t("adminC.lateKpi")}
          </label>
          <p className="type-label mt-1">{t("adminC.lateKpiHint")}</p>
        </div>
        <Controller
          control={form.control}
          name="lateKpiEnabled"
          render={({ field }) => (
            <Switch id="late-kpi" checked={field.value} onCheckedChange={field.onChange} />
          )}
        />
      </div>
      <p className="mt-5 rounded-button border border-warning/30 bg-warning/10 p-4 text-xs text-warning-text">
        {t("adminC.policyPreview", { time: formatTime(lateTime), lates: latesPerDeduction ?? 0 })}
      </p>
      <SectionFooter
        state={state}
        extra={
          <Button
            variant="secondary"
            disabled={state.saving}
            onClick={() => {
              const dirtyOption = { shouldDirty: true, shouldValidate: true };
              form.setValue("graceMinutes", DEFAULT_SALARY_POLICY.graceMinutes, dirtyOption);
              form.setValue("latesPerDeduction", DEFAULT_SALARY_POLICY.latesPerDeduction, dirtyOption);
              form.setValue("lateKpiEnabled", true, dirtyOption);
            }}
          >
            {t("adminC.resetDefault")}
          </Button>
        }
      />
    </GlassCard>
  );
}

export function OfficeHoursSettingsPage() {
  return (
    <AdminSettingsData page="office-hours">
      {(admin) => <OfficeHoursCard server={admin.settings} />}
    </AdminSettingsData>
  );
}

function OfficeHoursCard({ server }: { server: AdminSettings }) {
  const state = useSectionForm("office-hours", server);
  const { form } = state;
  return (
    <GlassCard>
      <CardHeader
        title={t("adminC.officeHours")}
        subtitle={t("adminC.officeHint")}
        action={unsavedBadge(state.dirty)}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        {(["officeStart", "officeEnd"] as const).map((name) => (
          <Field
            key={name}
            htmlFor={"company-" + name}
            label={t(name === "officeStart" ? "employeeForm.officeStart" : "employeeForm.officeEnd")}
            error={form.formState.errors[name]?.message}
          >
            <Controller
              control={form.control}
              name={name}
              render={({ field }) => (
                <TimePicker id={"company-" + name} value={field.value} onChange={field.onChange} />
              )}
            />
          </Field>
        ))}
      </div>
      <SectionFooter state={state} />
    </GlassCard>
  );
}

export function PointsSalarySettingsPage() {
  return (
    <AdminSettingsData page="points-salary">
      {(admin) => <PointsSalaryCard server={admin.settings} />}
    </AdminSettingsData>
  );
}

function PointsSalaryCard({ server }: { server: AdminSettings }) {
  const state = useSectionForm("points-salary", server);
  return (
    <GlassCard>
      <CardHeader
        title={t("adminC.pointsSalary")}
        subtitle={t("adminC.pointsHint")}
        action={unsavedBadge(state.dirty)}
      />
      <NumberField state={state} name="pointValue" label={t("adminC.pointValue")} />
      <SectionFooter state={state} />
    </GlassCard>
  );
}

export function NotificationsSettingsPage() {
  return (
    <AdminSettingsData page="notifications">
      {(admin) => <NotificationsCard server={admin.settings} />}
    </AdminSettingsData>
  );
}

const notifyLabel = {
  points: "adminC.notifyPoints",
  complaints: "adminC.notifyComplaints",
  overtime: "adminC.notifyOvertime",
} as const;

function NotificationsCard({ server }: { server: AdminSettings }) {
  const state = useSectionForm("notifications", server);
  return (
    <GlassCard>
      <CardHeader
        title={t("adminC.notifications")}
        subtitle={t("adminC.notificationsHint")}
        action={unsavedBadge(state.dirty)}
      />
      <div className="space-y-4">
        {(["points", "complaints", "overtime"] as const).map((kind) => (
          <div key={kind} className="flex items-center justify-between gap-4">
            <label htmlFor={"notify-" + kind}>{t(notifyLabel[kind])}</label>
            <Controller
              control={state.form.control}
              name={`notifications.${kind}`}
              render={({ field }) => (
                <Switch id={"notify-" + kind} checked={field.value} onCheckedChange={field.onChange} />
              )}
            />
          </div>
        ))}
      </div>
      <SectionFooter state={state} />
    </GlassCard>
  );
}
