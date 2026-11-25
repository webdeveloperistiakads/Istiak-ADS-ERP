"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import { Check, RefreshCw, UserRound, BriefcaseBusiness, Clock3, Users } from "lucide-react";
import { PageHeader } from "@/components/shell/app-shell";
import { Avatar } from "@/components/surface/avatar";
import { Badge } from "@/components/surface/badge";
import { DatePicker } from "@/components/surface/date-picker";
import { EmptyState } from "@/components/surface/empty-state";
import { Field } from "@/components/surface/field";
import { CardHeader, GlassCard } from "@/components/surface/glass-card";
import { Select } from "@/components/surface/select";
import { SegmentedControl } from "@/components/surface/segmented-control";
import { TimePicker } from "@/components/surface/time-picker";
import { useToast } from "@/components/surface/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api/client";
import { useTwoFactorEnabled } from "@/lib/auth/session";
import { generateTempPassword, generateUsername, nextEmployeeId } from "@/lib/employees";
import { formatBdt, formatTime } from "@/lib/format";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { CompanySettings, Department, Employee, JobRole, Weekday } from "@/types";
import { toMinutes } from "@/lib/payroll";
import { useCompanySettings } from "@/lib/hooks/use-company-settings";
import { usePeople, useSaveEmployee } from "./hooks";
import {
  createEmployeeSchema,
  editEmployeeSchema,
  employeeSavePayload,
  type EmployeeValues,
} from "./schemas";
import { QueryState } from "./query-state";
import { CatalogPicker } from "./catalog-picker";
import { LoginSlip } from "./login-slip";
import { ResetPasswordCard } from "./reset-password";

function initialValues(
  employees: Employee[],
  employee?: Employee,
  settings?: CompanySettings,
): EmployeeValues {
  return {
    id: nextEmployeeId(employees),
    fullName: "",
    username: "",
    tempPassword: "",
    departmentId: "",
    roleId: "",
    joiningDate: "",
    baseSalary: 0,
    fingerprintId: "",
    reportsTo: "",
    workingHours: settings ? (toMinutes(settings.officeEnd) - toMinutes(settings.officeStart)) / 60 : 9,
    officeStart: settings?.officeStart ?? "10:00",
    officeEnd: settings?.officeEnd ?? "19:00",
    graceMinutes: settings?.graceMinutes ?? 10,
    weeklyOff: ["fri"],
    status: "active",
    ...employee,
  };
}

export function EmployeeEditor({ editing = false }: { editing?: boolean }) {
  const params = useSearchParams();
  const id = params.get("id");
  const people = usePeople();
  const settings = useCompanySettings();
  const router = useRouter();
  const [mode, setMode] = useState<"create" | "edit">(editing ? "edit" : "create");
  const [selectedId, setSelectedId] = useState(id ?? "");

  if (people.error || settings.error) {
    return (
      <QueryState
        error={people.error || settings.error}
        retry={() => {
          people.retry();
          void settings.refetch();
        }}
      />
    );
  }

  if (people.loading || !settings.data) return <QueryState />;

  const employeeId = selectedId || (mode === "edit" && !editing ? people.employees.data![0]?.id : id);
  const employee = people.employees.data!.find((e) => e.id === employeeId);

  if (editing && !employee) {
    return (
      <EmptyState
        icon={<Users />}
        title={t("people.missing")}
        action={
          <Button asChild>
            <Link href="/admin/employees/">{t("people.back")}</Link>
          </Button>
        }
      />
    );
  }

  return (
    <>
      <GlassCard surface="tint" className="flex flex-wrap items-end gap-4">
        <SegmentedControl
          value={mode}
          aria-label={t("qa.employeeMode")}
          onChange={(value) => {
            if (value === "create" && editing) router.push("/admin/employees/new/");
            else setMode(value);
          }}
          options={[
            { value: "create", label: t("qa.createMode") },
            { value: "edit", label: t("qa.editMode") },
          ]}
        />
        {mode === "edit" && (
          <Field label={t("people.employee")} htmlFor="existing-employee" className="w-full sm:w-80">
            <Select
              id="existing-employee"
              value={employeeId ?? ""}
              onChange={setSelectedId}
              options={people.employees.data!.map((person) => ({
                value: person.id,
                label: `${person.fullName} · ${person.id}`,
              }))}
            />
          </Field>
        )}
      </GlassCard>
      <EmployeeForm
        key={mode === "edit" ? employeeId : "new"}
        employees={people.employees.data!}
        departments={people.departments.data!}
        roles={people.roles.data!}
        employee={mode === "edit" ? employee : undefined}
        companySettings={settings.data}
      />
    </>
  );
}

function EmployeeForm({
  employees,
  departments,
  roles,
  employee,
  companySettings,
}: {
  employees: Employee[];
  departments: Department[];
  roles: JobRole[];
  employee?: Employee;
  companySettings: CompanySettings;
}) {
  const router = useRouter();
  const toast = useToast();
  const twoFactorOn = useTwoFactorEnabled();
  const save = useSaveEmployee();
  const [saveError, setSaveError] = useState("");
  const form = useForm<EmployeeValues>({
    resolver: zodResolver(employee ? editEmployeeSchema : createEmployeeSchema),
    defaultValues: initialValues(employees, employee, companySettings),
  });
  const values = useWatch({ control: form.control }) as EmployeeValues;
  const errors = form.formState.errors;
  const available = useQuery({
    queryKey: ["people", "username", values.username, employee?.id],
    queryFn: () => api.employees.usernameAvailable(values.username, employee?.id),
    enabled: /^[a-z0-9][a-z0-9._]{2,39}$/.test(values.username ?? ""),
  });

  const usernameHint = values.username
    ? available.isFetching
      ? t("employeeForm.checking")
      : available.error
        ? t("people.error")
        : available.data
          ? t("employeeForm.available")
          : t("employeeForm.unavailable")
    : undefined;

  const fieldProps = (name: keyof EmployeeValues) => ({
    id: name,
    "aria-invalid": Boolean(errors[name]),
    "aria-describedby": `${name}-note`,
  });

  async function submit(input: EmployeeValues, another: boolean) {
    setSaveError("");
    const check = await available.refetch();
    if (check.error) {
      setSaveError(t("people.error"));
      return;
    }
    if (!check.data) {
      form.setError("username", { message: t("employeeForm.unavailable") });
      return;
    }
    // The slip password goes to the server once on create (stored only as a hash there).
    const value = employeeSavePayload(input, Boolean(employee));
    try {
      const saved = await save.mutateAsync({ value, editingId: employee?.id });
      toast({ title: t(employee ? "people.saved" : "employeeForm.created"), tone: "success" });
      if (another) {
        form.reset({
          ...initialValues(
            [...employees.filter((e) => e.id !== saved.id), saved],
            undefined,
            companySettings,
          ),
          tempPassword: generateTempPassword(),
        });
        window.scrollTo({ top: 0, behavior: "smooth" });
      } else {
        router.push("/admin/employees/");
      }
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : t("auth.genericError"));
    }
  }

  const selectField = (
    name: "departmentId" | "roleId" | "reportsTo" | "status",
    label: string,
    options: { value: string; label: string }[] = [],
  ) => (
    <Field
      label={label}
      htmlFor={name}
      error={errors[name]?.message}
      required={name === "departmentId" || name === "roleId"}
    >
      <Controller
        control={form.control}
        name={name}
        render={({ field }) =>
          name === "departmentId" || name === "roleId" ? (
            <CatalogPicker
              id={name}
              kind={name === "departmentId" ? "department" : "role"}
              items={
                name === "departmentId"
                  ? departments
                  : roles.filter((role) => role.departmentId === values.departmentId)
              }
              departmentId={values.departmentId}
              value={field.value || ""}
              onChange={(value) => {
                form.setValue(name, value, { shouldValidate: true, shouldDirty: true });
                if (
                  name === "departmentId" &&
                  form.getValues("roleId") &&
                  !roles.some((role) => role.id === form.getValues("roleId") && role.departmentId === value)
                ) {
                  form.setValue("roleId", "", { shouldValidate: true, shouldDirty: true });
                }
              }}
              invalid={Boolean(errors[name])}
            />
          ) : (
            <Select
              id={name}
              value={field.value || (name === "reportsTo" ? "none" : "")}
              onChange={(value) => field.onChange(value === "none" ? "" : value)}
              options={options}
              invalid={Boolean(errors[name])}
            />
          )
        }
      />
    </Field>
  );

  return (
    <>
      <PageHeader
        breadcrumb={t(employee ? "employeeForm.editBreadcrumb" : "employeeForm.newBreadcrumb")}
        title={t(employee ? "employeeForm.edit" : "employeeForm.create")}
        subtitle={t("employeeForm.intro")}
      />
      <div className="grid items-start gap-6 xl:grid-cols-[1.8fr_1fr]">
        <form
          className="flex min-w-0 flex-col gap-6"
          noValidate
          onSubmit={(event) => {
            const another = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("name") === "another";
            void form.handleSubmit((input) => submit(input, another))(event);
          }}
        >
          <GlassCard>
            <CardHeader
              title={
                <span className="flex items-center gap-2">
                  <UserRound className="size-5 text-sky" />
                  {t("employeeForm.account")}
                </span>
              }
              subtitle={t("employeeForm.identity")}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                htmlFor="id"
                label={t("employeeForm.employeeId")}
                required
                hint={!employee ? t("employeeForm.autoId") : undefined}
                error={errors.id?.message}
              >
                <Input {...fieldProps("id")} {...form.register("id")} readOnly={Boolean(employee)} />
              </Field>
              <Field
                htmlFor="fullName"
                label={t("employeeForm.fullName")}
                required
                error={errors.fullName?.message}
              >
                <Input
                  {...fieldProps("fullName")}
                  {...form.register("fullName", {
                    onBlur: (event) => {
                      if (!employee && !form.getValues("username")) {
                        form.setValue("username", generateUsername(event.target.value, employees), {
                          shouldValidate: true,
                        });
                      }
                    },
                  })}
                  autoComplete="name"
                />
              </Field>
              <Field
                htmlFor="username"
                label={t("employeeForm.username")}
                required
                error={errors.username?.message}
                hint={
                  <span className={available.data ? "text-success-text" : "text-muted"}>{usernameHint}</span>
                }
              >
                <Input
                  {...fieldProps("username")}
                  {...form.register("username")}
                  icon={<span>@</span>}
                  autoComplete="off"
                />
              </Field>
              {!employee ? (
                <Field
                  htmlFor="tempPassword"
                  label={t("employeeForm.password")}
                  required
                  hint={t("employeeForm.passwordHint")}
                  error={errors.tempPassword?.message}
                >
                  <Input
                    {...fieldProps("tempPassword")}
                    {...form.register("tempPassword")}
                    autoComplete="off"
                    trailing={
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 px-0 text-xs"
                        onClick={() =>
                          form.setValue("tempPassword", generateTempPassword(), {
                            shouldValidate: true,
                          })
                        }
                      >
                        <RefreshCw className="size-3" />
                        {t("employeeForm.generate")}
                      </Button>
                    }
                  />
                </Field>
              ) : (
                selectField("status", t("common.status"), [
                  { value: "active", label: t("people.active") },
                  { value: "on_leave", label: t("people.on_leave") },
                ])
              )}
            </div>
          </GlassCard>
          <GlassCard>
            <CardHeader
              title={
                <span className="flex items-center gap-2">
                  <BriefcaseBusiness className="size-5 text-sky" />
                  {t("employeeForm.job")}
                </span>
              }
              subtitle={t("employeeForm.jobHint")}
            />
            <div className="grid gap-4 sm:grid-cols-3">
              {selectField("departmentId", t("people.department"))}
              {selectField("roleId", t("people.role"))}
              <Field
                htmlFor="joiningDate"
                label={t("employeeForm.joiningDate")}
                error={errors.joiningDate?.message}
              >
                <Controller
                  control={form.control}
                  name="joiningDate"
                  render={({ field }) => (
                    <DatePicker
                      id="joiningDate"
                      value={field.value}
                      onChange={field.onChange}
                      invalid={Boolean(errors.joiningDate)}
                    />
                  )}
                />
              </Field>
              <Field htmlFor="baseSalary" label={t("employeeForm.salary")} error={errors.baseSalary?.message}>
                <Input
                  {...fieldProps("baseSalary")}
                  type="number"
                  min={0}
                  {...form.register("baseSalary", { valueAsNumber: true })}
                />
              </Field>
              <Field
                htmlFor="fingerprintId"
                label={t("employeeForm.fingerprint")}
                hint={t("employeeForm.fingerprintHint")}
                error={errors.fingerprintId?.message}
              >
                <Input {...fieldProps("fingerprintId")} {...form.register("fingerprintId")} />
              </Field>
              {selectField("reportsTo", t("employeeForm.reportsTo"), [
                { value: "none", label: t("employeeForm.none") },
                ...employees
                  .filter((e) => e.id !== values.id)
                  .map((e) => ({ value: e.id, label: e.fullName })),
              ])}
            </div>
          </GlassCard>
          <GlassCard>
            <CardHeader
              title={
                <span className="flex items-center gap-2">
                  <Clock3 className="size-5 text-sky" />
                  {t("employeeForm.schedule")}
                </span>
              }
              subtitle={t("employeeForm.scheduleHint")}
            />
            <div className="grid gap-4 sm:grid-cols-3">
              <Field
                htmlFor="workingHours"
                label={t("employeeForm.workingHours")}
                error={errors.workingHours?.message}
              >
                <Input
                  {...fieldProps("workingHours")}
                  type="number"
                  step="0.5"
                  {...form.register("workingHours", { valueAsNumber: true })}
                  trailing={<span className="type-label text-xs">{t("employeeForm.hoursUnit")}</span>}
                />
              </Field>
              {(["officeStart", "officeEnd"] as const).map((name) => (
                <Field
                  key={name}
                  htmlFor={name}
                  label={t(name === "officeStart" ? "employeeForm.officeStart" : "employeeForm.officeEnd")}
                  error={errors[name]?.message}
                >
                  <Controller
                    control={form.control}
                    name={name}
                    render={({ field }) => (
                      <TimePicker
                        id={name}
                        value={field.value}
                        onChange={field.onChange}
                        invalid={Boolean(errors[name])}
                      />
                    )}
                  />
                </Field>
              ))}
              <Field
                htmlFor="graceMinutes"
                label={t("employeeForm.grace")}
                error={errors.graceMinutes?.message}
              >
                <Input
                  {...fieldProps("graceMinutes")}
                  type="number"
                  {...form.register("graceMinutes", { valueAsNumber: true })}
                  trailing={<span className="type-label text-xs">{t("employeeForm.minutes")}</span>}
                />
              </Field>
              <fieldset className="sm:col-span-2">
                <legend className="mb-2 text-[13px] font-medium text-white">
                  {t("employeeForm.weeklyOff")}
                </legend>
                <Controller
                  control={form.control}
                  name="weeklyOff"
                  render={({ field }) => (
                    <div className="flex flex-wrap gap-2">
                      {(["sat", "sun", "mon", "tue", "wed", "thu", "fri"] as Weekday[]).map((day) => (
                        <Button
                          key={day}
                          size="sm"
                          variant={field.value.includes(day) ? "primary" : "secondary"}
                          aria-pressed={field.value.includes(day)}
                          onClick={() =>
                            field.onChange(
                              field.value.includes(day)
                                ? field.value.filter((d) => d !== day)
                                : [...field.value, day],
                            )
                          }
                        >
                          {t(`employeeForm.${day}`).slice(0, 3)}
                        </Button>
                      ))}
                    </div>
                  )}
                />
                {errors.weeklyOff && (
                  <p role="alert" className="mt-2 text-xs text-danger-text">
                    {errors.weeklyOff.message}
                  </p>
                )}
              </fieldset>
            </div>
          </GlassCard>
          {saveError && (
            <p role="alert" className="text-danger-text">
              {saveError}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-end gap-3">
            <Button asChild variant="ghost" className="mr-auto">
              <Link href="/admin/employees/">{t("common.cancel")}</Link>
            </Button>
            {!employee && (
              <Button variant="secondary" type="submit" name="another" disabled={save.isPending}>
                {t("employeeForm.saveAnother")}
              </Button>
            )}
            <Button type="submit" disabled={save.isPending}>
              <Check />
              {t(employee ? "people.save" : "employeeForm.create")}
            </Button>
          </div>
        </form>
        <aside className="flex min-w-0 flex-col gap-6">
          <GlassCard surface="tint">
            <p className="type-eyebrow">{t("employeeForm.preview")}</p>
            <div className="mt-6 flex flex-col items-center text-center">
              <Avatar
                name={values.fullName || t("employeeForm.previewName")}
                size="xl"
                tone={employee?.avatarTone ?? "pink"}
              />
              <p className="type-card mt-4 break-words">{values.fullName || t("employeeForm.previewName")}</p>
              <p className="type-label mt-1">
                {roles.find((r) => r.id === values.roleId)?.name ?? t("people.role")} ·{" "}
                {departments.find((d) => d.id === values.departmentId)?.name ?? t("people.department")}
              </p>
              <div className="mt-3 flex flex-wrap justify-center gap-2">
                <Badge dot={false}>{values.id}</Badge>
                <Badge dot={false}>@{values.username || "—"}</Badge>
                <Badge dot={false}>
                  {formatTime(values.officeStart)} – {formatTime(values.officeEnd)}
                </Badge>
              </div>
            </div>
            <dl className="mt-6 grid grid-cols-[auto_1fr] gap-x-5 gap-y-3 text-xs">
              <dt className="text-muted">{t("employeeForm.baseSalary")}</dt>
              <dd className="font-semibold text-white">
                {formatBdt(Number.isFinite(values.baseSalary) ? values.baseSalary : 0)}
              </dd>
              <dt className="text-muted">{t("employeeForm.weeklyOff")}</dt>
              <dd>{values.weeklyOff.map((day) => t(`employeeForm.${day}`)).join(", ") || "—"}</dd>
              <dt className="text-muted">{t("employeeForm.fingerprintShort")}</dt>
              <dd className="break-all">{values.fingerprintId || "—"}</dd>
              {twoFactorOn && (
                <>
                  <dt className="text-muted">{t("people.twoFactor")}</dt>
                  <dd className={cn(employee?.twoFactor === "on" && "text-success-text")}>
                    {employee
                      ? t(employee.twoFactor === "on" ? "people.on" : "people.notSet")
                      : t("employeeForm.firstLogin")}
                  </dd>
                </>
              )}
            </dl>
          </GlassCard>
          {employee ? (
            <ResetPasswordCard employee={employee} />
          ) : (
            <LoginSlip username={values.username} password={values.tempPassword} />
          )}
        </aside>
      </div>
    </>
  );
}
