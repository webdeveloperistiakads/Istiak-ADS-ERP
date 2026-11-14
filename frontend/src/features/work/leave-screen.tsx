"use client";

import { Search } from "lucide-react";
import { useState } from "react";
import { PageHeader } from "@/components/shell/app-shell";
import { DataTable } from "@/components/surface/data-table";
import { DecisionBadge } from "@/components/surface/decision-badge";
import { Field } from "@/components/surface/field";
import { GlassCard } from "@/components/surface/glass-card";
import { Person } from "@/components/surface/person";
import { QueryState } from "@/components/surface/query-state";
import { Select } from "@/components/surface/select";
import { useToast } from "@/components/surface/toast";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/input";
import type { Decision, LeaveRequest } from "@/lib/api/phase8-types";
import { formatDate, formatShortDate } from "@/lib/format";
import { useLeaveDecision, useLeaveRequests } from "@/lib/hooks/use-leave";
import { usePeople } from "@/lib/hooks/use-people";
import { t } from "@/lib/i18n";
import { leaveDates } from "@/lib/logic/leave";
import type { Employee } from "@/types";

type Action = { request: LeaveRequest; status: "approved" | "rejected" };

function rangeText(request: LeaveRequest): string {
  if (request.from === request.to) return formatDate(request.from);
  return `${formatShortDate(request.from)} – ${formatDate(request.to)}`;
}

export function LeaveScreen() {
  const people = usePeople();
  const requests = useLeaveRequests();
  const [status, setStatus] = useState<Decision | "all">("pending");
  const [department, setDepartment] = useState("all");
  const [search, setSearch] = useState("");
  const [action, setAction] = useState<Action | null>(null);

  if (people.error || requests.error) {
    return <QueryState error={people.error || requests.error} retry={() => void requests.refetch()} />;
  }
  if (people.loading || !requests.data) return <QueryState />;

  const employees = people.employees.data ?? [];
  const departments = people.departments.data ?? [];
  const employeeOf = (request: LeaveRequest) => employees.find((item) => item.id === request.employeeId);
  const text = search.trim().toLowerCase();
  const rows = requests.data.filter((request) => {
    const employee = employeeOf(request);
    return (
      (status === "all" || request.status === status) &&
      (department === "all" || employee?.departmentId === department) &&
      (!text || (employee?.fullName.toLowerCase().includes(text) ?? false))
    );
  });
  const pending = requests.data.filter((request) => request.status === "pending").length;

  const days = (request: LeaveRequest) => {
    const employee = employeeOf(request);
    const count = employee ? leaveDates(request, employee).length : 0;
    return count === 1 ? t("phase8.leave.dayOne") : t("phase8.leave.days", { count });
  };
  const actions = (request: LeaveRequest) =>
    request.status === "pending" ? (
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => setAction({ request, status: "approved" })}>
          {t("phase8.kpi.approve")}
        </Button>
        <Button size="sm" variant="danger" onClick={() => setAction({ request, status: "rejected" })}>
          {t("phase8.kpi.reject")}
        </Button>
      </div>
    ) : (
      <span className="type-label">{request.decisionReason ?? "—"}</span>
    );

  return (
    <>
      <PageHeader
        breadcrumb={t("work.breadcrumb")}
        title={t("phase8.leave.title")}
        subtitle={t("phase8.leave.adminIntro", { pending })}
      />
      <GlassCard surface="tint" className="flex flex-wrap items-center gap-3">
        <Select
          className="w-full sm:w-48"
          aria-label={t("common.status")}
          value={status}
          onChange={(value) => setStatus(value as Decision | "all")}
          options={[
            { value: "pending", label: t("phase8.kpi.pending") },
            { value: "approved", label: t("phase8.kpi.approved") },
            { value: "rejected", label: t("phase8.kpi.rejected") },
            { value: "all", label: t("phase8.leave.allStatuses") },
          ]}
        />
        <Select
          className="w-full sm:w-56"
          aria-label={t("people.department")}
          value={department}
          onChange={setDepartment}
          options={[
            { value: "all", label: t("people.allDepartments") },
            ...departments.map((item) => ({ value: item.id, label: item.name })),
          ]}
        />
        <Input
          className="w-full sm:w-64"
          icon={<Search />}
          aria-label={t("phase8.leave.searchName")}
          placeholder={t("phase8.leave.searchName")}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </GlassCard>

      <GlassCard className="hidden lg:block">
        <DataTable
          caption={t("phase8.leave.caption")}
          rows={rows}
          rowKey={(request) => request.id}
          pageSize={10}
          empty={t("phase8.leave.empty")}
          columns={[
            {
              key: "name",
              header: t("people.employee"),
              cell: (request) => (
                <Person
                  employee={employeeOf(request)}
                  department={departments.find((item) => item.id === employeeOf(request)?.departmentId)?.name}
                />
              ),
            },
            {
              key: "dates",
              header: t("phase8.leave.dates"),
              sortValue: (request) => request.from,
              cell: (request) => (
                <div>
                  <p className="text-white">{rangeText(request)}</p>
                  <p className="type-label text-xs">{days(request)}</p>
                </div>
              ),
            },
            {
              key: "reason",
              header: t("phase8.leave.reason"),
              cell: (request) => <p className="max-w-72 whitespace-normal py-2">{request.reason}</p>,
            },
            {
              key: "status",
              header: t("common.status"),
              cell: (request) => <DecisionBadge status={request.status} />,
            },
            { key: "actions", header: t("people.actions"), cell: actions },
          ]}
        />
      </GlassCard>

      <ul className="grid gap-4 lg:hidden">
        {rows.map((request) => (
          <li key={request.id}>
            <GlassCard padding="sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Person employee={employeeOf(request)} />
                <DecisionBadge status={request.status} />
              </div>
              <p className="mt-2 font-semibold text-white">{rangeText(request)}</p>
              <p className="type-label">{days(request)}</p>
              <p className="type-body my-3 whitespace-pre-wrap">{request.reason}</p>
              {actions(request)}
            </GlassCard>
          </li>
        ))}
        {!rows.length && <li className="type-label py-6">{t("phase8.leave.empty")}</li>}
      </ul>

      <Dialog open={action !== null} onOpenChange={(open) => !open && setAction(null)}>
        {action && (
          <DecisionDialog
            action={action}
            employee={employeeOf(action.request)}
            close={() => setAction(null)}
          />
        )}
      </Dialog>
    </>
  );
}

function DecisionDialog({
  action,
  employee,
  close,
}: {
  action: Action;
  employee?: Employee;
  close: () => void;
}) {
  const decide = useLeaveDecision();
  const toast = useToast();
  const [reason, setReason] = useState("");
  const rejecting = action.status === "rejected";
  const missingReason = rejecting && !reason.trim();

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (missingReason) return;
    decide.mutate(
      { id: action.request.id, status: action.status, reason: reason.trim() || undefined },
      {
        onSuccess: () => {
          toast({
            title: t(rejecting ? "phase8.leave.rejectedToast" : "phase8.leave.approvedToast"),
            tone: "success",
          });
          close();
        },
      },
    );
  }

  return (
    <DialogContent
      eyebrow={employee?.fullName}
      title={t(rejecting ? "phase8.leave.rejectTitle" : "phase8.leave.approveTitle")}
      description={`${rangeText(action.request)} · ${t("phase8.leave.paid")}`}
    >
      <form className="flex flex-col gap-4" onSubmit={submit}>
        <p className="type-body whitespace-pre-wrap">{action.request.reason}</p>
        <Field
          htmlFor="leave-decision-reason"
          label={t(rejecting ? "phase8.leave.rejectReason" : "phase8.leave.approveNote")}
          required={rejecting}
          hint={rejecting ? t("phase8.leave.reasonRequired") : undefined}
        >
          <Textarea
            id="leave-decision-reason"
            maxLength={1000}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </Field>
        {decide.error && (
          <p role="alert" className="text-sm text-danger-text">
            {decide.error.message}
          </p>
        )}
        <DialogFooter>
          <Button variant="secondary" onClick={close}>
            {t("common.cancel")}
          </Button>
          <Button
            type="submit"
            variant={rejecting ? "danger" : "primary"}
            disabled={decide.isPending || missingReason}
          >
            {t(rejecting ? "phase8.kpi.reject" : "phase8.kpi.approve")}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
