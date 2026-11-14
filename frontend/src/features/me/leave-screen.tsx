"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Palmtree } from "lucide-react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { PageHeader } from "@/components/shell/app-shell";
import { DatePicker } from "@/components/surface/date-picker";
import { DecisionBadge } from "@/components/surface/decision-badge";
import { EmptyState } from "@/components/surface/empty-state";
import { Field } from "@/components/surface/field";
import { CardHeader, GlassCard } from "@/components/surface/glass-card";
import { QueryState } from "@/components/surface/query-state";
import { useToast } from "@/components/surface/toast";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import type { LeaveRequest } from "@/lib/api/phase8-types";
import { formatDate, formatShortDate } from "@/lib/format";
import { useApplyLeave, useMyLeave } from "@/lib/hooks/use-leave";
import { t } from "@/lib/i18n";
import { leaveDates } from "@/lib/logic/leave";
import { leaveSchema, type LeaveValues } from "@/lib/schemas/leave";
import type { Employee } from "@/types";
import { MyBoundary } from "./shared";

export function MyLeaveScreen() {
  return <MyBoundary>{(data) => <Leave employee={data.employee} />}</MyBoundary>;
}

function dayCount(count: number): string {
  return count === 1 ? t("phase8.leave.dayOne") : t("phase8.leave.days", { count });
}

function Leave({ employee }: { employee: Employee }) {
  const requests = useMyLeave();
  const apply = useApplyLeave();
  const toast = useToast();
  const form = useForm<LeaveValues>({
    resolver: zodResolver(leaveSchema),
    defaultValues: { from: "", to: "", reason: "" },
  });
  const errors = form.formState.errors;
  const from = useWatch({ control: form.control, name: "from" });

  function submit(values: LeaveValues) {
    apply.mutate(values, {
      onSuccess: () => {
        form.reset();
        toast({ title: t("phase8.leave.sent"), tone: "success" });
      },
    });
  }

  return (
    <>
      <PageHeader breadcrumb={t("nav.me")} title={t("nav.myLeave")} subtitle={t("phase8.leave.myIntro")} />
      <div className="grid items-start gap-6 [&>*]:min-w-0 xl:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
        <GlassCard>
          <CardHeader title={t("phase8.leave.apply")} />
          <form noValidate className="flex flex-col gap-4" onSubmit={form.handleSubmit(submit)}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                htmlFor="leave-from"
                label={t("phase8.leave.from")}
                required
                error={errors.from?.message}
              >
                <Controller
                  control={form.control}
                  name="from"
                  render={({ field }) => (
                    <DatePicker
                      id="leave-from"
                      value={field.value}
                      onChange={field.onChange}
                      invalid={Boolean(errors.from)}
                    />
                  )}
                />
              </Field>
              <Field htmlFor="leave-to" label={t("phase8.leave.to")} required error={errors.to?.message}>
                <Controller
                  control={form.control}
                  name="to"
                  render={({ field }) => (
                    <DatePicker
                      id="leave-to"
                      min={from || undefined}
                      value={field.value}
                      onChange={field.onChange}
                      invalid={Boolean(errors.to)}
                    />
                  )}
                />
              </Field>
            </div>
            <Field htmlFor="leave-type" label={t("phase8.leave.type")}>
              <Input id="leave-type" readOnly value={t("phase8.leave.paid")} />
            </Field>
            <Field
              htmlFor="leave-reason"
              label={t("phase8.leave.reason")}
              required
              hint={t("phase8.leave.reasonHint")}
              error={errors.reason?.message}
            >
              <Textarea
                id="leave-reason"
                maxLength={1000}
                aria-invalid={Boolean(errors.reason)}
                {...form.register("reason")}
              />
            </Field>
            {apply.error && (
              <p role="alert" className="text-sm text-danger-text">
                {apply.error.message}
              </p>
            )}
            <Button type="submit" disabled={apply.isPending}>
              <Palmtree />
              {t("phase8.leave.apply")}
            </Button>
          </form>
        </GlassCard>

        <GlassCard>
          <CardHeader title={t("phase8.leave.history")} />
          {requests.error && <QueryState error={requests.error} retry={() => void requests.refetch()} />}
          {requests.data?.length === 0 && (
            <EmptyState icon={<Palmtree />} title={t("phase8.leave.emptyMine")} />
          )}
          <ul className="flex flex-col gap-3">
            {requests.data?.map((request) => (
              <RequestRow key={request.id} request={request} days={leaveDates(request, employee).length} />
            ))}
          </ul>
        </GlassCard>
      </div>
    </>
  );
}

function RequestRow({ request, days }: { request: LeaveRequest; days: number }) {
  const range =
    request.from === request.to
      ? formatDate(request.from)
      : `${formatShortDate(request.from)} – ${formatDate(request.to)}`;
  return (
    <li className="rounded-card border border-line-soft p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold text-white">{range}</p>
        <DecisionBadge status={request.status} />
      </div>
      <p className="type-label mt-1">
        {t("phase8.leave.paid")} · {dayCount(days)} ·{" "}
        {t("phase8.leave.requested", { date: formatShortDate(request.requestedAt.slice(0, 10)) })}
      </p>
      <p className="type-body mt-2 whitespace-pre-wrap">{request.reason}</p>
      {request.decisionReason && (
        <p className="mt-3 rounded-button border border-line-soft bg-white/[0.04] px-3 py-2 text-sm text-body">
          <span className="font-semibold text-white">{t("phase8.kpi.decisionReason")}: </span>
          {request.decisionReason}
        </p>
      )}
    </li>
  );
}
