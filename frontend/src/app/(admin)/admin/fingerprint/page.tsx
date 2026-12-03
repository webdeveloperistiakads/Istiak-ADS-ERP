"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  Fingerprint,
  HardDrive,
  Link2,
  Palmtree,
  RefreshCw,
  Search,
  Trash2,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
} from "lucide-react";

import { PageHeader } from "@/components/shell/app-shell";
import { Badge } from "@/components/surface/badge";
import { DataTable } from "@/components/surface/data-table";
import { CardHeader, GlassCard } from "@/components/surface/glass-card";
import { SegmentedControl } from "@/components/surface/segmented-control";
import { useToast } from "@/components/surface/toast";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api/client";
import { formatPunchTime, formatTime } from "@/lib/format";
import type {
  FingerprintEmployee,
  MachineUser,
  TodayAttendanceOffDay,
  TodayAttendanceOnLeave,
  TodayAttendanceNotPunched,
  TodayAttendancePunchedIn,
  UnmatchedPunch,
} from "@/types";

export default function FingerprintPage() {
  const queryClient = useQueryClient();
  const toast = useToast();

  const statusQuery = useQuery({
    queryKey: ["fingerprint", "status"],
    queryFn: api.fingerprint.status,
  });

  const employeesQuery = useQuery({
    queryKey: ["fingerprint", "employees"],
    queryFn: api.fingerprint.employees,
  });

  const unmatchedQuery = useQuery({
    queryKey: ["fingerprint", "unmatched"],
    queryFn: api.fingerprint.unmatched,
  });

  const machineUsersQuery = useQuery({
    queryKey: ["fingerprint", "machine-users"],
    queryFn: api.fingerprint.machineUsers,
  });

  const todayQuery = useQuery({
    queryKey: ["fingerprint", "today"],
    queryFn: api.fingerprint.today,
  });

  const syncMutation = useMutation({
    mutationFn: api.fingerprint.syncNow,
    onSuccess: (data) => {
      if (data?.error === "rate_limited") {
        toast({ title: "Not synced yet", description: data.message, tone: "info" });
      } else if (data?.status === "already_running") {
        toast({
          title: "Sync already running",
          description: data.message || "Please wait for the active sync to finish.",
          tone: "info",
        });
      } else if (data?.status === "error") {
        toast({
          title: "Sync failed",
          description: data.message || "Could not sync with Stellar RAMS.",
          tone: "danger",
        });
      } else {
        const count = data?.inserted_count ?? 0;
        toast({
          title:
            count > 0
              ? `${count} new ${count === 1 ? "punch" : "punches"}`
              : data?.message || "Sync complete · No new punches",
          tone: "success",
        });
      }
    },
    onError: (err) => {
      toast({
        title: "Sync failed",
        description: err instanceof Error ? err.message : "Could not reach Stellar RAMS.",
        tone: "danger",
      });
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["fingerprint"] });
    },
  });

  const importMutation = useMutation({
    mutationFn: () => api.fingerprint.importHistory(30),
    onSuccess: (data) => {
      toast({
        title: data?.success ? "History import complete" : "History not imported",
        description: data?.message,
        tone: data?.success ? "success" : "info",
      });
      queryClient.invalidateQueries({ queryKey: ["fingerprint"] });
    },
    onError: (err) => {
      toast({ title: "History not imported", description: err.message, tone: "danger" });
    },
  });

  const linkMutation = useMutation({
    mutationFn: api.fingerprint.link,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["fingerprint"] });
      setLinkModal(null);
    },
  });

  const addMutation = useMutation({
    mutationFn: api.fingerprint.addToMachine,
    onSuccess: () => {
      toast({ title: "Added to machine", tone: "success" });
      queryClient.invalidateQueries({ queryKey: ["fingerprint"] });
    },
    onError: (err) => {
      toast({ title: "Not added to machine", description: err.message, tone: "danger" });
    },
  });

  const removeMutation = useMutation({
    mutationFn: api.fingerprint.removeFromMachine,
    onSuccess: () => {
      toast({ title: "Mapping removed", tone: "success" });
      queryClient.invalidateQueries({ queryKey: ["fingerprint"] });
    },
    onError: (err) => {
      toast({ title: "Could not remove mapping", description: err.message, tone: "danger" });
    },
  });

  // State
  const [todayTab, setTodayTab] = useState<"punched" | "not_punched" | "on_leave">("punched");
  const [machineUserFilter, setMachineUserFilter] = useState<"all" | "linked" | "unlinked">("all");
  const [machineUserSearch, setMachineUserSearch] = useState("");
  const [machineAssignees, setMachineAssignees] = useState<Record<string, string>>({});

  // Modals state
  const [linkModal, setLinkModal] = useState<{
    employeeId: string;
    employeeName: string;
    ramsUsername: string;
  } | null>(null);

  const [assignPunch, setAssignPunch] = useState<UnmatchedPunch | null>(null);
  const [selectedAssignee, setSelectedAssignee] = useState("");
  const [selectedAssignees, setSelectedAssignees] = useState<Record<string, string>>({});

  const status = statusQuery.data;
  const disabled = status?.enabled === false;
  const employees = employeesQuery.data ?? [];
  const unmatched = unmatchedQuery.data ?? [];
  const machineUsers = machineUsersQuery.data ?? [];
  const todayData = todayQuery.data;
  const todaySummary = todayData?.summary;

  const filteredMachineUsers = useMemo(() => {
    let list = machineUsers;
    if (machineUserFilter === "linked") {
      list = list.filter((u) => u.is_linked);
    } else if (machineUserFilter === "unlinked") {
      list = list.filter((u) => !u.is_linked);
    }
    const q = machineUserSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter((u) =>
      u.registration_id.toLowerCase().includes(q) ||
      u.name_on_machine.toLowerCase().includes(q) ||
      (u.department && u.department.toLowerCase().includes(q)) ||
      (u.employee?.name && u.employee.name.toLowerCase().includes(q)) ||
      (u.employee?.id && u.employee.id.toLowerCase().includes(q))
    );
  }, [machineUsers, machineUserFilter, machineUserSearch]);

  const combinedLeaveList = useMemo(() => {
    const list: Array<TodayAttendanceOnLeave | TodayAttendanceOffDay> = [];
    if (todayData?.on_leave) {
      list.push(...todayData.on_leave);
    }
    if (todayData?.off_day) {
      list.push(...todayData.off_day);
    }
    return list;
  }, [todayData]);

  return (
    <div className="min-w-0 max-w-full space-y-6 overflow-x-hidden">
      <PageHeader
        breadcrumb="Management · Admin"
        title="Fingerprint Devices"
        subtitle="Stellar RAMS biometric terminal integration, employee mapping, machine users, and real-time attendance"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              disabled={disabled || importMutation.isPending || syncMutation.isPending}
              onClick={() => importMutation.mutate()}
            >
              <HardDrive className={importMutation.isPending ? "animate-spin" : ""} />
              {importMutation.isPending ? "Importing..." : "Import Past 30 Days"}
            </Button>
            <Button
              variant="secondary"
              disabled={disabled || syncMutation.isPending || importMutation.isPending}
              onClick={() => syncMutation.mutate()}
            >
              <RefreshCw className={syncMutation.isPending ? "animate-spin" : ""} />
              {syncMutation.isPending ? "Syncing..." : "Sync Now"}
            </Button>
          </div>
        }
      />

      {/* Sync Status Card */}
      <GlassCard className="flex flex-col gap-5 lg:flex-row lg:items-center">
        <span className="flex size-14 shrink-0 items-center justify-center rounded-card border border-sky/30 bg-sky/15 text-sky">
          <Fingerprint className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-[17px] font-semibold text-white">Stellar RAMS Cloud Sync</h2>
            {disabled ? (
              <Badge tone="neutral">Stellar is disabled</Badge>
            ) : status?.configured ? (
              status.last_error ? (
                <Badge tone="danger">
                  <AlertCircle className="mr-1 size-3" />
                  Sync Error: {status.last_error}
                </Badge>
              ) : status.stale ? (
                <Badge tone="warning">
                  <AlertCircle className="mr-1 size-3" />
                  Sync Stale (&gt;15m)
                </Badge>
              ) : (
                <Badge tone="success">
                  <CheckCircle2 className="mr-1 size-3" />
                  Connected
                </Badge>
              )
            ) : (
              <Badge tone="warning">
                <AlertCircle className="mr-1 size-3" />
                Credentials Missing
              </Badge>
            )}
          </div>
          <p className="type-body mt-1">
            Endpoint: <code className="break-all text-xs text-sky">https://rumytechnologies.com/rams/json_api</code>
            {" · "}
            {disabled ? (
              <span className="text-warning-text">
                Stellar is disabled on the server. Nothing is sent to RAMS.
              </span>
            ) : status && !status.configured ? (
              <span className="text-warning-text">
                Set STELLAR_AUTH_USER, STELLAR_AUTH_CODE and STELLAR_DEVICE_IDS in the server .env,
                then restart.
              </span>
            ) : status?.scheduler_active ? (
              <span className="text-body">
                Auto-sync every {status.sync_interval_minutes ?? 5} minutes · Next sync ~
                {status.next_sync_at ? formatPunchTime(status.next_sync_at) : "5m"}
              </span>
            ) : (
              <span className="text-warning-text">
                Auto-sync is off. Use Sync Now, or set up the cron job (see docs).
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap gap-6 border-t border-line-soft pt-4 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
          <div>
            <p className="type-label">Last Sync</p>
            <p
              className={`tabular mt-0.5 text-sm font-semibold ${
                status?.stale ? "text-warning-text" : "text-white"
              }`}
            >
              {status?.last_sync ? formatPunchTime(status.last_sync) : "Never"}
            </p>
          </div>
          <div>
            <p className="type-label">Configured Terminals</p>
            <p className="tabular mt-0.5 text-sm font-semibold text-white">
              {status?.device_ids?.length ? status.device_ids.join(", ") : "None"}
            </p>
          </div>
        </div>
      </GlassCard>

      {/* Today's Attendance Section */}
      <GlassCard padding="none">
        <CardHeader
          className="p-5"
          title="Today's Attendance"
          subtitle={
            todayData?.as_of
              ? `As of ${formatPunchTime(todayData.as_of)} (Asia/Dhaka)`
              : "Live Terminal Data"
          }
          action={
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="success">
                Present {todaySummary?.present ?? 0}
              </Badge>
              <Badge tone="warning">
                Not punched yet {todaySummary?.not_punched ?? 0}
              </Badge>
              <Badge tone="info">
                On leave {todaySummary?.on_leave ?? 0}
              </Badge>
              {(todaySummary?.off_day ?? 0) > 0 && (
                <Badge tone="neutral">
                  Off day {todaySummary?.off_day ?? 0}
                </Badge>
              )}
              <Badge tone="neutral">
                Total {todaySummary?.total ?? 0}
              </Badge>
            </div>
          }
        />

        <div className="border-b border-line-soft px-5 pb-4">
          <SegmentedControl<"punched" | "not_punched" | "on_leave">
            aria-label="Attendance filter tabs"
            value={todayTab}
            onChange={setTodayTab}
            options={[
              {
                value: "punched",
                label: `Punched in (${todayData?.punched_in?.length ?? 0})`,
              },
              {
                value: "not_punched",
                label: `Not punched yet (${todayData?.not_punched?.length ?? 0})`,
              },
              {
                value: "on_leave",
                label: `On leave / Off (${combinedLeaveList.length})`,
              },
            ]}
          />
        </div>

        {todayTab === "punched" && (
          <DataTable<TodayAttendancePunchedIn>
            caption="Today's Punched In Employees"
            rows={todayData?.punched_in ?? []}
            rowKey={(r) => `${r.registration_id}-${r.first_punch}`}
            pageSize={15}
            empty={
              <div className="p-8 text-center">
                <Clock className="mx-auto size-8 text-muted" />
                <p className="mt-2 text-sm font-semibold text-white">No punches recorded today yet</p>
                <p className="type-label mt-1 text-xs">
                  Punches from the Stellar biometric terminal will appear here in real time.
                </p>
              </div>
            }
            columns={[
              {
                key: "name",
                header: "Employee / User",
                sortValue: (r) => r.name,
                cell: (r) => (
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-white">{r.name}</span>
                      {!r.is_linked && (
                        <Badge tone="warning" className="text-[10px]">
                          Not Linked
                        </Badge>
                      )}
                      {r.is_late && (
                        <Badge tone="danger" className="text-[10px]">
                          Late
                        </Badge>
                      )}
                    </div>
                    <p className="type-label text-xs">
                      ID: {r.registration_id} · {r.department}
                    </p>
                  </div>
                ),
              },
              {
                key: "first_punch",
                header: "Login (First Punch)",
                sortValue: (r) => r.first_punch,
                cell: (r) => (
                  <span className="tabular font-medium text-white">
                    {formatPunchTime(r.first_punch)}
                  </span>
                ),
              },
              {
                key: "last_punch",
                header: "Logout (Last Punch)",
                sortValue: (r) => r.last_punch || "",
                cell: (r) => (
                  <span className="tabular text-xs">
                    {r.is_logged_out && r.last_punch ? (
                      <span className="font-medium text-white">{formatPunchTime(r.last_punch)}</span>
                    ) : (
                      <Badge tone="info" className="text-[11px]">
                        Still in office
                      </Badge>
                    )}
                  </span>
                ),
              },
              {
                key: "department",
                header: "Department",
                sortValue: (r) => r.department,
                cell: (r) => (
                  <span className="text-xs text-body">{r.department || "—"}</span>
                ),
              },
            ]}
          />
        )}

        {todayTab === "not_punched" && (
          <DataTable<TodayAttendanceNotPunched>
            caption="Employees not punched yet today"
            rows={todayData?.not_punched ?? []}
            rowKey={(r) => `${r.registration_id}-${r.employee_id || r.name}`}
            pageSize={15}
            empty={
              <div className="p-8 text-center">
                <CheckCircle2 className="mx-auto size-8 text-success" />
                <p className="mt-2 text-sm font-semibold text-white">Everyone is accounted for!</p>
                <p className="type-label mt-1 text-xs">
                  All active employees and machine users have punched in or are on leave.
                </p>
              </div>
            }
            columns={[
              {
                key: "name",
                header: "Employee / User",
                sortValue: (r) => r.employee_name || r.name,
                cell: (r) => (
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-white">
                        {r.employee_name || r.name}
                      </span>
                      {!r.is_linked && (
                        <Badge tone="warning" className="text-[10px]">
                          Not Linked
                        </Badge>
                      )}
                    </div>
                    <p className="type-label text-xs">
                      ID: {r.registration_id} · {r.department}
                    </p>
                  </div>
                ),
              },
              {
                key: "department",
                header: "Department",
                sortValue: (r) => r.department,
                cell: (r) => (
                  <span className="text-xs text-body">{r.department || "—"}</span>
                ),
              },
              {
                key: "office_start",
                header: "Office Start",
                cell: (r) => (
                  <span className="tabular text-xs text-body">
                    {formatTime(r.office_start.slice(0, 5))}
                  </span>
                ),
              },
              {
                key: "status",
                header: "Status",
                align: "right",
                cell: () => (
                  <Badge tone="warning">Not Punched</Badge>
                ),
              },
            ]}
          />
        )}

        {todayTab === "on_leave" && (
          <DataTable<TodayAttendanceOnLeave | TodayAttendanceOffDay>
            caption="Employees on leave or weekly off today"
            rows={combinedLeaveList}
            rowKey={(r) => r.employee_id}
            pageSize={15}
            empty={
              <div className="p-8 text-center">
                <Calendar className="mx-auto size-8 text-muted" />
                <p className="mt-2 text-sm font-semibold text-white">No one on leave or off day today</p>
              </div>
            }
            columns={[
              {
                key: "name",
                header: "Employee",
                sortValue: (r) => r.name,
                cell: (r) => (
                  <div>
                    <span className="font-semibold text-white">{r.name}</span>
                    <p className="type-label text-xs">ID: {r.employee_id}</p>
                  </div>
                ),
              },
              {
                key: "department",
                header: "Department",
                sortValue: (r) => r.department,
                cell: (r) => (
                  <span className="text-xs text-body">{r.department || "—"}</span>
                ),
              },
              {
                key: "type",
                header: "Details",
                cell: (r) => (
                  <span className="text-xs text-body">
                    {"leave_type" in r ? r.leave_type : "Weekly Off Day"}
                  </span>
                ),
              },
              {
                key: "status",
                header: "Status",
                align: "right",
                cell: (r) => (
                  <Badge tone={r.status === "on_leave" ? "info" : "neutral"}>
                    {r.status === "on_leave" ? "On Leave" : "Off Day"}
                  </Badge>
                ),
              },
            ]}
          />
        )}
      </GlassCard>

      {/* Terminal Devices List */}
      {status?.devices && status.devices.length > 0 && (
        <GlassCard padding="none">
          <CardHeader className="p-5" title="Connected Terminals" />
          <div className="grid gap-3 p-5 pt-0 sm:grid-cols-2 lg:grid-cols-3">
            {status.devices.map((dev) => (
              <div
                key={dev.device_id}
                className="flex items-center gap-3 rounded-button border border-line-soft bg-white/5 p-3.5"
              >
                <HardDrive className="size-5 text-muted" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-white">
                    {dev.unit_name || dev.device_id}
                  </p>
                  <p className="type-label text-xs">ID: {dev.device_id}</p>
                </div>
                <Badge tone={dev.status === "online" ? "success" : "neutral"}>
                  {dev.status === "seen" ? "from last sync" : dev.status}
                </Badge>
              </div>
            ))}
          </div>
        </GlassCard>
      )}

      {/* Machine Users Section */}
      <GlassCard padding="none">
        <CardHeader
          className="p-5"
          title="Machine Users"
          subtitle="All users currently enrolled on the biometric terminal"
          action={
            <span className="type-label">
              {machineUsers.filter((u) => u.is_linked).length} of {machineUsers.length} Linked
            </span>
          }
        />

        <div className="flex flex-col gap-3 border-b border-line-soft px-5 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <SegmentedControl<"all" | "linked" | "unlinked">
            aria-label="Filter machine users"
            value={machineUserFilter}
            onChange={setMachineUserFilter}
            options={[
              { value: "all", label: `All (${machineUsers.length})` },
              {
                value: "linked",
                label: `Linked (${machineUsers.filter((u) => u.is_linked).length})`,
              },
              {
                value: "unlinked",
                label: `Not Linked (${machineUsers.filter((u) => !u.is_linked).length})`,
              },
            ]}
          />
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <Input
              type="search"
              placeholder="Search machine users..."
              className="pl-9 text-xs"
              value={machineUserSearch}
              onChange={(e) => setMachineUserSearch(e.target.value)}
            />
          </div>
        </div>

        <DataTable<MachineUser>
          caption="Machine Users List"
          rows={filteredMachineUsers}
          rowKey={(r) => `${r.registration_id}-${r.id}`}
          pageSize={15}
          empty={
            <div className="p-8 text-center">
              <Users className="mx-auto size-8 text-muted" />
              <p className="mt-2 text-sm font-semibold text-white">No machine users found</p>
              <p className="type-label mt-1 text-xs">
                Click &quot;Sync Now&quot; above to pull enrolled biometric users from the terminal.
              </p>
            </div>
          }
          columns={[
            {
              key: "registration_id",
              header: "Registration ID",
              sortValue: (r) => r.registration_id,
              cell: (r) => (
                <span className="tabular font-bold text-sky">{r.registration_id}</span>
              ),
            },
            {
              key: "name_on_machine",
              header: "Name on Machine",
              sortValue: (r) => r.name_on_machine,
              cell: (r) => (
                <span className="font-semibold text-white">
                  {r.name_on_machine || <span className="text-muted">—</span>}
                </span>
              ),
            },
            {
              key: "department",
              header: "Department",
              sortValue: (r) => r.department || "",
              cell: (r) => (
                <span className="text-xs text-body">{r.department || "—"}</span>
              ),
            },
            {
              key: "employee",
              header: "Linked Employee",
              cell: (r) => {
                if (r.is_linked && r.employee) {
                  return (
                    <div className="flex items-center gap-1.5">
                      <CheckCircle2 className="size-3.5 text-success" />
                      <span className="font-semibold text-white">{r.employee.name}</span>
                      <span className="type-label text-xs">({r.employee.id})</span>
                    </div>
                  );
                }
                const currentSelection =
                  machineAssignees[r.registration_id] ?? r.suggested_employee?.id ?? "";
                return (
                  <div className="flex items-center gap-2">
                    <select
                      aria-label={`Match employee for machine user ${r.registration_id}`}
                      className="h-8 min-w-[180px] rounded-button border border-line-soft bg-navy/80 px-2.5 text-xs text-white focus:outline-none focus:ring-1 focus:ring-sky"
                      value={currentSelection}
                      onChange={(e) =>
                        setMachineAssignees((prev) => ({
                          ...prev,
                          [r.registration_id]: e.target.value,
                        }))
                      }
                    >
                      <option value="">-- Choose employee --</option>
                      {employees.map((emp) => {
                        const isSuggested = r.suggested_employee?.id === emp.id;
                        return (
                          <option key={emp.id} value={emp.id}>
                            {isSuggested ? `(Suggested) ${emp.name}` : emp.name} ({emp.id})
                          </option>
                        );
                      })}
                    </select>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={!currentSelection || linkMutation.isPending}
                      onClick={() => {
                        linkMutation.mutate({
                          employee_id: currentSelection,
                          rams_username: r.registration_id,
                        });
                      }}
                    >
                      <UserCheck className="size-4" />
                      Assign
                    </Button>
                  </div>
                );
              },
            },
            {
              key: "last_punch",
              header: "Last Punch",
              align: "right",
              cell: (r) => (
                <span className="tabular text-xs text-body">
                  {r.last_punch ? formatPunchTime(r.last_punch) : "—"}
                </span>
              ),
            },
          ]}
        />
      </GlassCard>

      {/* Employee Biometric Mapping Table */}
      <GlassCard padding="none">
        <CardHeader
          className="p-5"
          title="Employee Biometric Mapping"
          action={
            <span className="type-label">
              {employees.filter((e) => e.fingerprint_status === "active").length} of {employees.length} Active
            </span>
          }
        />
        <DataTable<FingerprintEmployee>
          caption="Employee Biometric Mapping"
          rows={employees}
          rowKey={(r) => r.id}
          pageSize={15}
          columns={[
            {
              key: "name",
              header: "Employee",
              sortValue: (r) => r.name,
              cell: (r) => (
                <div>
                  <p className="font-semibold text-white">{r.name}</p>
                  <p className="type-label text-xs">{r.id} · {r.department}</p>
                </div>
              ),
            },
            {
              key: "rams_username",
              header: "RAMS Username",
              sortValue: (r) => r.rams_username || "",
              cell: (r) => (
                <span className="tabular font-medium text-white">
                  {r.rams_username || <span className="text-muted">—</span>}
                </span>
              ),
            },
            {
              key: "status",
              header: "Status",
              cell: (r) => (
                <Badge
                  tone={
                    r.fingerprint_status === "active"
                      ? "success"
                      : r.fingerprint_status === "added_to_machine"
                      ? "info"
                      : "neutral"
                  }
                >
                  {r.fingerprint_status === "active"
                    ? "Active"
                    : r.fingerprint_status === "added_to_machine"
                    ? "Added to Machine"
                    : "Not Linked"}
                </Badge>
              ),
            },
            {
              key: "last_punch",
              header: "Last Punch",
              cell: (r) => (
                <span className="tabular text-xs text-body">
                  {r.last_punch ? formatPunchTime(r.last_punch) : "—"}
                </span>
              ),
            },
            {
              key: "actions",
              header: "Actions",
              align: "right",
              cell: (r) => (
                <div className="flex items-center justify-end gap-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      setLinkModal({
                        employeeId: r.id,
                        employeeName: r.name,
                        ramsUsername: r.rams_username || "",
                      })
                    }
                  >
                    <Link2 className="size-4" />
                    {r.rams_username ? "Edit Link" : "Link"}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={!r.rams_username || addMutation.isPending}
                    onClick={() => addMutation.mutate({ employee_id: r.id })}
                  >
                    <UserPlus className="size-4" />
                    Add to Machine
                  </Button>
                  {r.rams_username && (
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Remove mapping for ${r.name}`}
                      disabled={removeMutation.isPending}
                      onClick={() => removeMutation.mutate({ employee_id: r.id })}
                    >
                      <Trash2 className="size-4 text-danger-text" />
                    </Button>
                  )}
                </div>
              ),
            },
          ]}
        />
      </GlassCard>

      {/* Unmatched Punches Section */}
      <GlassCard padding="none">
        <CardHeader
          className="p-5"
          title="Unmatched Punches"
          action={
            <span className="type-label">
              {unmatched.length} {unmatched.length === 1 ? "group" : "groups"} unmatched
            </span>
          }
        />
        {unmatched.length === 0 ? (
          <div className="p-8 text-center">
            <CheckCircle2 className="mx-auto size-8 text-success" />
            <p className="mt-2 text-sm font-semibold text-white">No Unmatched Punches</p>
            <p className="type-label mt-1 text-xs">
              All raw punches from biometric terminals are successfully linked to employees.
            </p>
          </div>
        ) : (
          <DataTable<UnmatchedPunch>
            caption="Unmatched Punches"
            rows={unmatched}
            rowKey={(r) => String(r.id || r.registration_id || r.rams_username)}
            pageSize={10}
            columns={[
              {
                key: "registration_id",
                header: "Registration ID",
                sortValue: (r) => r.registration_id || r.rams_username,
                cell: (r) => (
                  <span className="tabular font-bold text-warning-text">
                    {r.registration_id || r.rams_username}
                  </span>
                ),
              },
              {
                key: "user_name",
                header: "Name on Machine",
                sortValue: (r) => r.user_name || "",
                cell: (r) => (
                  <span className="font-semibold text-white">
                    {r.user_name || <span className="text-muted">—</span>}
                  </span>
                ),
              },
              {
                key: "department",
                header: "Department",
                sortValue: (r) => r.department || "",
                cell: (r) => (
                  <span className="text-xs text-body">
                    {r.department || <span className="text-muted">—</span>}
                  </span>
                ),
              },
              {
                key: "punch_count",
                header: "Punches",
                sortValue: (r) => r.punch_count ?? 1,
                cell: (r) => (
                  <Badge tone="neutral">
                    {r.punch_count ?? 1} {(r.punch_count ?? 1) === 1 ? "punch" : "punches"}
                  </Badge>
                ),
              },
              {
                key: "last_punch",
                header: "Last Punch",
                cell: (r) => (
                  <span className="tabular text-xs text-body">
                    {formatPunchTime(r.last_punch || r.punched_at)}
                  </span>
                ),
              },
              {
                key: "match_action",
                header: "Match & Assign",
                align: "right",
                cell: (r) => {
                  const regId = r.registration_id || r.rams_username;
                  const currentSelection =
                    selectedAssignees[regId] ?? r.suggested_employee?.id ?? "";
                  return (
                    <div className="flex items-center justify-end gap-2">
                      <select
                        aria-label={`Match employee for registration ID ${regId}`}
                        className="h-8 min-w-[190px] rounded-button border border-line-soft bg-navy/80 px-2.5 text-xs text-white focus:outline-none focus:ring-1 focus:ring-sky"
                        value={currentSelection}
                        onChange={(e) =>
                          setSelectedAssignees((prev) => ({
                            ...prev,
                            [regId]: e.target.value,
                          }))
                        }
                      >
                        <option value="">-- Choose employee --</option>
                        {employees.map((emp) => {
                          const isSuggested = r.suggested_employee?.id === emp.id;
                          return (
                            <option key={emp.id} value={emp.id}>
                              {isSuggested ? `(Suggested) ${emp.name}` : emp.name} ({emp.id})
                            </option>
                          );
                        })}
                      </select>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={!currentSelection || linkMutation.isPending}
                        onClick={() => {
                          linkMutation.mutate({
                            employee_id: currentSelection,
                            rams_username: regId,
                          });
                        }}
                      >
                        <UserCheck className="size-4" />
                        Assign
                      </Button>
                    </div>
                  );
                },
              },
            ]}
          />
        )}
      </GlassCard>

      {/* Link Employee Modal */}
      {linkModal && (
        <Dialog open onOpenChange={() => setLinkModal(null)}>
          <DialogContent
            title={`Link Biometric ID · ${linkModal.employeeName}`}
            description="Enter the RAMS registration ID or username configured on the Stellar terminal."
          >
            <div className="flex flex-col gap-4 py-2">
              <div>
                <label className="type-label mb-1.5 block">RAMS Registration / Card ID</label>
                <Input
                  autoFocus
                  placeholder="e.g. 1001 or STL-0428"
                  value={linkModal.ramsUsername}
                  onChange={(e) =>
                    setLinkModal({ ...linkModal, ramsUsername: e.target.value })
                  }
                />
              </div>
            </div>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setLinkModal(null)}>
                Cancel
              </Button>
              <Button
                disabled={!linkModal.ramsUsername.trim() || linkMutation.isPending}
                onClick={() =>
                  linkMutation.mutate({
                    employee_id: linkModal.employeeId,
                    rams_username: linkModal.ramsUsername.trim(),
                  })
                }
              >
                Save & Link
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* Assign Unmatched Punch Modal */}
      {assignPunch && (
        <Dialog open onOpenChange={() => setAssignPunch(null)}>
          <DialogContent
            title={`Assign Punch (${assignPunch.rams_username})`}
            description="Select an employee to link with this RAMS username. All past and future punches for this username will be assigned to them."
          >
            <div className="flex flex-col gap-4 py-2">
              <div>
                <label className="type-label mb-1.5 block">Select Employee</label>
                <select
                  className="flex h-11 w-full rounded-button border border-line-soft bg-navy/80 px-3.5 text-sm text-white focus:outline-none focus:ring-1 focus:ring-sky"
                  value={selectedAssignee}
                  onChange={(e) => setSelectedAssignee(e.target.value)}
                >
                  <option value="">-- Choose employee --</option>
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.name} ({emp.id}) - {emp.department}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setAssignPunch(null)}>
                Cancel
              </Button>
              <Button
                disabled={!selectedAssignee || linkMutation.isPending}
                onClick={() => {
                  linkMutation.mutate({
                    employee_id: selectedAssignee,
                    rams_username: assignPunch.rams_username,
                  });
                  setAssignPunch(null);
                }}
              >
                Assign & Rederive
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
