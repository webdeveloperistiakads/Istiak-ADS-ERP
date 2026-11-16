"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Check, Lock, RefreshCw, ShieldCheck } from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { useForm, useWatch } from "react-hook-form";
import { PageHeader } from "@/components/shell/app-shell";
import { Avatar } from "@/components/surface/avatar";
import { Badge } from "@/components/surface/badge";
import { Field, PasswordInput } from "@/components/surface/field";
import { CardHeader, GlassCard } from "@/components/surface/glass-card";
import { useToast } from "@/components/surface/toast";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { MyData } from "@/lib/api/me-types";
import { checkPassword, passwordRules, passwordStrength } from "@/lib/auth/password-rules";
import { formatDayMonth, formatTime, parseDate } from "@/lib/format";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { DateString } from "@/types";
import { useMyCommand } from "./hooks";
import { daysBetween } from "./logic";
import { passwordChangeSchema, type PasswordChangeValues } from "./schemas";
import { currentMoment, MyBoundary } from "./shared";

const ruleLabels = {
  length: "auth.newPassword.ruleLength",
  uppercase: "me.profile.ruleUppercase",
  number: "me.profile.ruleNumber",
  symbol: "me.profile.ruleSymbol",
} as const;

export function MyProfileScreen() {
  return <MyBoundary>{(data) => <Profile data={data} />}</MyBoundary>;
}

/** "12 Jan 2025". */
function formatFullDate(date: DateString): string {
  return `${formatDayMonth(date)} ${parseDate(date).getFullYear()}`;
}

/** "today", "5 days ago", "3 months ago". */
function timeAgo(date: DateString, today: DateString): string {
  const days = daysBetween(date, today);
  if (days <= 0) return t("me.profile.agoToday");
  if (days < 30) return t(days === 1 ? "me.profile.agoDay" : "me.profile.agoDays", { count: days });
  const months = Math.floor(days / 30);
  return t(months === 1 ? "me.profile.agoMonth" : "me.profile.agoMonths", { count: months });
}

function Profile({ data }: { data: MyData }) {
  const { employee } = data;
  const department = data.departments.find((item) => item.id === employee.departmentId)?.name ?? "";
  const weeklyOff = employee.weeklyOff.map((day) => t(`employeeForm.${day}`)).join(", ");
  const details = [
    { id: "username", label: t("me.profile.username"), value: employee.username },
    { id: "employee-id", label: t("me.profile.employeeId"), value: employee.id },
    { id: "department", label: t("people.department"), value: department },
    { id: "role", label: t("people.role"), value: data.roleName },
    {
      id: "office-hours",
      label: t("adminC.officeHours"),
      value: `${formatTime(employee.officeStart)} – ${formatTime(employee.officeEnd)}`,
    },
    { id: "weekly-off", label: t("me.attendance.weeklyOff"), value: weeklyOff || "—" },
  ];

  return (
    <>
      <PageHeader
        breadcrumb={t("nav.daily")}
        title={t("me.profile.title")}
        subtitle={t("me.profile.intro")}
      />
      <div className="grid items-start gap-6 [&>*]:min-w-0 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <GlassCard className="lg:p-8">
          <div className="flex items-center gap-4 border-b border-line-soft pb-5">
            <Avatar
              name={employee.fullName}
              tone={employee.avatarTone}
              size="xl"
              className="size-20 text-2xl"
            />
            <div className="min-w-0">
              <h2 className="type-title">{employee.fullName}</h2>
              <p className="type-body">
                {data.roleName} · {department}
              </p>
              {employee.joiningDate && (
                <Badge tone="info" dot={false} className="mt-2 rounded-md">
                  {t("me.profile.joined", { date: formatFullDate(employee.joiningDate) })}
                </Badge>
              )}
            </div>
          </div>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            {details.map((item) => (
              <Field key={item.id} label={item.label} htmlFor={`profile-${item.id}`}>
                <Input id={`profile-${item.id}`} readOnly value={item.value} />
              </Field>
            ))}
          </div>
          <p className="type-label mt-5 flex items-start gap-2 text-xs">
            <Lock className="mt-0.5 size-3.5 shrink-0" />
            <span>
              {t("me.profile.readOnlyBefore")}{" "}
              <Link href="/me/complaints/" className="font-semibold text-sky-text hover:text-white">
                {t("me.profile.readOnlyLink")}
              </Link>{" "}
              {t("me.profile.readOnlyAfter")}
            </span>
          </p>
        </GlassCard>

        <div className="flex flex-col gap-6">
          <PasswordCard data={data} />
          <TwoFactorCard data={data} />
        </div>
      </div>
    </>
  );
}

function PasswordCard({ data }: { data: MyData }) {
  const now = currentMoment();
  const toast = useToast();
  const command = useMyCommand();
  const form = useForm<PasswordChangeValues>({
    resolver: zodResolver(passwordChangeSchema),
    defaultValues: { current: "", next: "", confirm: "" },
  });
  const { errors } = form.formState;
  const next = useWatch({ control: form.control, name: "next" });
  const rules = checkPassword(next);
  const score = passwordStrength(next);

  function submit(values: PasswordChangeValues) {
    command.mutate(
      { kind: "changePassword", current: values.current, next: values.next },
      {
        onSuccess: () => {
          form.reset();
          toast({
            title: t("me.profile.passwordUpdated"),
            description: t("me.profile.passwordMock"),
            tone: "success",
          });
        },
      },
    );
  }

  return (
    <GlassCard className="lg:p-8">
      <CardHeader
        title={<span className="text-lg">{t("me.profile.changePassword")}</span>}
        subtitle={t("me.profile.lastChanged", {
          when: timeAgo(data.security.passwordChangedOn, now.date),
        })}
      />
      <form noValidate className="flex flex-col gap-4" onSubmit={form.handleSubmit(submit)}>
        <Field
          label={t("me.profile.currentPassword")}
          htmlFor="current-password"
          error={errors.current?.message}
        >
          <PasswordInput
            id="current-password"
            autoComplete="current-password"
            aria-invalid={errors.current ? true : undefined}
            aria-describedby="current-password-note"
            {...form.register("current")}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-3">
            <Field
              label={t("auth.newPassword.password")}
              htmlFor="next-password"
              error={errors.next?.message}
            >
              <PasswordInput
                id="next-password"
                autoComplete="new-password"
                aria-invalid={errors.next ? true : undefined}
                aria-describedby="next-password-rules"
                {...form.register("next")}
              />
            </Field>
            <div aria-hidden className="flex gap-1.5">
              {[1, 2, 3, 4].map((bar) => (
                <span
                  key={bar}
                  className={cn("h-1.5 flex-1 rounded-full", bar <= score ? "bg-success" : "bg-white/10")}
                />
              ))}
            </div>
          </div>
          <Field
            label={t("me.profile.confirmPassword")}
            htmlFor="confirm-new-password"
            error={errors.confirm?.message}
          >
            <PasswordInput
              id="confirm-new-password"
              autoComplete="new-password"
              aria-invalid={errors.confirm ? true : undefined}
              aria-describedby="confirm-new-password-note"
              {...form.register("confirm")}
            />
          </Field>
        </div>
        <ul id="next-password-rules" className="grid grid-cols-2 gap-x-4 gap-y-2">
          {passwordRules.map(({ id }) => (
            <li
              key={id}
              className={cn("flex items-center gap-2 text-[13px]", rules[id] ? "text-body" : "text-muted")}
            >
              <span
                className={cn(
                  "flex size-[18px] shrink-0 items-center justify-center rounded-full border",
                  rules[id]
                    ? "border-success/60 bg-success/20 text-success-text"
                    : "border-white/20 text-transparent",
                )}
              >
                <Check className="size-3" strokeWidth={3} />
              </span>
              {t(ruleLabels[id])}
              <span className="sr-only">
                {t(rules[id] ? "auth.newPassword.ruleMet" : "auth.newPassword.ruleNotMet")}
              </span>
            </li>
          ))}
        </ul>
        {command.error && (
          <p role="alert" className="text-sm text-danger-text">
            {command.error.message}
          </p>
        )}
        <div className="flex justify-end">
          <Button type="submit" variant="secondary" disabled={score < 4 || command.isPending}>
            {t("me.profile.updatePassword")}
          </Button>
        </div>
      </form>
    </GlassCard>
  );
}

type Confirm = "move" | "regenerate" | null;

function TwoFactorCard({ data }: { data: MyData }) {
  const now = currentMoment();
  const toast = useToast();
  const command = useMyCommand();
  const [confirm, setConfirm] = React.useState<Confirm>(null);
  const [newCodes, setNewCodes] = React.useState<string[] | null>(null);
  const { security, employee } = data;
  const isOn = employee.twoFactor === "on";

  const lastUsed = security.lastLogin
    ? t("me.profile.lastUsed", {
        when:
          security.lastLogin.slice(0, 10) === now.date
            ? t("me.profile.todayAt", { time: formatTime(security.lastLogin.slice(11, 16)) })
            : formatFullDate(security.lastLogin.slice(0, 10)),
      })
    : t("adminC.never");

  function close() {
    setConfirm(null);
    setNewCodes(null);
  }

  function run() {
    if (confirm === "move") {
      command.mutate(
        { kind: "moveAuthenticator" },
        {
          onSuccess: () => {
            close();
            toast({ title: t("me.profile.moveDone"), description: t("adminC.mockOnly") });
          },
        },
      );
    }
    if (confirm === "regenerate") {
      command.mutate(
        { kind: "regenerateBackupCodes" },
        { onSuccess: (result) => setNewCodes(result.backupCodes ?? []) },
      );
    }
  }

  return (
    <GlassCard className="lg:p-8">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-button border border-sky/40 bg-sky/15 text-sky-text">
            <ShieldCheck className="size-6" />
          </span>
          <div>
            <h2 className="type-card text-lg">{t("me.profile.twoStep")}</h2>
            <p className="type-label">
              {security.twoFactorSetOn
                ? t("me.profile.setUpOn", { date: formatFullDate(security.twoFactorSetOn) })
                : t("me.profile.authenticator")}
            </p>
          </div>
        </div>
        <Badge tone={isOn ? "success" : "warning"}>{t(isOn ? "people.on" : "people.notSet")}</Badge>
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-b border-line-soft pb-4">
        <div>
          <p className="text-sm font-semibold text-white">{t("me.profile.authenticatorApp")}</p>
          <p className="type-label text-xs">
            {security.authenticatorDevice} · {lastUsed}
          </p>
        </div>
        <Button variant="secondary" size="sm" disabled={!isOn} onClick={() => setConfirm("move")}>
          {t("me.profile.moveToNewPhone")}
        </Button>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-white">{t("me.profile.backupCodes")}</p>
          <p className="type-label text-xs">
            <span className="text-warning-text">
              {t("me.profile.codesLeft", { count: security.backupCodesLeft })}
            </span>{" "}
            · {t("me.profile.codesOnce")}
          </p>
        </div>
        <Button variant="secondary" size="sm" disabled={!isOn} onClick={() => setConfirm("regenerate")}>
          <RefreshCw />
          {t("me.profile.regenerate")}
        </Button>
      </div>

      <p className="glass-tint mt-5 px-4 py-3.5 text-[13px] leading-5 text-body">
        {t("me.profile.codesNote")}
      </p>

      <Dialog open={confirm !== null} onOpenChange={(open) => !open && close()}>
        {confirm && (
          <DialogContent
            eyebrow={t("me.profile.twoStep")}
            title={t(confirm === "move" ? "me.profile.moveTitle" : "me.profile.regenerateTitle")}
            description={
              newCodes
                ? t("me.profile.newCodesBody")
                : t(confirm === "move" ? "me.profile.moveBody" : "me.profile.regenerateBody")
            }
          >
            {newCodes && (
              <ul className="well tabular grid grid-cols-2 gap-x-6 gap-y-2 p-4 font-mono text-sm text-white">
                {newCodes.map((code) => (
                  <li key={code}>{code}</li>
                ))}
              </ul>
            )}
            {command.error && (
              <p role="alert" className="text-sm text-danger-text">
                {command.error.message}
              </p>
            )}
            <DialogFooter>
              {newCodes ? (
                <Button onClick={close}>{t("me.profile.savedCodes")}</Button>
              ) : (
                <>
                  <Button variant="secondary" onClick={close}>
                    {t("common.cancel")}
                  </Button>
                  <Button disabled={command.isPending} onClick={run}>
                    {t(confirm === "move" ? "me.profile.moveConfirm" : "me.profile.regenerateConfirm")}
                  </Button>
                </>
              )}
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </GlassCard>
  );
}
