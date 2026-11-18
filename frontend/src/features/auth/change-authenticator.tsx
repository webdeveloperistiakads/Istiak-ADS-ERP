"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Info, KeyRound, Smartphone } from "lucide-react";
import * as React from "react";
import { Field } from "@/components/surface/field";
import { useToast } from "@/components/surface/toast";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api/client";
import { sessionKey } from "@/lib/auth/session";
import { t } from "@/lib/i18n";
import { BackupCodesPanel } from "./backup-codes";
import {
  backupCodeErrorMessage,
  confirmNewAuthenticator,
  finishChange,
  startChange,
  type ChangeStep,
} from "./change-authenticator-flow";
import { authErrorMessage } from "./hooks";
import { TwoFactorSetupPanel } from "./two-factor-setup";

/** "Change authenticator" button + modal, for the employee profile and the admin settings. */
export function ChangeAuthenticatorButton({ disabled }: { disabled?: boolean }) {
  const [open, setOpen] = React.useState(false);
  const [step, setStep] = React.useState<ChangeStep>("code");
  const queryClient = useQueryClient();

  function close() {
    setOpen(false);
    // Left mid-way: the session is still in the setup step, so let the guard route it there.
    if (step !== "code") void queryClient.invalidateQueries({ queryKey: sessionKey });
    setStep("code");
  }

  return (
    <>
      <Button variant="secondary" size="sm" disabled={disabled} onClick={() => setOpen(true)}>
        <Smartphone />
        {t("auth.change.button")}
      </Button>
      <Dialog open={open} onOpenChange={(next) => !next && close()}>
        {open && (
          <DialogContent
            eyebrow={t("me.profile.twoStep")}
            title={t("auth.change.title")}
            description={
              step === "code"
                ? t("auth.change.codeBody")
                : step === "setup"
                  ? t("auth.change.setupBody")
                  : t("auth.change.codesBody")
            }
            className="max-w-lg"
          >
            {step === "code" && <CodeStep onStarted={() => setStep("setup")} onCancel={close} />}
            {step === "setup" && <SetupStep onConfirmed={() => setStep("codes")} />}
            {step === "codes" && (
              <CodesStep
                onDone={() => {
                  setStep("code");
                  setOpen(false);
                }}
              />
            )}
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}

function OldStillWorks() {
  return (
    <p className="glass-tint flex gap-2.5 px-4 py-3 text-[13px] leading-5 text-body">
      <Info className="mt-0.5 size-4 shrink-0 text-sky-text" />
      {t("auth.change.oldKeepsWorking")}
    </p>
  );
}

function CodeStep({ onStarted, onCancel }: { onStarted: () => void; onCancel: () => void }) {
  const [code, setCode] = React.useState("");
  const start = useMutation({ mutationFn: (raw: string) => startChange(api.auth, raw), onSuccess: onStarted });
  const error = backupCodeErrorMessage(start.error);
  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        start.mutate(code);
      }}
    >
      <Field htmlFor="change-authenticator-code" label={t("auth.change.codeLabel")} error={error ?? undefined}>
        <Input
          id="change-authenticator-code"
          icon={<KeyRound />}
          autoComplete="one-time-code"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder={t("auth.change.codePlaceholder")}
          className="font-mono tracking-wider"
          value={code}
          aria-invalid={error ? true : undefined}
          onChange={(event) => setCode(event.target.value)}
        />
      </Field>
      <OldStillWorks />
      <DialogFooter>
        <Button variant="secondary" onClick={onCancel}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" disabled={!code.trim() || start.isPending}>
          {t("auth.change.start")}
        </Button>
      </DialogFooter>
    </form>
  );
}

function SetupStep({ onConfirmed }: { onConfirmed: () => void }) {
  // Never cached: each change gets its own setup secret.
  const { data: setup } = useQuery({
    queryKey: ["auth", "change-authenticator", "setup"],
    queryFn: api.auth.twoFactorSetup,
    gcTime: 0,
    staleTime: Infinity,
  });
  const confirm = useMutation({
    mutationFn: (otp: string) => confirmNewAuthenticator(api.auth, otp),
    onSuccess: onConfirmed,
  });
  return (
    <div className="flex flex-col gap-4">
      <OldStillWorks />
      <TwoFactorSetupPanel
        setup={setup}
        pending={confirm.isPending}
        error={authErrorMessage(confirm.error, "setup")}
        submitLabel={t("auth.change.confirm")}
        onSubmit={(otp) => confirm.mutate(otp)}
      />
    </div>
  );
}

function CodesStep({ onDone }: { onDone: () => void }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  // Shown once: the server answers a second read with 409.
  const { data: codes = [] } = useQuery({
    queryKey: ["auth", "change-authenticator", "codes"],
    queryFn: api.auth.backupCodes,
    gcTime: 0,
    staleTime: Infinity,
  });
  const finish = useMutation({
    mutationFn: () => finishChange(api.auth),
    onSuccess: (user) => {
      queryClient.setQueryData(sessionKey, user);
      void queryClient.invalidateQueries({ predicate: (query) => query.queryKey[0] !== sessionKey[0] });
      toast({ title: t("auth.change.doneTitle"), description: t("auth.change.doneBody"), tone: "success" });
      onDone();
    },
  });
  return (
    <BackupCodesPanel
      codes={codes}
      pending={finish.isPending}
      error={authErrorMessage(finish.error, "setup")}
      submitLabel={t("auth.change.finish")}
      onSubmit={() => finish.mutate()}
    />
  );
}
