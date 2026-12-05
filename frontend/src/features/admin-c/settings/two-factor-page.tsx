"use client";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { Search } from "lucide-react";
import { Badge } from "@/components/surface/badge";
import { CardHeader, GlassCard } from "@/components/surface/glass-card";
import { DataTable } from "@/components/surface/data-table";
import { Field } from "@/components/surface/field";
import { Person } from "@/components/surface/person";
import { useToast } from "@/components/surface/toast";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { ChangeAuthenticatorButton } from "@/features/auth/change-authenticator";
import { ReauthDialog } from "@/features/auth/reauth-dialog";
import { ResetPasswordButton } from "@/features/employees/reset-password";
import type { AdminData } from "@/lib/api/admin-c-types";
import { backupCodeExpiryText } from "@/lib/auth/backup-code-expiry";
import { useSession, useTwoFactorEnabled } from "@/lib/auth/session";
import { t } from "@/lib/i18n";
import type { Employee } from "@/types";
import { useAdminCommand } from "../hooks";
import { resetSchema } from "../schemas";
import { PeopleSettingsData } from "./skeleton";

export function TwoFactorSettingsPage() {
  const twoFactorOn = useTwoFactorEnabled();
  if (!twoFactorOn) {
    return (
      <GlassCard className="min-w-0">
        <CardHeader title={t("adminC.twoFactor")} subtitle={t("adminC.twoFactorOff")} />
      </GlassCard>
    );
  }
  return (
    <PeopleSettingsData page="two-factor">
      {(admin, employees) => <TwoFactorSettings view={{ admin, employees }} />}
    </PeopleSettingsData>
  );
}

function TwoFactorSettings({ view }: { view: { admin: AdminData; employees: Employee[] } }) {
  const [search, setSearch] = useState("");
  const [employee, setEmployee] = useState<Employee | null>(null);
  // Reason entered; the reset itself waits for the "credential_admin" re-check.
  const [pending, setPending] = useState<{ employee: Employee; reason: string } | null>(null);
  const save = useAdminCommand();
  const toast = useToast();
  const own = useSession().data;
  const ownExpiry = own ? backupCodeExpiryText(own) : null;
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
          {ownExpiry && (
            <p className={own?.backupCodesExpired ? "text-xs text-warning-text" : "text-xs text-body"}>
              {ownExpiry}
            </p>
          )}
          <p className="type-label text-xs">{t("adminC.backupCodesRule")}</p>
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
