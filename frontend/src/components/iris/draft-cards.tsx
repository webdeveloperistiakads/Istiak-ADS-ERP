"use client";

import * as React from "react";
import Link from "next/link";
import { Check, CheckCheck, Loader2, Sparkles, Trash2, X } from "lucide-react";
import { DatePicker } from "@/components/surface/date-picker";
import { Select } from "@/components/surface/select";
import { TimePicker } from "@/components/surface/time-picker";
import { api } from "@/lib/api/client";
import { irisClient } from "@/lib/iris/client";
import type {
  IrisDraftAssignee,
  IrisTaskDraftBatchPayload,
  IrisUnresolvedMention,
} from "@/lib/iris/types";
import { cn } from "@/lib/utils";
import type { Employee, UserRole } from "@/types";

function formatMinutes(minutes: number): string {
  if (minutes <= 0) return "0m";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
}

interface DraftCardState {
  index: number;
  mode: "improved" | "original";
  title: string;
  description: string;
  hours: number;
  minutes: number;
  priority: "low" | "medium" | "high";
  assignees: IrisDraftAssignee[];
  unresolvedMentions: IrisUnresolvedMention[];
  status: "open" | "confirmed" | "discarded";
  createdTaskId?: string;
  originalText?: string;
  improvedTitle: string;
  improvedDescription: string;
  estimateReason?: string;
  priorityReason?: string;
  /** "YYYY-MM-DDTHH:MM" in business time (Asia/Dhaka), the value of a datetime-local input. */
  dueLocal: string;
  deadlineSource: "stated" | "suggested" | "none" | "edited";
  deadlineNote?: string;
  selected: boolean;
}

export function DraftCards({
  payload,
  role,
}: {
  payload: IrisTaskDraftBatchPayload;
  role: UserRole;
}) {
  const [drafts, setDrafts] = React.useState<DraftCardState[]>(() =>
    (payload.drafts || []).map((d) => {
      const totalMinutes = Math.max(15, d.estimatedMinutes || 60);
      return {
        index: d.index,
        mode: "improved",
        title: d.improvedTitle || d.originalText || "Untitled task",
        description: d.improvedDescription || d.originalText || "",
        hours: Math.floor(totalMinutes / 60),
        minutes: totalMinutes % 60,
        priority: d.priority || "medium",
        assignees: d.assignees ? [...d.assignees] : [],
        unresolvedMentions: d.unresolvedMentions ? [...d.unresolvedMentions] : [],
        status: d.status || "open",
        createdTaskId: d.createdTaskId,
        originalText: d.originalText,
        improvedTitle: d.improvedTitle,
        improvedDescription: d.improvedDescription,
        estimateReason: d.estimateReason,
        priorityReason: d.priorityReason,
        // The server sends an ISO time already in Asia/Dhaka, so the first 16 chars are local.
        dueLocal: d.dueAt ? d.dueAt.slice(0, 16) : "",
        deadlineSource: d.deadlineSource ?? "none",
        deadlineNote: d.deadlineNote,
        selected: false,
      };
    }),
  );

  const [availableEmployees, setAvailableEmployees] = React.useState<Employee[]>([]);
  const [busyIndices, setBusyIndices] = React.useState<Set<number>>(new Set());
  const [confirmingAll, setConfirmingAll] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  // Synchronous guard so a fast double-click can never send the same approval twice.
  const inFlight = React.useRef<Set<number>>(new Set());

  React.useEffect(() => {
    if (role === "admin") {
      void api.employees
        .list()
        .then(setAvailableEmployees)
        .catch(() => setAvailableEmployees([]));
    }
  }, [role]);

  const updateDraft = (index: number, patch: Partial<DraftCardState>) => {
    setDrafts((prev) => prev.map((d) => (d.index === index ? { ...d, ...patch } : d)));
  };

  const handleModeChange = (index: number, mode: "improved" | "original") => {
    setDrafts((prev) =>
      prev.map((d) => {
        if (d.index !== index) return d;
        const newTitle =
          mode === "improved"
            ? d.improvedTitle || d.title
            : d.originalText || d.title;
        const newDesc =
          mode === "improved"
            ? d.improvedDescription || d.description
            : d.originalText || d.description;
        return {
          ...d,
          mode,
          title: newTitle,
          description: newDesc,
        };
      }),
    );
  };

  const toInput = (d: DraftCardState) => ({
    index: d.index,
    title: d.title.trim() || "Untitled task",
    description: d.description.trim(),
    estimatedMinutes: Math.max(15, d.hours * 60 + d.minutes),
    priority: d.priority,
    assigneeIds: d.assignees.map((a) => a.id),
    // Sent without an offset: the server reads it as business time (Asia/Dhaka).
    dueAt: d.dueLocal || null,
  });

  const handleConfirmSingle = async (draft: DraftCardState) => {
    if (!irisClient.confirmTaskDrafts || inFlight.current.has(draft.index)) return;
    inFlight.current.add(draft.index);
    setBusyIndices((prev) => new Set(prev).add(draft.index));
    setError(null);
    try {
      const res = (await irisClient.confirmTaskDrafts({
        batchId: payload.draftBatchId,
        drafts: [toInput(draft)],
      })) as { createdTasks?: Array<{ id?: string }>; tasks?: Array<{ id?: string }> };
      const created = res.createdTasks ?? res.tasks ?? [];
      updateDraft(draft.index, {
        status: "confirmed",
        createdTaskId: created[0]?.id,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to confirm task.";
      setError(msg);
    } finally {
      inFlight.current.delete(draft.index);
      setBusyIndices((prev) => {
        const next = new Set(prev);
        next.delete(draft.index);
        return next;
      });
    }
  };

  const handleDiscardSingle = async (draft: DraftCardState) => {
    if (!irisClient.discardTaskDrafts) return;
    setBusyIndices((prev) => new Set(prev).add(draft.index));
    setError(null);
    try {
      await irisClient.discardTaskDrafts({
        batchId: payload.draftBatchId,
        index: draft.index,
      });
      updateDraft(draft.index, { status: "discarded" });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to discard draft.";
      setError(msg);
    } finally {
      setBusyIndices((prev) => {
        const next = new Set(prev);
        next.delete(draft.index);
        return next;
      });
    }
  };

  const handleConfirmSelected = async () => {
    if (!irisClient.confirmTaskDrafts || confirmingAll) return;
    const chosen = drafts.filter((d) => d.status === "open" && d.selected);
    if (chosen.length === 0) return;

    setConfirmingAll(true);
    setError(null);
    try {
      await irisClient.confirmTaskDrafts({
        batchId: payload.draftBatchId,
        drafts: chosen.map(toInput),
      });
      const done = new Set(chosen.map((d) => d.index));
      setDrafts((prev) =>
        prev.map((d) => (done.has(d.index) ? { ...d, status: "confirmed", selected: false } : d)),
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to approve the selected tasks.";
      setError(msg);
    } finally {
      setConfirmingAll(false);
    }
  };

  const openCount = drafts.filter((d) => d.status === "open").length;
  const selectedDrafts = drafts.filter((d) => d.status === "open" && d.selected);
  const selectedNotReady = selectedDrafts.some(
    (d) => d.assignees.length === 0 || d.unresolvedMentions.length > 0,
  );

  return (
    <div className="space-y-4">
      {payload.message && (
        <p className="text-xs font-medium text-white/90">{payload.message}</p>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger-text"
        >
          {error}
        </div>
      )}

      {drafts.map((draft, idx) => {
        if (draft.status === "confirmed") {
          const assigneeNames =
            draft.assignees.length > 0
              ? draft.assignees.map((a) => a.name).join(", ")
              : "You";
          const dur = formatMinutes(draft.hours * 60 + draft.minutes);
          return (
            <div
              key={draft.index}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-success/30 bg-success/10 px-4 py-3 text-xs text-success-text"
            >
              <div className="flex items-center gap-2">
                <Check className="size-4 shrink-0" />
                <span>
                  <strong>Task created</strong> · Assigned to {assigneeNames} · Estimated {dur}
                </span>
              </div>
              <Link
                href={role === "admin" ? "/admin/tasks" : "/me/tasks"}
                className="font-medium underline hover:text-white"
              >
                View task →
              </Link>
            </div>
          );
        }

        if (draft.status === "discarded") {
          return (
            <div
              key={draft.index}
              className="rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-xs text-muted"
            >
              Draft #{draft.index + 1} discarded
            </div>
          );
        }

        const isBusy = busyIndices.has(draft.index) || confirmingAll;
        const hasUnresolved = draft.unresolvedMentions.length > 0;
        const missingAssignee = role === "admin" && draft.assignees.length === 0;
        const canConfirm = !isBusy && !hasUnresolved && !missingAssignee;

        return (
          <div
            key={draft.index}
            style={{ animationDelay: `${Math.min(idx, 6) * 45}ms` }}
            className="animate-iris-msg rounded-xl border border-white/15 bg-white/[0.04] p-4 shadow-lg backdrop-blur-sm transition-colors"
          >
            {/* Header / Mode Switcher */}
            <div className="mb-3 flex items-center justify-between gap-2 border-b border-white/10 pb-2.5">
              <div className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-navy/80 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => handleModeChange(draft.index, "improved")}
                  className={cn(
                    "flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition-colors",
                    draft.mode === "improved"
                      ? "bg-sky text-navy font-semibold shadow-xs"
                      : "text-muted hover:text-white",
                  )}
                >
                  <Sparkles className="size-3" />
                  Improved (AI)
                </button>
                <button
                  type="button"
                  onClick={() => handleModeChange(draft.index, "original")}
                  className={cn(
                    "rounded-md px-2.5 py-1 font-medium transition-colors",
                    draft.mode === "original"
                      ? "bg-white/20 text-white font-semibold"
                      : "text-muted hover:text-white",
                  )}
                >
                  Original
                </button>
              </div>

              <div className="flex items-center gap-3">
                {openCount >= 2 && (
                  <label className="flex items-center gap-1.5 text-[11px] text-muted">
                    <input
                      type="checkbox"
                      checked={draft.selected}
                      disabled={isBusy}
                      onChange={(e) => updateDraft(draft.index, { selected: e.target.checked })}
                    />
                    Select
                  </label>
                )}
                <span className="text-[10px] text-muted font-mono uppercase tracking-wider">
                  Draft #{draft.index + 1}
                </span>
              </div>
            </div>

            {/* Title & Description inputs */}
            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-muted">Title</label>
                <input
                  type="text"
                  value={draft.title}
                  disabled={isBusy}
                  maxLength={120}
                  onChange={(e) => updateDraft(draft.index, { title: e.target.value })}
                  className="w-full rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-sm font-medium text-white placeholder-white/30 focus:border-sky/40 focus:outline-none focus:ring-1 focus:ring-sky/40"
                  placeholder="Task title"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-muted">
                  Description
                </label>
                <textarea
                  rows={2}
                  value={draft.description}
                  disabled={isBusy}
                  maxLength={500}
                  onChange={(e) => updateDraft(draft.index, { description: e.target.value })}
                  className="w-full rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-white/90 placeholder-white/30 focus:border-sky/40 focus:outline-none focus:ring-1 focus:ring-sky/40"
                  placeholder="Add details (optional)"
                />
              </div>

              {/* Duration and Priority Row */}
              <div className="flex flex-wrap items-center gap-4 pt-1">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-muted">
                    Estimated Time
                  </label>
                  <div className="flex items-center gap-1.5 text-xs text-white">
                    <input
                      type="number"
                      min={0}
                      max={80}
                      value={draft.hours}
                      disabled={isBusy}
                      onChange={(e) =>
                        updateDraft(draft.index, {
                          hours: Math.max(0, parseInt(e.target.value, 10) || 0),
                        })
                      }
                      className="w-14 rounded-lg border border-white/15 bg-white/5 px-2 py-1 text-center font-mono focus:border-sky/40 focus:outline-none"
                    />
                    <span className="text-muted">h</span>
                    <input
                      type="number"
                      min={0}
                      max={55}
                      step={5}
                      value={draft.minutes}
                      disabled={isBusy}
                      onChange={(e) =>
                        updateDraft(draft.index, {
                          minutes: Math.max(0, Math.min(59, parseInt(e.target.value, 10) || 0)),
                        })
                      }
                      className="w-14 rounded-lg border border-white/15 bg-white/5 px-2 py-1 text-center font-mono focus:border-sky/40 focus:outline-none"
                    />
                    <span className="text-muted">m</span>
                  </div>
                  {draft.estimateReason && (
                    <p className="mt-1 text-[10px] text-muted/80">{draft.estimateReason}</p>
                  )}
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-muted">Priority</label>
                  <Select
                    aria-label="Priority"
                    value={draft.priority}
                    disabled={isBusy}
                    onChange={(val) =>
                      updateDraft(draft.index, {
                        priority: val as "low" | "medium" | "high",
                      })
                    }
                    className="h-8 w-28 text-xs"
                    options={[
                      { value: "low", label: "Low" },
                      { value: "medium", label: "Medium" },
                      { value: "high", label: "High" },
                    ]}
                  />
                  {draft.priorityReason && (
                    <p className="mt-1 max-w-[16rem] text-[10px] text-muted/80">
                      Why: {draft.priorityReason}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor={`draft-due-${draft.index}`}
                    className="mb-1 block text-[11px] font-medium text-muted"
                  >
                    Deadline (Dhaka time)
                  </label>
                  <div className="flex items-center gap-1.5">
                    <DatePicker
                      id={`draft-due-${draft.index}`}
                      aria-label="Deadline date"
                      value={draft.dueLocal.slice(0, 10)}
                      disabled={isBusy}
                      onChange={(day) =>
                        updateDraft(draft.index, {
                          dueLocal: day ? `${day}T${draft.dueLocal.slice(11, 16) || "18:00"}` : "",
                          deadlineSource: "edited",
                        })
                      }
                    />
                    <TimePicker
                      id={`draft-due-time-${draft.index}`}
                      value={draft.dueLocal.slice(11, 16)}
                      onChange={(time) =>
                        draft.dueLocal &&
                        updateDraft(draft.index, {
                          dueLocal: `${draft.dueLocal.slice(0, 10)}T${time}`,
                          deadlineSource: "edited",
                        })
                      }
                    />
                  </div>
                  <p className="mt-1 text-[10px] text-muted/80">
                    {draft.deadlineSource === "stated" && "From your message"}
                    {draft.deadlineSource === "suggested" && "Suggested by Istiak AI. Change it if needed."}
                    {draft.deadlineSource === "edited" && "Set by you"}
                    {draft.deadlineSource === "none" && "No deadline. Pick one if needed."}
                    {draft.deadlineNote ? ` ${draft.deadlineNote}` : ""}
                  </p>
                </div>
              </div>

              {/* Assignee section */}
              <div className="border-t border-white/10 pt-2.5">
                <label className="mb-1.5 block text-[11px] font-medium text-muted">Assignee</label>
                {role === "employee" ? (
                  <div className="flex items-center gap-1.5 text-xs text-white/90">
                    <span className="text-muted">Assigned to:</span>
                    <span className="rounded-full border border-sky/30 bg-sky/15 px-2.5 py-0.5 font-medium text-sky-text">
                      You
                    </span>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {draft.assignees.map((assignee) => (
                        <span
                          key={assignee.id}
                          className="inline-flex items-center gap-1 rounded-full border border-sky/30 bg-sky/15 px-2.5 py-0.5 text-xs font-medium text-sky-text"
                        >
                          {assignee.name}
                          {assignee.code ? ` (${assignee.code})` : ""}
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              updateDraft(draft.index, {
                                assignees: draft.assignees.filter((a) => a.id !== assignee.id),
                              })
                            }
                            className="ml-0.5 rounded-full p-0.5 text-white/60 hover:bg-white/20 hover:text-white"
                          >
                            <X className="size-3" />
                          </button>
                        </span>
                      ))}

                      {/* Dropdown to add assignee */}
                      {availableEmployees.length > 0 && (
                        <div className="relative inline-block w-40">
                          <Select
                            aria-label="Add assignee"
                            disabled={isBusy}
                            value=""
                            placeholder="+ Add employee"
                            onChange={(empId) => {
                              if (!empId) return;
                              const selected = availableEmployees.find((emp) => emp.id === empId);
                              if (selected && !draft.assignees.some((a) => String(a.id) === String(selected.id))) {
                                updateDraft(draft.index, {
                                  assignees: [
                                    ...draft.assignees,
                                    {
                                      id: selected.id,
                                      name: selected.fullName,
                                      code: selected.id,
                                    },
                                  ],
                                });
                              }
                            }}
                            className="h-7 text-xs"
                            options={availableEmployees
                              .filter(
                                (emp) =>
                                  !draft.assignees.some(
                                    (a) => String(a.id) === String(emp.id) || a.code === emp.id,
                                  ),
                              )
                              .map((emp) => ({
                                value: emp.id,
                                label: `${emp.fullName} (${emp.id})`,
                              }))}
                          />
                        </div>
                      )}
                    </div>

                    {/* Unresolved Mentions / Candidates Picker */}
                    {draft.unresolvedMentions.map((mention, mIdx) => (
                      <div
                        key={mIdx}
                        className="rounded-lg border border-warning/30 bg-warning/10 p-2 text-xs text-warning-text"
                      >
                        <p className="mb-1.5 font-medium">
                          Who did you mean by &quot;{mention.text}&quot;?
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {mention.candidates.map((cand) => (
                            <button
                              key={cand.id}
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                const newAssignees = draft.assignees.some((a) => a.id === cand.id)
                                  ? draft.assignees
                                  : [...draft.assignees, cand];
                                const remainingMentions = draft.unresolvedMentions.filter(
                                  (_, idx) => idx !== mIdx,
                                );
                                updateDraft(draft.index, {
                                  assignees: newAssignees,
                                  unresolvedMentions: remainingMentions,
                                });
                              }}
                              className="rounded-full border border-warning/40 bg-warning/20 px-2.5 py-0.5 text-xs text-warning-text hover:bg-warning/30 hover:text-white"
                            >
                              + {cand.name} {cand.code ? `(${cand.code})` : ""}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}

                    {missingAssignee && draft.unresolvedMentions.length === 0 && (
                      <p className="text-[11px] text-danger-text">
                        Please select an assignee for this task.
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-end gap-2 border-t border-white/10 pt-3">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleDiscardSingle(draft)}
                  className="flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs text-muted hover:bg-white/5 hover:text-white"
                >
                  <Trash2 className="size-3.5" />
                  Discard
                </button>
                <button
                  type="button"
                  disabled={!canConfirm}
                  onClick={() => void handleConfirmSingle(draft)}
                  className="flex items-center gap-1.5 rounded-lg border border-sky/40 bg-sky/20 px-3.5 py-1.5 text-xs font-medium text-sky-text hover:bg-sky/30 disabled:opacity-40"
                >
                  {isBusy ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Check className="size-3.5" />
                  )}
                  Approve
                </button>
              </div>
            </div>
          </div>
        );
      })}

      {/* Approve only the drafts the admin ticked */}
      {openCount >= 2 && (
        <div className="flex flex-col items-end gap-1 pt-2">
          <button
            type="button"
            disabled={confirmingAll || selectedDrafts.length === 0 || selectedNotReady}
            onClick={() => void handleConfirmSelected()}
            className="flex items-center gap-2 rounded-xl border border-sky bg-sky px-4 py-2 text-xs font-semibold text-navy shadow-md transition-all hover:brightness-110 disabled:opacity-50"
          >
            {confirmingAll ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <CheckCheck className="size-4" />
            )}
            Approve selected ({selectedDrafts.length})
          </button>
          {selectedNotReady && (
            <p className="text-[11px] text-danger-text">
              Choose an assignee for every selected draft first.
            </p>
          )}
        </div>
      )}

      {/* Refused items notification */}
      {payload.refused && payload.refused.length > 0 && (
        <div className="rounded-xl border border-warning/30 bg-warning/10 p-3 text-xs text-warning-text space-y-1">
          {payload.refused.map((ref, idx) => (
            <div key={idx} className="flex items-start gap-1.5">
              <span className="font-bold">⚠️</span>
              <span>
                {ref.text ? <strong>&quot;{ref.text}&quot;: </strong> : null}
                {ref.reason}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
