"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { z } from "zod";
import { ImageUp, Search } from "lucide-react";
import { PageHeader } from "@/components/shell/app-shell";
import { BrandLogo } from "@/components/shell/brand-logo";
import { Badge, type BadgeTone } from "@/components/surface/badge";
import { CardHeader, GlassCard } from "@/components/surface/glass-card";
import { DataTable } from "@/components/surface/data-table";
import { Field, PasswordInput } from "@/components/surface/field";
import { TimePicker } from "@/components/surface/time-picker";
import { useToast } from "@/components/surface/toast";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Person } from "@/components/surface/person";
import { ChangeAuthenticatorButton } from "@/features/auth/change-authenticator";
import { ReauthDialog } from "@/features/auth/reauth-dialog";
import { ResetPasswordButton } from "@/features/employees/reset-password";
import type { AdminData, StellarProvider } from "@/lib/api/admin-c-types";
import { api } from "@/lib/api/client";
import { logoFileProblem } from "@/lib/branding/logo-rules";
import { useBranding, useSetBranding } from "@/lib/hooks/use-branding";
import { DEFAULT_SALARY_POLICY, toMinutes } from "@/lib/payroll";
import { formatTime } from "@/lib/format";
import { t } from "@/lib/i18n";
import { formatInstant } from "@/lib/reports/pdf-content";
import { cn } from "@/lib/utils";
import type { Employee } from "@/types";
import { AdminBoundary, type AdminView } from "./boundary";
import { useAdminCommand } from "./hooks";
import { resetSchema, settingsSchema } from "./schemas";
import {
  dirtySections,
  isFormSection,
  SECTION_FIELDS,
  sectionPayload,
  type FormSection,
  type SettingsValues,
} from "./settings-sections";

const sections = [
  ["company", "adminC.company"],
  ["late-policy", "adminC.latePolicy"],
  ["stellar", "adminC.stellar"],
  ["two-factor", "adminC.twoFactor"],
  ["office-hours", "adminC.officeHours"],
  ["points-salary", "adminC.pointsSalary"],
  ["notifications", "adminC.notifications"],
] as const;

type SectionId = (typeof sections)[number][0];
const sectionLabel = (id: string) => t(sections.find(([key]) => key === id)?.[1] ?? "nav.settings");

/** Where the admin wanted to go when unsaved changes stopped them. */
type PendingLeave = { kind: "section"; from: SectionId; to: SectionId } | { kind: "page"; href: string };

const errorText = (error: unknown) => (error instanceof Error && error.message) || t("auth.genericError");

export function SettingsScreen() {
  return <AdminBoundary>{(view) => <SettingsForm view={view} />}</AdminBoundary>;
}

function SettingsForm({ view }: { view: AdminView }) {
  const router = useRouter();
  const [section, setSection] = useState<SectionId>("company");
  const [saving, setSaving] = useState<FormSection | "all" | null>(null);
  const [errors, setErrors] = useState<Partial<Record<FormSection | "all", string>>>({});
  const [pending, setPending] = useState<PendingLeave | null>(null);
  const [stellarDirty, setStellarDirty] = useState(false);
  const [stellarKey, setStellarKey] = useState(0); // remount = discard the Stellar draft
  const save = useAdminCommand();
  const toast = useToast();
  const form = useForm<z.infer<typeof settingsSchema>>({
    resolver: zodResolver(settingsSchema),
    defaultValues: settingsSchema.parse(view.admin.settings),
  });
  const values = useWatch({ control: form.control });
  const dirty = dirtySections(form.formState.dirtyFields);
  const anyDirty = dirty.length > 0 || stellarDirty;
  const start = toMinutes(values.officeStart ?? "10:00") + (values.graceMinutes ?? 0);
  const lateTime =
    String(Math.floor(start / 60) % 24).padStart(2, "0") + ":" + String(start % 60).padStart(2, "0");

  /** Validates and saves one card (or every card); true when the server accepted it. */
  async function saveSection(target: FormSection | "all"): Promise<boolean> {
    const fields = target === "all" ? undefined : [...SECTION_FIELDS[target]];
    if (!(await form.trigger(fields))) return false;
    setSaving(target);
    setErrors((current) => ({ ...current, [target]: undefined }));
    try {
      const data = await save.mutateAsync({
        kind: "settings",
        value: sectionPayload(view.admin.settings, form.getValues() as SettingsValues, target),
      });
      const saved = settingsSchema.parse(data.settings);
      if (target === "all") form.reset(saved);
      else for (const field of SECTION_FIELDS[target]) form.resetField(field, { defaultValue: saved[field] });
      toast({ title: t("adminC.settingsSaved"), tone: "success" });
      return true;
    } catch (error) {
      const message = errorText(error);
      setErrors((current) => ({ ...current, [target]: message }));
      toast({ title: message, tone: "danger" });
      return false;
    } finally {
      setSaving(null);
    }
  }

  function goToSection(id: SectionId) {
    setSection(id);
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
    window.history.replaceState(null, "", "#" + id);
  }

  function sectionDirty(id: SectionId) {
    return id === "stellar" ? stellarDirty : isFormSection(id) && dirty.includes(id);
  }

  function requestSection(to: SectionId) {
    if (to !== section && sectionDirty(section)) setPending({ kind: "section", from: section, to });
    else goToSection(to);
  }

  function discard(leave: PendingLeave) {
    if (leave.kind === "page") {
      form.reset();
      setStellarKey((key) => key + 1);
    } else if (leave.from === "stellar") setStellarKey((key) => key + 1);
    else if (isFormSection(leave.from))
      for (const field of SECTION_FIELDS[leave.from]) form.resetField(field);
  }

  function proceed(leave: PendingLeave) {
    setPending(null);
    if (leave.kind === "section") goToSection(leave.to);
    else router.push(leave.href);
  }

  // Leaving the page with unsaved changes: the browser asks on reload/close, in-app links ask here.
  useEffect(() => {
    if (!anyDirty) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    const onClick = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.("a[href]");
      if (!(link instanceof HTMLAnchorElement) || link.target === "_blank" || link.hasAttribute("download"))
        return;
      if (link.closest("[data-settings-nav]") || link.getAttribute("href")?.startsWith("#")) return;
      const url = new URL(link.href);
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return;
      event.preventDefault();
      event.stopPropagation();
      setPending({ kind: "page", href: url.pathname + url.search + url.hash });
    };
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [anyDirty]);

  const numeric = (
    name: "graceMinutes" | "latesPerDeduction" | "pointValue",
    label: string,
    hint?: string,
  ) => (
    <Field htmlFor={name} label={label} hint={hint} error={form.formState.errors[name]?.message}>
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

  /** Card header badge + footer: error from the server and the card's own Save button. */
  const unsavedBadge = (id: FormSection) =>
    dirty.includes(id) ? <Badge tone="warning">{t("adminC.unsavedBadge")}</Badge> : undefined;
  const footer = (id: FormSection, extra?: React.ReactNode) => (
    <div className="mt-5 flex flex-col gap-3">
      {errors[id] && (
        <p role="alert" className="text-sm text-danger-text">
          {errors[id]}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-3">
        {extra}
        <Button
          disabled={saving !== null || !dirty.includes(id)}
          aria-busy={saving === id || saving === "all"}
          onClick={() => void saveSection(id)}
        >
          {saving === id || saving === "all" ? t("adminC.saving") : t("adminC.saveSection")}
        </Button>
      </div>
    </div>
  );
  const card = (id: SectionId) => ({
    id,
    className: "scroll-mt-6",
    onFocusCapture: () => setSection(id),
  });

  return (
    <>
      <PageHeader
        breadcrumb={t("adminC.supportBreadcrumb")}
        title={t("nav.settings")}
        subtitle={t("adminC.settingsIntro")}
        actions={
          <Button
            disabled={saving !== null || dirty.length === 0}
            aria-busy={saving === "all"}
            onClick={() => void saveSection("all")}
          >
            {saving === "all" ? t("adminC.saving") : t("adminC.saveAll")}
          </Button>
        }
      />
      {errors.all && (
        <p role="alert" className="text-danger-text">
          {errors.all}
        </p>
      )}
      <div className="grid items-start gap-6 lg:grid-cols-[200px_minmax(0,1fr)]">
        <nav
          data-settings-nav
          aria-label={t("nav.settings")}
          className="glass grid gap-1 p-2 sm:grid-cols-2 lg:sticky lg:top-6 lg:grid-cols-1"
        >
          {sections.map(([id, key]) => (
            <a
              key={id}
              href={"#" + id}
              aria-current={section === id ? "true" : undefined}
              onClick={(event) => {
                event.preventDefault();
                requestSection(id);
              }}
              className={cn(
                "flex items-center justify-between gap-2 rounded-button border border-transparent px-3 py-2 text-sm text-muted hover:bg-white/5 hover:text-white",
                section === id && "border-sky/40 bg-sky-soft text-white",
              )}
            >
              {t(key)}
              {sectionDirty(id) && (
                <span className="size-2 rounded-full bg-warning" aria-label={t("adminC.unsavedBadge")} />
              )}
            </a>
          ))}
        </nav>
        <div className="flex min-w-0 flex-col gap-6">
          <GlassCard {...card("company")}>
            <CardHeader
              title={t("adminC.company")}
              subtitle={t("adminC.companyHint")}
              action={unsavedBadge("company")}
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
              <Field
                htmlFor="company-phone"
                label={t("adminC.phone")}
                error={form.formState.errors.phone?.message}
              >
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
                <Input id="company-timezone" value={values.timezone ?? ""} readOnly />
              </Field>
              <Field htmlFor="company-currency" label={t("adminC.currency")}>
                <Input id="company-currency" value={values.currency ?? ""} readOnly />
              </Field>
            </div>
            {footer("company")}
          </GlassCard>

          <GlassCard {...card("late-policy")}>
            <CardHeader
              title={t("adminC.latePolicy")}
              subtitle={t("adminC.latePolicyHint")}
              action={unsavedBadge("late-policy")}
            />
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
            {footer(
              "late-policy",
              <Button
                variant="secondary"
                disabled={saving !== null}
                onClick={() => {
                  const dirtyOption = { shouldDirty: true, shouldValidate: true };
                  form.setValue("graceMinutes", DEFAULT_SALARY_POLICY.graceMinutes, dirtyOption);
                  form.setValue("latesPerDeduction", DEFAULT_SALARY_POLICY.latesPerDeduction, dirtyOption);
                  form.setValue("lateKpiEnabled", true, dirtyOption);
                }}
              >
                {t("adminC.resetDefault")}
              </Button>,
            )}
          </GlassCard>

          <div {...card("stellar")}>
            <StellarSettings key={stellarKey} admin={view.admin} onDirtyChange={setStellarDirty} />
          </div>

          <div {...card("two-factor")}>
            <TwoFactorSettings view={view} />
          </div>

          <GlassCard {...card("office-hours")}>
            <CardHeader
              title={t("adminC.officeHours")}
              subtitle={t("adminC.officeHint")}
              action={unsavedBadge("office-hours")}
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
            {footer("office-hours")}
          </GlassCard>

          <GlassCard {...card("points-salary")}>
            <CardHeader
              title={t("adminC.pointsSalary")}
              subtitle={t("adminC.pointsHint")}
              action={unsavedBadge("points-salary")}
            />
            {numeric("pointValue", t("adminC.pointValue"))}
            {footer("points-salary")}
          </GlassCard>

          <GlassCard {...card("notifications")}>
            <CardHeader
              title={t("adminC.notifications")}
              subtitle={t("adminC.notificationsHint")}
              action={unsavedBadge("notifications")}
            />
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
            {footer("notifications")}
          </GlassCard>
        </div>
      </div>

      <Dialog open={pending !== null} onOpenChange={(open) => !open && setPending(null)}>
        {pending && (
          <DialogContent
            title={t("adminC.unsavedTitle")}
            description={
              pending.kind === "section"
                ? t("adminC.unsavedBody", { section: sectionLabel(pending.from) })
                : t("adminC.unsavedPageBody")
            }
          >
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setPending(null)}>
                {t("adminC.unsavedStay")}
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  discard(pending);
                  proceed(pending);
                }}
              >
                {t("adminC.unsavedDiscard")}
              </Button>
              {/* The Stellar credential needs the re-check dialog, so it is saved from its card. */}
              {!(pending.kind === "section" && pending.from === "stellar") &&
                !(pending.kind === "page" && stellarDirty) && (
                  <Button
                    type="button"
                    disabled={saving !== null}
                    onClick={async () => {
                      const target =
                        pending.kind === "section" && isFormSection(pending.from) ? pending.from : "all";
                      if (await saveSection(target)) proceed(pending);
                    }}
                  >
                    {saving ? t("adminC.saving") : t("adminC.unsavedSave")}
                  </Button>
                )}
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}

/** Upload / replace / remove the company logo. Every logo on screen updates as soon as it is saved. */
function LogoControls() {
  const branding = useBranding();
  const setBranding = useSetBranding();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const onError = (failure: unknown) => {
    setError(errorText(failure));
    toast({ title: errorText(failure), tone: "danger" });
  };
  const upload = useMutation({
    mutationFn: (file: File) => api.branding.uploadLogo(file),
    onSuccess: (result) => {
      setBranding(result);
      toast({ title: t("adminC.logoUploaded"), tone: "success" });
    },
    onError,
  });
  const remove = useMutation({
    mutationFn: () => api.branding.removeLogo(),
    onSuccess: (result) => {
      setBranding(result);
      toast({ title: t("adminC.logoRemoved"), tone: "success" });
    },
    onError,
  });
  const busy = upload.isPending || remove.isPending;

  async function pick(file: File) {
    setError("");
    const problem = await logoFileProblem(file);
    if (problem) {
      setError(problem);
      return;
    }
    upload.mutate(file);
  }

  return (
    <div className="mb-5">
      <div className="flex flex-wrap items-center gap-3">
        <BrandLogo size={48} />
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = ""; // picking the same file again still triggers a change
            if (file) void pick(file);
          }}
        />
        <Button variant="secondary" size="sm" disabled={busy} onClick={() => input.current?.click()}>
          <ImageUp />
          {upload.isPending
            ? t("adminC.logoUploading")
            : t(branding.data?.logoUrl ? "adminC.replaceLogo" : "adminC.uploadLogo")}
        </Button>
        {branding.data?.logoUrl && (
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => remove.mutate()}>
            {remove.isPending ? t("adminC.saving") : t("adminC.removeLogo")}
          </Button>
        )}
      </div>
      <p className="type-label mt-3 text-xs">{t("adminC.logoHint")}</p>
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger-text">
          {error}
        </p>
      )}
    </div>
  );
}

const providerBadge = {
  disabled: { tone: "warning", label: "adminC.stellarDisabled", hint: "adminC.stellarDisabledHint" },
  test_data: { tone: "info", label: "adminC.stellarTestData", hint: "adminC.stellarTestDataHint" },
  rams: { tone: "success", label: "adminC.stellarLive", hint: "adminC.stellarLiveHint" },
} as const satisfies Record<StellarProvider, { tone: BadgeTone; label: string; hint: string }>;

const syncLabel = {
  succeeded: "adminC.stellarSyncSucceeded",
  failed: "adminC.stellarSyncFailed",
  queued: "adminC.stellarSyncQueued",
  running: "adminC.stellarSyncRunning",
} as const;

/** Real server status, the write-only account/credential (after "Confirm it's you"), devices. */
function StellarSettings({
  admin,
  onDirtyChange,
}: {
  admin: AdminData;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const { stellar, devices } = admin;
  const client = useQueryClient();
  const toast = useToast();
  const [account, setAccount] = useState(stellar.account);
  const [credential, setCredential] = useState("");
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState(false);
  const dirty = credential !== "" || account.trim() !== stellar.account;
  const badge = providerBadge[stellar.provider];

  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  return (
    <GlassCard className="min-w-0">
      <CardHeader
        title={t("adminC.stellar")}
        subtitle={t("adminC.stellarHint")}
        action={<Badge tone={badge.tone}>{t(badge.label)}</Badge>}
      />
      <p className="type-label mb-4 text-xs">{t(badge.hint)}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field htmlFor="stellar-base" label={t("adminC.apiBase")}>
          <Input id="stellar-base" value={stellar.baseUrl || t("adminC.stellarBaseUnset")} readOnly />
        </Field>
        <Field htmlFor="stellar-account" label={t("adminC.stellarAccount")}>
          <Input
            id="stellar-account"
            autoComplete="off"
            maxLength={120}
            value={account}
            onChange={(event) => {
              setAccount(event.target.value);
              setError("");
            }}
          />
        </Field>
        <Field
          htmlFor="stellar-credential"
          label={t("adminC.stellarNewCredential")}
          hint={
            t("adminC.stellarCredential") +
            ": " +
            t(stellar.credentialSet ? "adminC.stellarCredentialSet" : "adminC.stellarCredentialNotSet")
          }
        >
          <PasswordInput
            id="stellar-credential"
            autoComplete="new-password"
            maxLength={2000}
            aria-describedby="stellar-credential-note"
            value={credential}
            onChange={(event) => {
              setCredential(event.target.value);
              setError("");
            }}
          />
        </Field>
        <div className="flex flex-col justify-end gap-1">
          <p className="type-label text-xs">{t("adminC.stellarLastSync")}</p>
          <p className="text-sm text-white">
            {stellar.lastSync
              ? t("adminC.stellarSyncLine", {
                  status: t(syncLabel[stellar.lastSync.status]),
                  when: formatInstant(stellar.lastSync.at),
                  count: stellar.lastSync.inserted,
                })
              : t("adminC.stellarNoSync")}
          </p>
        </div>
      </div>
      <div className="mt-5 flex flex-col gap-3">
        {error && (
          <p role="alert" className="text-sm text-danger-text">
            {error}
          </p>
        )}
        <div className="flex justify-end">
          <Button
            disabled={!dirty || confirming}
            onClick={() => {
              if (!account.trim() || !credential) setError(t("adminC.stellarRequired"));
              else setConfirming(true);
            }}
          >
            {confirming ? t("adminC.saving") : t("adminC.stellarSave")}
          </Button>
        </div>
      </div>
      <div className="mt-5">
        <DataTable
          caption={t("adminC.stellar")}
          rows={devices}
          rowKey={(device) => device.id}
          empty={<p className="type-label px-6 py-10 text-center">{t("adminC.devicesEmpty")}</p>}
          columns={[
            { key: "device", header: t("adminC.deviceId"), cell: (device) => device.id },
            { key: "punches", header: t("adminC.devicePunches"), cell: (device) => device.punches },
            {
              key: "punch",
              header: t("adminC.lastPunch"),
              cell: (device) => formatInstant(device.lastPunch),
            },
          ]}
        />
      </div>
      <ReauthDialog
        open={confirming}
        onOpenChange={setConfirming}
        purpose="credential_admin"
        description={t("adminC.stellarConfirm")}
        confirmLabel={t("adminC.stellarSave")}
        onConfirmed={async () => {
          await api.settings.saveStellar({ account: account.trim(), credential });
          setCredential("");
          await client.invalidateQueries({ queryKey: ["admin-c"] });
          toast({ title: t("adminC.stellarSaved"), tone: "success" });
        }}
      />
    </GlassCard>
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
    <GlassCard className="min-w-0">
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
                <ResetPasswordButton employee={item} variant="ghost" />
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
