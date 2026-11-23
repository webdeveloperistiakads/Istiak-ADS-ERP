"use client";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Badge, type BadgeTone } from "@/components/surface/badge";
import { CardHeader, GlassCard } from "@/components/surface/glass-card";
import { DataTable } from "@/components/surface/data-table";
import { Field, PasswordInput } from "@/components/surface/field";
import { useToast } from "@/components/surface/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ReauthDialog } from "@/features/auth/reauth-dialog";
import type { AdminData, StellarProvider } from "@/lib/api/admin-c-types";
import { api } from "@/lib/api/client";
import { t } from "@/lib/i18n";
import { formatInstant } from "@/lib/reports/pdf-content";
import { useSettingsDirty } from "./leave-guard";
import { AdminSettingsData } from "./skeleton";

export function StellarSettingsPage() {
  return <AdminSettingsData page="stellar">{(admin) => <StellarSettings admin={admin} />}</AdminSettingsData>;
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
function StellarSettings({ admin }: { admin: AdminData }) {
  const { stellar, devices } = admin;
  const client = useQueryClient();
  const toast = useToast();
  const [account, setAccount] = useState(stellar.account);
  const [credential, setCredential] = useState("");
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState(false);
  const dirty = credential !== "" || account.trim() !== stellar.account;
  const badge = providerBadge[stellar.provider];

  // Saved only through "Confirm it's you", so the leave dialog offers Keep editing / Discard.
  useSettingsDirty("stellar", dirty);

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
