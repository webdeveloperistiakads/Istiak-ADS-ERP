"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { MessageSquarePlus, MessageSquareWarning, Search, Send, X } from "lucide-react";
import { useRef, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { PageHeader } from "@/components/shell/app-shell";
import { Avatar } from "@/components/surface/avatar";
import { Badge } from "@/components/surface/badge";
import { CheckField } from "@/components/surface/check-field";
import { ComplaintBadges } from "@/components/surface/complaint-badges";
import { EmptyState } from "@/components/surface/empty-state";
import { Field } from "@/components/surface/field";
import { CardHeader, GlassCard } from "@/components/surface/glass-card";
import { QueryState } from "@/components/surface/query-state";
import { SegmentedControl } from "@/components/surface/segmented-control";
import { Select } from "@/components/surface/select";
import { useToast } from "@/components/surface/toast";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/input";
import type { ComplaintInput, MyData } from "@/lib/api/me-types";
import type { MentionAccount, PublicComplaint } from "@/lib/api/phase8-types";
import { formatShortDate, formatTime } from "@/lib/format";
import { useComplaintCommand, useMentionAccounts, usePublicComplaints } from "@/lib/hooks/use-complaints";
import { t } from "@/lib/i18n";
import { type ComplaintFilter, insertMention, mentionQuery, searchAccounts } from "@/lib/logic/complaints";
import { complaintCategories, complaintSchema, type ComplaintValues } from "@/lib/schemas/me";
import { cn } from "@/lib/utils";
import { MyBoundary } from "./shared";

export function MyComplaintsScreen() {
  return <MyBoundary>{(data) => <Complaints data={data} />}</MyBoundary>;
}

function Complaints({ data }: { data: MyData }) {
  const [filter, setFilter] = useState<ComplaintFilter>("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [writing, setWriting] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const list = usePublicComplaints({ filter, search, page });
  const result = list.data;
  const opened = result?.items.find((item) => item.id === openId) ?? null;
  const lastPage = result ? Math.max(1, Math.ceil(result.total / result.pageSize)) : 1;

  return (
    <>
      <PageHeader
        breadcrumb={t("nav.daily")}
        title={t("me.complaints.title")}
        subtitle={t("phase8.complaints.intro")}
      />
      <div className="grid items-start gap-6 [&>*]:min-w-0 xl:grid-cols-[minmax(0,300px)_minmax(0,1fr)]">
        <GlassCard className="flex flex-col gap-4">
          <Button size="lg" onClick={() => setWriting(true)}>
            <MessageSquarePlus />
            {t("phase8.complaints.new")}
          </Button>
          <p className="type-label">{t("phase8.complaints.newHint")}</p>
          <SegmentedControl
            className="w-full [&>*]:flex-1"
            size="sm"
            aria-label={t("phase8.complaints.filter")}
            value={filter}
            onChange={(value) => {
              setFilter(value);
              setPage(1);
            }}
            options={[
              { value: "all", label: t("phase8.complaints.all") },
              { value: "mine", label: t("phase8.complaints.mine") },
              { value: "tagged", label: t("phase8.complaints.tagged") },
            ]}
          />
          <Input
            icon={<Search />}
            aria-label={t("phase8.complaints.search")}
            placeholder={t("phase8.complaints.search")}
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
          />
        </GlassCard>

        <GlassCard>
          <CardHeader
            title={t("phase8.complaints.everyone")}
            subtitle={result ? t("phase8.complaints.count", { count: result.total }) : undefined}
          />
          {list.error && <QueryState error={list.error} retry={() => void list.refetch()} />}
          {result && !result.items.length && (
            <EmptyState icon={<MessageSquareWarning />} title={t("me.complaints.empty")} />
          )}
          <ul className="flex flex-col gap-3">
            {result?.items.map((complaint) => (
              <li key={complaint.id}>
                <ComplaintRow
                  complaint={complaint}
                  viewerId={data.employee.id}
                  open={() => setOpenId(complaint.id)}
                />
              </li>
            ))}
          </ul>
          {result && lastPage > 1 && (
            <div className="mt-4 flex items-center justify-between gap-3">
              <p className="type-label">{t("table.page", { page: result.page })}</p>
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={result.page <= 1}
                  onClick={() => setPage(result.page - 1)}
                >
                  {t("table.previous")}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={result.page >= lastPage}
                  onClick={() => setPage(result.page + 1)}
                >
                  {t("table.next")}
                </Button>
              </div>
            </div>
          )}
        </GlassCard>
      </div>

      <Dialog open={writing} onOpenChange={setWriting}>
        <NewComplaintDialog
          draft={data.complaintDraft}
          authorId={data.employee.id}
          close={() => setWriting(false)}
        />
      </Dialog>
      <Dialog open={opened !== null} onOpenChange={(open) => !open && setOpenId(null)}>
        {opened && <ComplaintDetail complaint={opened} />}
      </Dialog>
    </>
  );
}

function ComplaintRow({
  complaint,
  viewerId,
  open,
}: {
  complaint: PublicComplaint;
  viewerId: string;
  open: () => void;
}) {
  const taggedMe = complaint.tagged.some((account) => account.id === viewerId);
  return (
    <button
      type="button"
      aria-label={t("phase8.complaints.open", { title: complaint.title })}
      onClick={open}
      className="block w-full rounded-card border border-line-soft p-4 text-left hover:border-sky/40 hover:bg-white/5"
    >
      <span className="flex flex-wrap items-start justify-between gap-2">
        <span className="font-semibold text-white">{complaint.title}</span>
        <ComplaintBadges resolution={complaint.resolution} validity={complaint.validity} />
      </span>
      <span className="type-label mt-1 block">
        {t("me.complaints.raisedBy", { name: complaint.authorLabel })} ·{" "}
        {t("me.complaints.raised", { date: formatShortDate(complaint.raisedAt.slice(0, 10)) })} ·{" "}
        {complaint.category}
      </span>
      <span className="type-body mt-2 line-clamp-2 block">{complaint.body}</span>
      <span className="mt-3 flex flex-wrap items-center gap-1.5">
        {taggedMe && (
          <Badge tone="info" dot={false}>
            {t("me.complaints.taggedYou")}
          </Badge>
        )}
        {complaint.tagged.map((account) => (
          <Badge key={account.id} dot={false}>
            @{account.username}
          </Badge>
        ))}
      </span>
    </button>
  );
}

function ComplaintDetail({ complaint }: { complaint: PublicComplaint }) {
  const replies = complaint.messages.filter((message) => !message.fromAuthor);
  return (
    <DialogContent
      className="max-w-[640px]"
      eyebrow={`#${complaint.id} · ${complaint.category}`}
      title={complaint.title}
      description={`${t("me.complaints.raisedBy", { name: complaint.authorLabel })} · ${t(
        "me.complaints.raised",
        {
          date: formatShortDate(complaint.raisedAt.slice(0, 10)),
        },
      )}`}
    >
      <ComplaintBadges resolution={complaint.resolution} validity={complaint.validity} />
      <h3 className="type-label mt-5">{t("phase8.complaints.messages")}</h3>
      <ul className="mt-2 flex flex-col gap-3">
        {complaint.messages.map((message) => (
          <li key={message.id} className="flex items-start gap-3">
            <Avatar name={message.authorLabel} size="sm" />
            <div className="min-w-0 flex-1 rounded-button border border-line bg-white/10 p-3">
              <p className="type-label text-xs">
                <strong className="text-white">{message.authorLabel}</strong> · {formatTime(message.time)}
              </p>
              <p className="type-body mt-1 whitespace-pre-wrap break-words">{message.body}</p>
            </div>
          </li>
        ))}
      </ul>
      {!replies.length && <p className="type-label mt-3">{t("phase8.complaints.noReply")}</p>}
    </DialogContent>
  );
}

const emptyDraft: ComplaintInput = {
  subject: "",
  category: "Other",
  body: "",
  taggedIds: [],
  hideName: false,
};

function NewComplaintDialog({
  draft,
  authorId,
  close,
}: {
  draft: ComplaintInput | null;
  authorId: string;
  close: () => void;
}) {
  const accounts = useMentionAccounts();
  const command = useComplaintCommand();
  const toast = useToast();
  const form = useForm<ComplaintValues>({
    resolver: zodResolver(complaintSchema),
    defaultValues: { ...emptyDraft, ...draft } as ComplaintValues,
  });
  const errors = form.formState.errors;
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);
  const [mention, setMention] = useState<{ query: string } | null>(null);
  const [highlight, setHighlight] = useState(0);

  const taggedIds = useWatch({ control: form.control, name: "taggedIds" });
  const directory = (accounts.data ?? []).filter((account) => account.id !== authorId);
  const matches = mention ? searchAccounts(directory, mention.query, taggedIds) : [];
  const body = form.register("body");

  function updateMention(element: HTMLTextAreaElement) {
    const found = mentionQuery(element.value, element.selectionStart ?? element.value.length);
    setMention(found ? { query: found.query } : null);
    setHighlight(0);
  }

  function pick(account: MentionAccount) {
    const element = bodyRef.current;
    if (!element) return;
    const next = insertMention(
      element.value,
      element.selectionStart ?? element.value.length,
      account.username,
    );
    form.setValue("body", next.text, { shouldDirty: true });
    form.setValue("taggedIds", [...taggedIds, account.id], { shouldDirty: true });
    setMention(null);
    requestAnimationFrame(() => {
      element.focus();
      element.setSelectionRange(next.caret, next.caret);
    });
  }

  function onBodyKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (!mention || !matches.length) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setHighlight((highlight + step + matches.length) % matches.length);
    } else if (event.key === "Enter" || event.key === "Tab") {
      event.preventDefault();
      pick(matches[highlight]);
    } else if (event.key === "Escape") {
      // Close only the list; the modal stays open.
      event.stopPropagation();
      setMention(null);
    }
  }

  function send(values: ComplaintValues) {
    command.mutate(
      { kind: "sendComplaint", value: values },
      {
        onSuccess: () => {
          toast({ title: t("me.complaints.sent"), tone: "success" });
          form.reset(emptyDraft as ComplaintValues);
          close();
        },
      },
    );
  }

  function saveDraft() {
    command.mutate(
      { kind: "saveComplaintDraft", value: form.getValues() },
      {
        onSuccess: () => toast({ title: t("me.complaints.draftSaved"), tone: "success" }),
      },
    );
  }

  return (
    <DialogContent
      className="max-w-[600px]"
      eyebrow={t("me.complaints.title")}
      title={t("phase8.complaints.new")}
    >
      <form noValidate className="flex flex-col gap-4" onSubmit={form.handleSubmit(send)}>
        <Field
          htmlFor="complaint-subject"
          label={t("me.complaints.subject")}
          required
          error={errors.subject?.message}
        >
          <Input
            id="complaint-subject"
            maxLength={120}
            aria-invalid={Boolean(errors.subject)}
            {...form.register("subject")}
          />
        </Field>
        <Field htmlFor="complaint-category" label={t("me.complaints.category")}>
          <Controller
            control={form.control}
            name="category"
            render={({ field }) => (
              <Select
                id="complaint-category"
                value={field.value}
                onChange={field.onChange}
                options={complaintCategories.map((category) => ({ value: category, label: category }))}
              />
            )}
          />
        </Field>
        <Field
          htmlFor="complaint-body"
          label={t("me.complaints.body")}
          required
          hint={t("phase8.complaints.bodyHint")}
          error={errors.body?.message}
        >
          <div className="relative">
            <Textarea
              id="complaint-body"
              rows={5}
              maxLength={2000}
              role="combobox"
              aria-expanded={matches.length > 0}
              aria-controls="complaint-mentions"
              aria-autocomplete="list"
              aria-activedescendant={matches[highlight] ? `mention-${matches[highlight].id}` : undefined}
              aria-invalid={Boolean(errors.body)}
              {...body}
              ref={(element: HTMLTextAreaElement | null) => {
                body.ref(element);
                bodyRef.current = element;
              }}
              onChange={(event) => {
                void body.onChange(event);
                updateMention(event.target);
              }}
              onKeyDown={onBodyKeyDown}
              onBlur={(event) => {
                void body.onBlur(event);
                // Let a click on the list land before it closes.
                window.setTimeout(() => setMention(null), 150);
              }}
            />
            {mention && matches.length > 0 && (
              <ul
                id="complaint-mentions"
                role="listbox"
                aria-label={t("phase8.complaints.mentionList", { query: mention.query })}
                className="glass-strong absolute inset-x-0 top-full z-10 mt-1 max-h-56 overflow-y-auto p-1"
              >
                {matches.map((account, index) => (
                  <li
                    key={account.id}
                    id={`mention-${account.id}`}
                    role="option"
                    aria-selected={index === highlight}
                    onMouseDown={(event) => {
                      event.preventDefault();
                      pick(account);
                    }}
                    onMouseEnter={() => setHighlight(index)}
                    className={cn(
                      "flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-md px-3 text-sm",
                      index === highlight && "bg-sky-soft text-white",
                    )}
                  >
                    <span className="font-semibold text-white">@{account.username}</span>
                    <span className="type-label truncate text-xs">
                      {account.displayName}
                      {account.role === "admin" && ` · ${t("phase8.complaints.admin")}`}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Field>

        <div>
          <p className="text-[13px] font-medium text-white">{t("phase8.complaints.taggedPeople")}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {!taggedIds.length && <span className="type-label">{t("phase8.complaints.noTags")}</span>}
            {taggedIds.map((id) => {
              const account = directory.find((item) => item.id === id);
              if (!account) return null;
              return (
                <Badge key={id} tone="info" dot={false} className="h-8 gap-1 pr-1">
                  @{account.username}
                  <button
                    type="button"
                    aria-label={t("me.complaints.removeTag", { name: account.username })}
                    className="flex size-6 items-center justify-center rounded-full hover:bg-white/15"
                    onClick={() =>
                      form.setValue(
                        "taggedIds",
                        taggedIds.filter((item) => item !== id),
                      )
                    }
                  >
                    <X className="size-3.5" />
                  </button>
                </Badge>
              );
            })}
          </div>
        </div>

        <Controller
          control={form.control}
          name="hideName"
          render={({ field }) => (
            <CheckField
              id="complaint-hide-name"
              label={t("phase8.complaints.hideName")}
              checked={field.value}
              onChange={field.onChange}
            />
          )}
        />
        {command.error && (
          <p role="alert" className="text-sm text-danger-text">
            {command.error.message}
          </p>
        )}
        <DialogFooter>
          <Button variant="secondary" disabled={command.isPending} onClick={saveDraft}>
            {t("me.complaints.saveDraft")}
          </Button>
          <Button type="submit" disabled={command.isPending}>
            <Send />
            {t("phase8.complaints.send")}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
