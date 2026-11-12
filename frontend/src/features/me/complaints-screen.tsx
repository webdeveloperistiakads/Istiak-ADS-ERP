"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { MessageSquareWarning, Send, X } from "lucide-react";
import * as React from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { PageHeader } from "@/components/shell/app-shell";
import { Avatar } from "@/components/surface/avatar";
import { Badge, StatusBadge } from "@/components/surface/badge";
import { EmptyState } from "@/components/surface/empty-state";
import { Field } from "@/components/surface/field";
import { GlassCard } from "@/components/surface/glass-card";
import { Select } from "@/components/surface/select";
import { useToast } from "@/components/surface/toast";
import { Button } from "@/components/ui/button";
import { fieldClass, Input, Textarea } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CheckField } from "@/components/surface/check-field";
import type { MyComplaint, MyData } from "@/lib/api/me-types";
import type { PublicEmployee } from "@/lib/api/work-types";
import { formatDayMonth } from "@/lib/format";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { ComplaintStatus } from "@/types";
import { useMyCommand } from "./hooks";
import { searchColleagues } from "./logic";
import { complaintCategories, complaintSchema, type ComplaintValues } from "./schemas";
import { MyBoundary, shortName } from "./shared";

type ListTab = "all" | ComplaintStatus;
const statusTabs: ComplaintStatus[] = ["open", "in_review", "resolved"];

const emptyForm: ComplaintValues = {
  subject: "",
  category: complaintCategories[0],
  body: "",
  taggedIds: [],
  hideName: false,
};

export function MyComplaintsScreen() {
  return <MyBoundary>{(data) => <Complaints data={data} />}</MyBoundary>;
}

function Complaints({ data }: { data: MyData }) {
  const [tab, setTab] = React.useState<ListTab>("all");
  const countOf = (status: ComplaintStatus) =>
    data.complaints.filter((item) => item.status === status).length;
  const visible = data.complaints.filter((item) => tab === "all" || item.status === tab);

  return (
    <>
      <PageHeader
        breadcrumb={t("nav.daily")}
        title={t("me.complaints.title")}
        subtitle={t("me.complaints.intro")}
      />
      <div className="grid items-start gap-6 [&>*]:min-w-0 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <ComplaintForm data={data} />

        <GlassCard padding="none" className="min-w-0 overflow-hidden">
          <Tabs value={tab} onValueChange={(value) => setTab(value as ListTab)}>
            <TabsList aria-label={t("me.complaints.listLabel")} className="overflow-x-auto px-3 pt-2">
              <TabsTrigger value="all">
                {t("people.all")}
                <Badge dot={false} className="h-5 px-2">
                  {data.complaints.length}
                </Badge>
              </TabsTrigger>
              {statusTabs.map((status) => (
                <TabsTrigger key={status} value={status}>
                  {t(`status.complaint.${status}`)}
                  <Badge dot={false} className="h-5 px-2">
                    {countOf(status)}
                  </Badge>
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          {visible.length === 0 && (
            <EmptyState icon={<MessageSquareWarning />} title={t("me.complaints.empty")} className="py-10" />
          )}
          <ul className="px-[22px]">
            {visible.map((complaint) => (
              <ComplaintRow key={complaint.id} complaint={complaint} />
            ))}
          </ul>
        </GlassCard>
      </div>
    </>
  );
}

function ComplaintRow({ complaint }: { complaint: MyComplaint }) {
  const raised = t("me.complaints.raised", { date: formatDayMonth(complaint.raisedAt.slice(0, 10)) });
  const tagged =
    complaint.taggedNames.length > 0
      ? " · " + t("me.complaints.tagged", { names: complaint.taggedNames.join(", ") })
      : "";
  const reply = complaint.lastReply
    ? `${shortName(complaint.lastReply.author)}: ${complaint.lastReply.body}`
    : t("me.complaints.noReply");

  return (
    <li className="border-b border-line-soft py-4 last:border-b-0">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-semibold text-white">{complaint.title}</p>
        <StatusBadge kind="complaint" status={complaint.status} className="shrink-0" />
      </div>
      <p className="type-label mt-2 text-xs">
        {complaint.mine ? raised : t("me.complaints.raisedBy", { name: complaint.authorName }) + " · " + raised}
        {tagged}
      </p>
      <p className="type-label mt-2 flex flex-wrap items-center gap-2 text-xs">
        <Badge dot={false} className="h-[22px] rounded-md px-2 text-[11px]">
          {complaint.category}
        </Badge>
        {!complaint.mine && (
          <Badge dot={false} tone="info" className="h-[22px] rounded-md px-2 text-[11px]">
            {t("me.complaints.taggedYou")}
          </Badge>
        )}
        <span>{reply}</span>
      </p>
    </li>
  );
}

function ComplaintForm({ data }: { data: MyData }) {
  const toast = useToast();
  const command = useMyCommand();
  const form = useForm<ComplaintValues>({
    resolver: zodResolver(complaintSchema),
    defaultValues: { ...emptyForm, ...(data.complaintDraft as Partial<ComplaintValues> | null) },
  });
  const { errors } = form.formState;
  const hideName = useWatch({ control: form.control, name: "hideName" });

  function saveDraft() {
    command.mutate(
      { kind: "saveComplaintDraft", value: form.getValues() },
      { onSuccess: () => toast({ title: t("me.complaints.draftSaved"), tone: "success" }) },
    );
  }

  function send(value: ComplaintValues) {
    command.mutate(
      { kind: "sendComplaint", value },
      {
        onSuccess: () => {
          form.reset(emptyForm);
          toast({
            title: t("me.complaints.sent"),
            description: t("me.complaints.sentBody"),
            tone: "success",
          });
        },
      },
    );
  }

  return (
    <GlassCard className="lg:p-8">
      <h2 className="type-section">{t("me.complaints.write")}</h2>
      <form noValidate className="mt-5 flex flex-col gap-5" onSubmit={form.handleSubmit(send)}>
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <Field
            label={t("me.complaints.subject")}
            htmlFor="complaint-subject"
            required
            error={errors.subject?.message}
          >
            <Input
              id="complaint-subject"
              maxLength={120}
              aria-invalid={errors.subject ? true : undefined}
              aria-describedby="complaint-subject-note"
              {...form.register("subject")}
            />
          </Field>
          <Field label={t("me.complaints.category")} htmlFor="complaint-category">
            <Controller
              control={form.control}
              name="category"
              render={({ field }) => (
                <Select
                  id="complaint-category"
                  value={field.value}
                  onChange={field.onChange}
                  options={complaintCategories.map((value) => ({ value, label: value }))}
                />
              )}
            />
          </Field>
        </div>

        <Field
          label={t("me.complaints.body")}
          htmlFor="complaint-body"
          required
          error={errors.body?.message}
        >
          <Textarea
            id="complaint-body"
            rows={5}
            maxLength={2000}
            aria-invalid={errors.body ? true : undefined}
            aria-describedby="complaint-body-note"
            {...form.register("body")}
          />
        </Field>

        <Controller
          control={form.control}
          name="taggedIds"
          render={({ field }) => (
            <TagPicker
              colleagues={data.colleagues}
              departments={data.departments}
              value={field.value}
              onChange={field.onChange}
            />
          )}
        />

        <CheckField
          id="complaint-hide-name"
          label={t("me.complaints.hideName")}
          checked={hideName}
          onChange={(value) => form.setValue("hideName", value, { shouldDirty: true })}
        />

        {command.error && (
          <p role="alert" className="text-sm text-danger-text">
            {command.error.message}
          </p>
        )}

        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="ghost" disabled={command.isPending} onClick={saveDraft}>
            {t("me.complaints.saveDraft")}
          </Button>
          <Button type="submit" disabled={command.isPending}>
            <Send />
            {t("me.complaints.send")}
          </Button>
        </div>
      </form>
    </GlassCard>
  );
}

/** Tag field: type a name (with or without "@"), pick with the mouse, arrows or Enter. */
function TagPicker({
  colleagues,
  departments,
  value,
  onChange,
}: {
  colleagues: PublicEmployee[];
  departments: MyData["departments"];
  value: string[];
  onChange: (ids: string[]) => void;
}) {
  const [query, setQuery] = React.useState("");
  const [active, setActive] = React.useState(0);
  const matches = searchColleagues(query, colleagues, value);
  const tagged = value.flatMap((id) => colleagues.find((person) => person.id === id) ?? []);
  const departmentName = (id: string) => departments.find((item) => item.id === id)?.name;
  const highlighted = Math.min(active, Math.max(0, matches.length - 1));

  function add(person: PublicEmployee) {
    onChange([...value, person.id]);
    setQuery("");
    setActive(0);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" && matches.length) {
      event.preventDefault();
      setActive((highlighted + 1) % matches.length);
    } else if (event.key === "ArrowUp" && matches.length) {
      event.preventDefault();
      setActive((highlighted - 1 + matches.length) % matches.length);
    } else if (event.key === "Enter" && matches[highlighted]) {
      event.preventDefault();
      add(matches[highlighted]);
    } else if (event.key === "Escape") {
      setQuery("");
    } else if (event.key === "Backspace" && !query && value.length) {
      onChange(value.slice(0, -1));
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor="complaint-tags" className="text-[13px] font-medium leading-[18px] text-white">
        {t("me.complaints.tagPeople")}
      </label>
      <div className={cn(fieldClass, "flex h-auto min-h-11 flex-wrap items-center gap-2 px-2.5 py-1.5")}>
        {tagged.map((person) => (
          <span
            key={person.id}
            className="flex h-7 items-center gap-1.5 rounded-md border border-sky/40 bg-sky/15 pl-1 pr-1.5 text-xs font-semibold text-white"
          >
            <Avatar name={person.fullName} tone={person.avatarTone} size="sm" className="size-5 text-[8px]" />
            {person.fullName}
            <button
              type="button"
              aria-label={t("me.complaints.removeTag", { name: person.fullName })}
              className="rounded text-muted hover:text-white"
              onClick={() => onChange(value.filter((id) => id !== person.id))}
            >
              <X className="size-3.5" />
            </button>
          </span>
        ))}
        <input
          id="complaint-tags"
          role="combobox"
          aria-expanded={matches.length > 0}
          aria-controls="complaint-tag-options"
          aria-autocomplete="list"
          autoComplete="off"
          placeholder={tagged.length ? "" : t("me.complaints.tagPlaceholder")}
          className="h-7 min-w-24 flex-1 bg-transparent text-sm text-white outline-none"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
        />
      </div>
      {matches.length > 0 && (
        <ul id="complaint-tag-options" role="listbox" className="well flex flex-col gap-1 p-1.5">
          {matches.map((person, index) => (
            <li key={person.id} role="option" aria-selected={index === highlighted}>
              <button
                type="button"
                className={cn(
                  "flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left hover:bg-white/10",
                  index === highlighted && "bg-sky-soft",
                )}
                onClick={() => add(person)}
              >
                <Avatar name={person.fullName} tone={person.avatarTone} size="sm" />
                <span>
                  <span className="block text-sm font-semibold text-white">{person.fullName}</span>
                  <span className="type-label block text-xs">{departmentName(person.departmentId)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
