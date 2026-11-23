"use client";

import { KeyRound, ShieldCheck } from "lucide-react";
import * as React from "react";
import { Field, PasswordInput } from "@/components/surface/field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api/client";
import type { ReauthPurpose } from "@/lib/api/types";
import { t } from "@/lib/i18n";
import { useTwoFactorEnabled } from "@/lib/auth/session";
import { confirmThenRun, reauthErrorMessage } from "./reauth-flow";

interface ReauthDialogProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  /** Which protected action the server should unlock. */
  purpose: ReauthPurpose;
  /** One line naming the action being confirmed. */
  description: string;
  confirmLabel?: string;
  /** Runs once the re-check passes. Errors stay in the dialog; success closes it. */
  onConfirmed(): Promise<unknown>;
}

/**
 * The one "Confirm it's you" dialog: password + authenticator code → /auth/reauthenticate →
 * the protected action. With 2-step verification turned off it asks for the password only. Nothing typed here is kept after the dialog closes.
 */
export function ReauthDialog({ open, onOpenChange, ...props }: ReauthDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && <ReauthContent {...props} close={() => onOpenChange(false)} />}
    </Dialog>
  );
}

function ReauthContent({
  purpose,
  description,
  confirmLabel,
  onConfirmed,
  close,
}: Omit<ReauthDialogProps, "open" | "onOpenChange"> & { close(): void }) {
  const [password, setPassword] = React.useState("");
  const [code, setCode] = React.useState("");
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<unknown>(null);
  const withCode = useTwoFactorEnabled();
  const message = reauthErrorMessage(error);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      await confirmThenRun(api.auth, { password, code, purpose, withCode }, onConfirmed);
      close();
    } catch (failure) {
      setError(failure);
      setCode(""); // a TOTP code works once; the next try needs a fresh one
    } finally {
      setPending(false);
    }
  }

  return (
    <DialogContent
      eyebrow={t("auth.reauth.eyebrow")}
      title={t("auth.reauth.title")}
      description={description}
    >
      <form noValidate className="flex flex-col gap-4" onSubmit={submit}>
        <Field htmlFor="reauth-password" label={t("auth.reauth.password")} required>
          <PasswordInput
            id="reauth-password"
            autoComplete="current-password"
            autoFocus
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </Field>
        {withCode && (
          <Field
            htmlFor="reauth-code"
            label={t("auth.reauth.code")}
            hint={t("auth.reauth.codeHint")}
            required
          >
            <Input
              id="reauth-code"
              icon={<KeyRound />}
              autoComplete="one-time-code"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={12}
              aria-describedby="reauth-code-note"
              value={code}
              onChange={(event) => setCode(event.target.value)}
            />
          </Field>
        )}
        <p className="type-label flex items-center gap-2 text-xs">
          <ShieldCheck className="size-4 shrink-0" />
          {t("auth.reauth.note")}
        </p>
        {message && (
          <p role="alert" className="text-sm text-danger-text">
            {message}
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={close}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" disabled={pending}>
            {confirmLabel ?? t("auth.reauth.confirm")}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
