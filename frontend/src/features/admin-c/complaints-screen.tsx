"use client";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { MessageSquare, Search, Send } from "lucide-react";
import { PageHeader } from "@/components/shell/app-shell";
import { Avatar } from "@/components/surface/avatar";
import { Badge, StatusBadge } from "@/components/surface/badge";
import { GlassCard } from "@/components/surface/glass-card";
import { EmptyState } from "@/components/surface/empty-state";
import { Select } from "@/components/surface/select";
import { SegmentedControl } from "@/components/surface/segmented-control";
import { Field } from "@/components/surface/field";
import { useToast } from "@/components/surface/toast";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { CheckField } from "@/components/surface/check-field";
import { formatTime } from "@/lib/format";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { Complaint } from "@/lib/api/admin-c-types";
import type { ComplaintResolution, ComplaintValidity } from "@/types";
import { complaintCounts, resolutions, validities } from "@/lib/logic/complaints";
import { ValidityBadge } from "@/components/surface/complaint-badges";
import { useComplaintStatus } from "@/lib/hooks/use-complaints";
import { AdminBoundary } from "./boundary";
import { useAdminCommand } from "./hooks";
import { visibleMessages } from "./logic";
import { replySchema } from "./schemas";
import { useSession } from "@/lib/auth/session";

export function ComplaintsScreen() {
  const session = useSession();
  const [tab, setTab] = useState<ComplaintResolution>("review");
  const [validity, setValidity] = useState<ComplaintValidity | "all">("all");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState("C-0142");
  const save = useAdminCommand();
  return (
    <AdminBoundary>
      {({ admin, employees }) => {
        const counts = complaintCounts(admin.complaints);
        const filtered = admin.complaints.filter(
          (complaint) =>
            complaint.resolution === tab &&
            (validity === "all" || complaint.validity === validity) &&
            (
              complaint.title +
              " " +
              complaint.category +
              " " +
              (employees.find((employee) => employee.id === complaint.employeeId)?.fullName ??
                t("dashboard.anonymous"))
            )
              .toLowerCase()
              .includes(search.trim().toLowerCase()),
        );
        const selected = admin.complaints.find((item) => item.id === selectedId) ?? filtered[0];
        const author = selected?.employeeId
          ? employees.find((employee) => employee.id === selected.employeeId)?.fullName
          : t("dashboard.anonymous");
        return (
          <>
            <PageHeader
              breadcrumb={t("adminC.supportBreadcrumb")}
              title={t("adminC.complaintInbox")}
              subtitle={t("adminC.complaintsIntro", {
                count: counts.resolved,
              })}
            />
            <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,0.85fr)_minmax(0,1.3fr)]">
              <GlassCard padding="none" className="min-w-0 overflow-hidden">
                <div className="flex flex-col gap-4 p-4">
                  <SegmentedControl
                    className="max-w-full flex-wrap"
                    size="sm"
                    aria-label={t("adminC.status")}
                    value={tab}
                    onChange={(value) => {
                      setTab(value);
                      setSelectedId("");
                    }}
                    options={resolutions.map((status) => ({
                      value: status,
                      label: t(`status.complaint.${status}`) + " · " + counts[status],
                    }))}
                  />
                  <Select
                    aria-label={t("phase8.complaints.validityLabel")}
                    value={validity}
                    onChange={(value) => {
                      setValidity(value as ComplaintValidity | "all");
                      setSelectedId("");
                    }}
                    options={[
                      { value: "all", label: t("phase8.complaints.allValidity") },
                      ...validities.map((item) => ({
                        value: item,
                        label: t(`phase8.complaints.validity.${item}`),
                      })),
                    ]}
                  />
                  <Input
                    icon={<Search />}
                    aria-label={t("adminC.searchComplaints")}
                    placeholder={t("adminC.searchComplaints")}
                    value={search}
                    onChange={(event) => {
                      setSearch(event.target.value);
                      setSelectedId("");
                    }}
                  />
                </div>
                <div className="max-h-[680px] overflow-y-auto">
                  {filtered.map((complaint) => (
                    <button
                      key={complaint.id}
                      className={cn(
                        "block w-full border-t border-line-soft p-4 text-left hover:bg-white/5",
                        complaint.id === selected?.id && "bg-sky-soft",
                      )}
                      aria-pressed={complaint.id === selected?.id}
                      onClick={() => setSelectedId(complaint.id)}
                    >
                      <p className="text-sm font-semibold text-white">{complaint.title}</p>
                      <p className="type-label mt-2 truncate text-xs">
                        {complaint.messages.find((message) => !message.internal)?.body}
                      </p>
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <Badge dot={false} tone="info">
                          {complaint.category}
                        </Badge>
                        <ValidityBadge validity={complaint.validity} />
                        <span className="type-label text-xs">
                          {complaint.employeeId
                            ? employees.find((employee) => employee.id === complaint.employeeId)?.fullName
                            : t("dashboard.anonymous")}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
                {!filtered.length && <EmptyState icon={<MessageSquare />} title={t("table.empty")} />}
              </GlassCard>
              <GlassCard surface="tint" className="min-w-0">
                {selected ? (
                  <>
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge kind="complaint" status={selected.resolution} />
                        <ValidityBadge validity={selected.validity} />
                        <Badge dot={false}>{selected.category}</Badge>
                        {selected.hideName && (
                          <Badge dot={false} tone="violet">
                            {t("phase8.complaints.hidden")}
                          </Badge>
                        )}
                        <span className="type-label">#{selected.id}</span>
                      </div>
                    </div>
                    <StatusForm
                      key={selected.id + selected.resolution + selected.validity}
                      complaint={selected}
                    />
                    <h2 className="type-section mt-4">{selected.title}</h2>
                    <p className="type-label mt-2">
                      {t("adminC.raisedBy", {
                        name: author ?? t("dashboard.anonymous"),
                        date: selected.raisedAt.replace("T", " · "),
                      })}
                    </p>
                    <div className="mt-5 flex flex-wrap items-center gap-2 border-b border-line-soft pb-5">
                      <span className="type-label">{t("adminC.tagged")}:</span>
                      {selected.taggedIds.map((id) => (
                        <Badge key={id} tone="info" dot={false}>
                          {employees.find((employee) => employee.id === id)?.fullName ??
                            session.data?.fullName}
                        </Badge>
                      ))}
                      {!selected.taggedIds.includes(session.data?.username ?? "") && (
                        <Badge tone="info" dot={false}>
                          {session.data?.fullName}
                        </Badge>
                      )}
                    </div>
                    <div className="my-6 space-y-5">
                      {visibleMessages(selected.messages, "admin").map((message) => (
                        <div
                          key={message.id}
                          className={cn("flex items-start gap-3", message.internal && "pl-6")}
                        >
                          <Avatar name={message.author} size="sm" />
                          <div
                            className={cn(
                              "min-w-0 flex-1 rounded-button border border-line bg-white/10 p-4",
                              message.internal && "border-warning/40 bg-warning/10",
                            )}
                          >
                            {message.internal && (
                              <p className="mb-2 text-xs font-semibold text-warning-text">
                                {t("adminC.internalOnly")}
                              </p>
                            )}
                            <p className="type-label text-xs">
                              <strong className="text-white">{message.author}</strong> ·{" "}
                              {formatTime(message.time)}
                            </p>
                            <p className="type-body mt-2 whitespace-pre-wrap break-words">{message.body}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                    {save.error && (
                      <p role="alert" className="mb-3 text-danger-text">
                        {save.error.message}
                      </p>
                    )}
                    <ReplyForm key={selected.id} complaint={selected} />
                  </>
                ) : (
                  <EmptyState icon={<MessageSquare />} title={t("adminC.selectComplaint")} />
                )}
              </GlassCard>
            </div>
          </>
        );
      }}
    </AdminBoundary>
  );
}

/** Progress and validity are set together; only the admin can change them. */
function StatusForm({ complaint }: { complaint: Complaint }) {
  const save = useComplaintStatus();
  const toast = useToast();
  const [resolution, setResolution] = useState(complaint.resolution);
  const [validity, setValidity] = useState(complaint.validity);
  const unchanged = resolution === complaint.resolution && validity === complaint.validity;
  return (
    <div className="mt-4 flex flex-wrap items-end gap-3 rounded-button border border-line-soft p-3">
      <Field
        htmlFor="complaint-resolution"
        label={t("phase8.complaints.resolution")}
        className="min-w-40 flex-1"
      >
        <Select
          id="complaint-resolution"
          value={resolution}
          onChange={(value) => setResolution(value as ComplaintResolution)}
          options={resolutions.map((item) => ({ value: item, label: t(`status.complaint.${item}`) }))}
        />
      </Field>
      <Field
        htmlFor="complaint-validity"
        label={t("phase8.complaints.validityLabel")}
        className="min-w-40 flex-1"
      >
        <Select
          id="complaint-validity"
          value={validity}
          onChange={(value) => setValidity(value as ComplaintValidity)}
          options={validities.map((item) => ({
            value: item,
            label: t(`phase8.complaints.validity.${item}`),
          }))}
        />
      </Field>
      <Button
        disabled={save.isPending || unchanged}
        onClick={() =>
          save.mutate(
            { id: complaint.id, resolution, validity },
            {
              onSuccess: () => toast({ title: t("phase8.complaints.statusSaved"), tone: "success" }),
            },
          )
        }
      >
        {t("phase8.complaints.saveStatus")}
      </Button>
      {save.error && (
        <p role="alert" className="w-full text-sm text-danger-text">
          {save.error.message}
        </p>
      )}
    </div>
  );
}

function ReplyForm({ complaint }: { complaint: Complaint }) {
  const save = useAdminCommand();
  const toast = useToast();
  const form = useForm<z.infer<typeof replySchema>>({
    resolver: zodResolver(replySchema),
    defaultValues: {
      id: complaint.id,
      body: "",
      internal: false,
    },
  });
  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={form.handleSubmit((value) =>
        save.mutate(
          {
            kind: "reply",
            ...value,
          },
          {
            onSuccess: () => {
              form.reset({
                id: complaint.id,
                body: "",
                internal: false,
              });
              toast({
                title: t("adminC.replySent"),
                tone: "success",
              });
            },
          },
        ),
      )}
    >
      <Field htmlFor="complaint-reply" label={t("adminC.reply")} error={form.formState.errors.body?.message}>
        <Textarea
          id="complaint-reply"
          maxLength={2000}
          {...form.register("body")}
          aria-invalid={Boolean(form.formState.errors.body)}
          aria-describedby="complaint-reply-note"
        />
      </Field>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Controller
          control={form.control}
          name="internal"
          render={({ field }) => (
            <CheckField
              id="internal-note"
              label={t("adminC.internalNote")}
              checked={field.value}
              onChange={field.onChange}
            />
          )}
        />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={save.isPending}>
            <Send />
            {t("adminC.sendReply")}
          </Button>
        </div>
      </div>
      {save.error && (
        <p role="alert" className="text-danger-text">
          {save.error.message}
        </p>
      )}
    </form>
  );
}
