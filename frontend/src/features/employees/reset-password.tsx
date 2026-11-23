"use client";

import { KeyRound } from "lucide-react";
import { useRef, useState } from "react";
import { Field } from "@/components/surface/field";
import { CardHeader, GlassCard } from "@/components/surface/glass-card";
import { useToast } from "@/components/surface/toast";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/input";
import { ReauthDialog } from "@/features/auth/reauth-dialog";
import { api } from "@/lib/api/client";
import { generateTempPassword } from "@/lib/employees";
import { t } from "@/lib/i18n";
import type { Employee } from "@/types";
import { LoginSlip } from "./login-slip";

type Step = "reason" | "confirm" | "slip" | null;

/**
 * Admin "Reset password": reason → "Confirm it's you" (credential_admin) → a fresh temporary
 * password is set on the server and shown ONCE on a login slip. The password lives only in this
 * component's state and is dropped when the slip closes.
 */
export function ResetPasswordCard({ employee }: { employee: Employee }) {
  return (
    <GlassCard>
      <CardHeader title={t("employeeForm.loginSlip")} />
      <p className="type-label text-xs">{t("employeeForm.existingSlip")}</p>
      <p className="type-label mt-3 text-xs">{t("employeeForm.resetPasswordHint")}</p>
      <ResetPasswordButton employee={employee} className="mt-4 w-full" />
    </GlassCard>
  );
}

/** The same flow from any screen (employee edit, Settings → Employee 2FA). */
export function ResetPasswordButton({
  employee,
  className,
  variant = "secondary",
}: {
  employee: Employee;
  className?: string;
  variant?: "secondary" | "ghost";
}) {
  const toast = useToast();
  const [step, setStep] = useState<Step>(null);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState("");
  const [password, setPassword] = useState("");
  // Set once the server accepted the new password, so the re-check dialog closing moves on.
  const issued = useRef(false);

  function close() {
    issued.current = false;
    setStep(null);
    setReason("");
    setReasonError("");
    setPassword("");
  }

  async function issue() {
    const temporaryPassword = generateTempPassword();
    await api.employees.setTemporaryPassword(employee.id, { temporaryPassword, reason: reason.trim() });
    issued.current = true;
    setPassword(temporaryPassword);
    setStep("slip");
    toast({ title: t("employeeForm.resetPasswordDone"), tone: "success" });
  }

  return (
    <>
      <Button className={className} variant={variant} size="sm" onClick={() => setStep("reason")}>
        <KeyRound />
        {t("employeeForm.resetPassword")}
      </Button>

      <Dialog open={step === "reason"} onOpenChange={(open) => !open && close()}>
        {step === "reason" && (
          <DialogContent
            title={t("employeeForm.resetPasswordTitle", { name: employee.fullName })}
            description={t("employeeForm.resetPasswordHint")}
          >
            <form
              noValidate
              className="flex flex-col gap-4"
              onSubmit={(event) => {
                event.preventDefault();
                if (!reason.trim()) {
                  setReasonError(t("employeeForm.required"));
                  return;
                }
                setStep("confirm");
              }}
            >
              <Field
                htmlFor="reset-password-reason"
                label={t("employeeForm.resetPasswordReason")}
                hint={t("employeeForm.resetPasswordReasonHint")}
                error={reasonError}
                required
              >
                <Textarea
                  id="reset-password-reason"
                  maxLength={200}
                  autoFocus
                  value={reason}
                  aria-invalid={Boolean(reasonError)}
                  aria-describedby="reset-password-reason-note"
                  onChange={(event) => {
                    setReason(event.target.value);
                    setReasonError("");
                  }}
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
        )}
      </Dialog>

      <ReauthDialog
        open={step === "confirm"}
        onOpenChange={(open) => {
          // Success moves on to the slip; only a cancel closes the whole flow.
          if (!open && !issued.current) close();
        }}
        purpose="credential_admin"
        description={t("employeeForm.resetPasswordConfirm", { name: employee.fullName })}
        confirmLabel={t("employeeForm.resetPassword")}
        onConfirmed={issue}
      />

      <Dialog open={step === "slip"} onOpenChange={(open) => !open && close()}>
        {step === "slip" && (
          <DialogContent
            title={t("employeeForm.resetPasswordDone")}
            description={t("employeeForm.resetPasswordSlip")}
          >
            <LoginSlip username={employee.username} password={password} />
            <DialogFooter>
              <Button onClick={close}>{t("employeeForm.resetPasswordClose")}</Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}
