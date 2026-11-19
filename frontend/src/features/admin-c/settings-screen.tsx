"use client";
import { useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { Search } from "lucide-react";
import { PageHeader } from "@/components/shell/app-shell";
import { BrandLogo } from "@/components/shell/brand-logo";
import { Badge } from "@/components/surface/badge";
import { CardHeader, GlassCard } from "@/components/surface/glass-card";
import { DataTable } from "@/components/surface/data-table";
import { Field } from "@/components/surface/field";
import { Select } from "@/components/surface/select";
import { TimePicker } from "@/components/surface/time-picker";
import { useToast } from "@/components/surface/toast";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Person } from "@/components/surface/person";
import { ChangeAuthenticatorButton } from "@/features/auth/change-authenticator";
import { ReauthDialog } from "@/features/auth/reauth-dialog";
import { DEFAULT_SALARY_POLICY, toMinutes } from "@/lib/payroll";
import { formatTime } from "@/lib/format";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { Employee } from "@/types";
import { AdminBoundary, type AdminView } from "./boundary";
import { useAdminCommand } from "./hooks";
import { resetSchema, settingsSchema } from "./schemas";
const sections = [
  ["company", "adminC.company"],
  ["late-policy", "adminC.latePolicy"],
  ["stellar", "adminC.stellar"],
  ["two-factor", "adminC.twoFactor"],
  ["office-hours", "adminC.officeHours"],
  ["points-salary", "adminC.pointsSalary"],
  ["notifications", "adminC.notifications"],
] as const;

export function SettingsScreen() {
  return <AdminBoundary>{(view) => <SettingsForm view={view} />}</AdminBoundary>;
}

function SettingsForm({ view }: { view: AdminView }) {
  const [section, setSection] = useState("company");
  const [showKey, setShowKey] = useState(false);
  const save = useAdminCommand();
  const toast = useToast();
  const form = useForm<z.infer<typeof settingsSchema>>({
    resolver: zodResolver(settingsSchema),
    defaultValues: settingsSchema.parse(view.admin.settings),
  });
  const values = useWatch({
    control: form.control,
  });
  const start = toMinutes(values.officeStart ?? "10:00") + (values.graceMinutes ?? 0);
  const lateTime =
    String(Math.floor(start / 60) % 24).padStart(2, "0") + ":" + String(start % 60).padStart(2, "0");
  const notifySaved = () =>
    toast({
      title: t("adminC.settingsSaved"),
      tone: "success",
    });
  async function savePolicy() {
    if (!(await form.trigger(["graceMinutes", "latesPerDeduction", "lateKpiEnabled"]))) return;
    save.mutate(
      {
        kind: "settings",
        value: {
          ...view.admin.settings,
          graceMinutes: form.getValues("graceMinutes"),
          latesPerDeduction: form.getValues("latesPerDeduction"),
          lateKpiEnabled: form.getValues("lateKpiEnabled"),
        },
      },
      {
        onSuccess: notifySaved,
      },
    );
  }
  const numeric = (name: "graceMinutes" | "latesPerDeduction" | "pointValue", label: string) => (
    <Field htmlFor={name} label={label} error={form.formState.errors[name]?.message}>
      <Input
        id={name}
        form="settings-form"
        type="number"
        {...form.register(name, {
          valueAsNumber: true,
        })}
        aria-invalid={Boolean(form.formState.errors[name])}
        aria-describedby={name + "-note"}
      />
    </Field>
  );
  return (
    <>
      <PageHeader
        breadcrumb={t("adminC.supportBreadcrumb")}
        title={t("nav.settings")}
        subtitle={t("adminC.settingsIntro")}
        actions={
          <Button form="settings-form" type="submit" disabled={save.isPending}>
            {t("people.save")}
          </Button>
        }
      />
      <form
        id="settings-form"
        className="contents"
        noValidate
        onSubmit={form.handleSubmit((value) =>
          save.mutate(
            {
              kind: "settings",
              value,
            },
            {
              onSuccess: (data) => {
                form.reset(settingsSchema.parse(data.settings));
                notifySaved();
              },
            },
          ),
        )}
      />
      {save.error && (
        <p role="alert" className="text-danger-text">
          {save.error.message}
        </p>
      )}
      <div className="grid items-start gap-6 lg:grid-cols-[200px_minmax(0,1fr)]">
        <nav
          aria-label={t("nav.settings")}
          className="glass grid gap-1 p-2 sm:grid-cols-2 lg:sticky lg:top-6 lg:grid-cols-1"
        >
          {sections.map(([id, key]) => (
            <a
              key={id}
              href={"#" + id}
              onClick={() => setSection(id)}
              className={cn(
                "rounded-button border border-transparent px-3 py-2 text-sm text-muted hover:bg-white/5 hover:text-white",
                section === id && "border-sky/40 bg-sky-soft text-white",
              )}
            >
              {t(key)}
            </a>
          ))}
        </nav>
        <div className="flex min-w-0 flex-col gap-6">
          <GlassCard id="company" className="scroll-mt-6">
            <CardHeader title={t("adminC.company")} subtitle={t("adminC.companyHint")} />
            <div className="mb-5 flex flex-wrap items-center gap-3">
              <BrandLogo size={48} />
              <Button
                variant="secondary"
                size="sm"
                onClick={() =>
                  toast({
                    title: t("adminC.mockOnly"),
                  })
                }
              >
                {t("adminC.replaceLogo")}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  toast({
                    title: t("adminC.mockOnly"),
                  })
                }
              >
                {t("adminC.replaceFavicon")}
              </Button>
            </div>
            <p className="type-label mb-5 text-xs">{t("adminC.logoHint")}</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                htmlFor="company-name"
                label={t("adminC.companyName")}
                required
                error={form.formState.errors.name?.message}
              >
                <Input id="company-name" form="settings-form" {...form.register("name")} />
              </Field>
              <Field
                htmlFor="company-phone"
                label={t("adminC.phone")}
                error={form.formState.errors.phone?.message}
              >
                <Input id="company-phone" form="settings-form" {...form.register("phone")} />
              </Field>
              <Field
                htmlFor="company-address"
                className="sm:col-span-2"
                label={t("adminC.address")}
                error={form.formState.errors.address?.message}
              >
                <Input id="company-address" form="settings-form" {...form.register("address")} />
              </Field>
              <Field htmlFor="company-timezone" label={t("adminC.timezone")}>
                <Input id="company-timezone" value={values.timezone} readOnly />
              </Field>
              <Field htmlFor="company-currency" label={t("adminC.currency")}>
                <Input id="company-currency" value={values.currency} readOnly />
              </Field>
            </div>
          </GlassCard>
          <GlassCard id="late-policy" className="scroll-mt-6">
            <CardHeader title={t("adminC.latePolicy")} subtitle={t("adminC.latePolicyHint")} />
            <div className="grid gap-4 sm:grid-cols-3">
              {numeric("graceMinutes", t("adminC.lateAfter"))}
              {numeric("latesPerDeduction", t("adminC.latesPerCut"))}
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
              {t("adminC.policyPreview", {
                time: formatTime(lateTime),
                lates: values.latesPerDeduction ?? 0,
              })}
            </p>
            <div className="mt-5 flex flex-wrap justify-end gap-3">
              <Button
                variant="secondary"
                onClick={() => {
                  form.setValue("graceMinutes", DEFAULT_SALARY_POLICY.graceMinutes);
                  form.setValue("latesPerDeduction", DEFAULT_SALARY_POLICY.latesPerDeduction);
                  form.setValue("lateKpiEnabled", true);
                }}
              >
                {t("adminC.resetDefault")}
              </Button>
              <Button disabled={save.isPending} onClick={savePolicy}>
                {t("adminC.savePolicy")}
              </Button>
            </div>
          </GlassCard>
          <GlassCard id="stellar" className="scroll-mt-6">
            <CardHeader
              title={t("adminC.stellar")}
              subtitle={t("adminC.stellarHint")}
              action={<Badge tone="success">{t("adminC.connected")}</Badge>}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field htmlFor="stellar-base" label={t("adminC.apiBase")}>
                <Input id="stellar-base" value="https://stellar.mock.invalid" readOnly />
              </Field>
              <Field htmlFor="stellar-key" label={t("adminC.apiKey")}>
                <Input
                  id="stellar-key"
                  type={showKey ? "text" : "password"}
                  value={values.stellarKey}
                  readOnly
                  trailing={
                    <button
                      type="button"
                      aria-pressed={showKey}
                      className="rounded text-xs font-semibold text-sky-text"
                      onClick={() => setShowKey(!showKey)}
                    >
                      {t(showKey ? "common.hide" : "common.show")}
                    </button>
                  }
                />
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={save.isPending}
                  onClick={() => {
                    const key = "mock-stellar-" + crypto.randomUUID();
                    form.setValue("stellarKey", key);
                    save.mutate(
                      {
                        kind: "settings",
                        value: {
                          ...view.admin.settings,
                          stellarKey: key,
                        },
                      },
                      {
                        onSuccess: () =>
                          toast({
                            title: t("adminC.rotated"),
                          }),
                      },
                    );
                  }}
                >
                  {t("adminC.rotate")}
                </Button>
              </Field>
              <Field htmlFor="sync-interval" label={t("adminC.syncEvery")}>
                <Controller
                  control={form.control}
                  name="syncInterval"
                  render={({ field }) => (
                    <Select
                      id="sync-interval"
                      value={String(field.value)}
                      onChange={(value) => field.onChange(Number(value))}
                      options={[1, 5, 10, 15, 30].map((value) => ({
                        value: String(value),
                        label: t("adminC.minutes", {
                          count: value,
                        }),
                      }))}
                    />
                  )}
                />
              </Field>
              <div className="flex items-end">
                <Button
                  variant="secondary"
                  onClick={() =>
                    toast({
                      title: t("adminC.connectionOk"),
                      tone: "success",
                    })
                  }
                >
                  {t("adminC.testConnection")}
                </Button>
              </div>
            </div>
            <div className="mt-5">
              <DataTable
                caption={t("adminC.stellar")}
                rows={view.admin.devices}
                rowKey={(device) => device.id}
                columns={[
                  {
                    key: "device",
                    header: t("adminC.device"),
                    cell: (device) => device.name,
                  },
                  {
                    key: "serial",
                    header: t("adminC.serial"),
                    cell: (device) => device.serial,
                  },
                  {
                    key: "location",
                    header: t("adminC.location"),
                    cell: (device) => device.location,
                  },
                  {
                    key: "status",
                    header: t("adminC.status"),
                    cell: () => <Badge tone="success">{t("adminC.online")}</Badge>,
                  },
                  {
                    key: "punch",
                    header: t("adminC.lastPunch"),
                    cell: (device) => formatTime(device.lastPunch),
                  },
                ]}
              />
            </div>
          </GlassCard>
          <TwoFactorSettings view={view} />
          <GlassCard id="office-hours" className="scroll-mt-6">
            <CardHeader title={t("adminC.officeHours")} subtitle={t("adminC.officeHint")} />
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
          </GlassCard>
          <GlassCard id="points-salary" className="scroll-mt-6">
            <CardHeader title={t("adminC.pointsSalary")} />
            {numeric("pointValue", t("adminC.pointValue"))}
          </GlassCard>
          <GlassCard id="notifications" className="scroll-mt-6">
            <CardHeader title={t("adminC.notifications")} />
            <div className="space-y-4">
              {(["points", "complaints", "overtime"] as const).map((kind) => (
                <div key={kind} className="flex items-center justify-between gap-4">
                  <label htmlFor={"notify-" + kind}>
                    {t(
                      kind === "points"
                        ? "adminC.notifyPoints"
                        : kind === "complaints"
                          ? "adminC.notifyComplaints"
                          : "adminC.notifyOvertime",
                    )}
                  </label>
                  <Controller
                    control={form.control}
                    name={`notifications.${kind}`}
                    render={({ field }) => (
                      <Switch id={"notify-" + kind} checked={field.value} onCheckedChange={field.onChange} />
                    )}
                  />
                </div>
              ))}
            </div>
          </GlassCard>
        </div>
      </div>
    </>
  );
}

function TwoFactorSettings({ view }: { view: AdminView }) {
  const [search, setSearch] = useState("");
  const [employee, setEmployee] = useState<Employee | null>(null);
  // Reason entered; the reset itself waits for the "credential_admin" re-check.
  const [pending, setPending] = useState<{ employee: Employee; reason: string } | null>(null);
  const save = useAdminCommand();
  const toast = useToast();
  const filtered = view.employees.filter((item) =>
    (item.fullName + " " + item.username).toLowerCase().includes(search.trim().toLowerCase()),
  );
  return (
    <GlassCard id="two-factor" className="min-w-0 scroll-mt-6">
      <CardHeader
        title={t("adminC.reset2faTitle")}
        subtitle={t("adminC.reset2faHint")}
        action={
          <span className="type-label">
            {t("adminC.twoFactorCount", {
              on: view.employees.filter((item) => item.twoFactor === "on").length,
              total: view.employees.length,
            })}
          </span>
        }
      />
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-line-soft pb-4">
        <div>
          <p className="text-sm font-semibold text-white">{t("auth.change.yours")}</p>
          <p className="type-label text-xs">{t("auth.change.yoursHint")}</p>
        </div>
        <ChangeAuthenticatorButton />
      </div>
      <Input
        icon={<Search />}
        className="mb-4"
        aria-label={t("people.search")}
        placeholder={t("people.search")}
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      <DataTable
        key={search}
        caption={t("adminC.twoFactor")}
        rows={filtered}
        rowKey={(item) => item.id}
        pageSize={5}
        columns={[
          {
            key: "employee",
            header: t("people.employee"),
            cell: (item) => <Person employee={item} department={"@" + item.username} />,
          },
          {
            key: "status",
            header: t("people.twoFactor"),
            cell: (item) => (
              <Badge tone={item.twoFactor === "on" ? "success" : "warning"}>
                {t(item.twoFactor === "on" ? "people.on" : "people.notSet")}
              </Badge>
            ),
          },
          {
            key: "backup",
            header: t("adminC.backupCodes"),
            cell: (item) =>
              t("me.profile.codesLeft", {
                count:
                  view.admin.security.find((record) => record.employeeId === item.id)?.backupCodesLeft ?? 0,
              }),
          },
          {
            key: "login",
            header: t("adminC.lastLogin"),
            cell: (item) =>
              view.admin.security
                .find((record) => record.employeeId === item.id)
                ?.lastLogin?.replace("T", " · ") ?? t("adminC.never"),
          },
          {
            key: "actions",
            header: t("people.actions"),
            cell: (item) => (
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => setEmployee(item)}>
                  {t("adminC.reset2fa")}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    toast({
                      title: t("adminC.slipResent"),
                    })
                  }
                >
                  {t("adminC.resendSlip")}
                </Button>
              </div>
            ),
          },
        ]}
      />
      <p className="type-label mt-4">{t("adminC.verifyIdentity")}</p>
      <Dialog
        open={Boolean(employee)}
        onOpenChange={(open) => {
          if (!open) setEmployee(null);
        }}
      >
        {employee && (
          <ResetForm
            employee={employee}
            close={() => setEmployee(null)}
            onReady={(reason) => {
              setEmployee(null);
              setPending({ employee, reason });
            }}
          />
        )}
      </Dialog>
      <ReauthDialog
        open={pending !== null}
        onOpenChange={(open) => !open && setPending(null)}
        purpose="credential_admin"
        description={t("adminC.resetConfirm", { name: pending?.employee.fullName ?? "" })}
        confirmLabel={t("adminC.reset2fa")}
        onConfirmed={async () => {
          if (!pending) return;
          await save.mutateAsync({
            kind: "reset2fa",
            employeeId: pending.employee.id,
            reason: pending.reason,
          });
          toast({ title: t("adminC.resetDone"), tone: "success" });
        }}
      />
    </GlassCard>
  );
}

function ResetForm({
  employee,
  close,
  onReady,
}: {
  employee: Employee;
  close: () => void;
  onReady: (reason: string) => void;
}) {
  const form = useForm<z.infer<typeof resetSchema>>({
    resolver: zodResolver(resetSchema),
    defaultValues: {
      employeeId: employee.id,
      reason: "",
    },
  });
  return (
    <DialogContent
      title={t("adminC.reset2fa")}
      description={employee.fullName + " · " + t("adminC.verifyIdentity")}
    >
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={form.handleSubmit((value) => onReady(value.reason))}
      >
        <Field
          htmlFor="reset-reason"
          label={t("adminC.resetReason")}
          required
          error={form.formState.errors.reason?.message}
        >
          <Textarea
            id="reset-reason"
            maxLength={200}
            {...form.register("reason")}
            aria-invalid={Boolean(form.formState.errors.reason)}
            aria-describedby="reset-reason-note"
          />
        </Field>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={close}>
            {t("common.cancel")}
          </Button>
          <Button type="submit">{t("employeeForm.resetPasswordContinue")}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
