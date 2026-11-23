"use client";

import { formatShortDate } from "@/lib/format";
import * as React from "react";
import { useState } from "react";
import { Play, Sparkles, XCircle } from "lucide-react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { PageHeader } from "@/components/shell/app-shell";
import { GlassCard, CardHeader } from "@/components/surface/glass-card";
import { Badge } from "@/components/surface/badge";
import { Field } from "@/components/surface/field";
import { DatePicker } from "@/components/surface/date-picker";
import { Select } from "@/components/surface/select";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { ownTaskSections } from "@/lib/logic/tasks";
import { ownTaskSchema } from "@/lib/schemas/tasks";
import { useTaskAction } from "@/lib/hooks/use-tasks";
import { todayDate } from "@/lib/clock";
import { isMockMode } from "@/lib/api/mode";
import { t } from "@/lib/i18n";
import { optimizeTaskWithIris } from "@/lib/api/assistant";
import type { TaskInput } from "@/lib/api/phase8-types";
import type { WorkTask } from "@/lib/api/work-types";
import type { TaskStatus } from "@/types";
import { MyBoundary } from "./shared";
import { DeclineDialog } from "./decline-dialog";

type Editor = { bucket: "today" | "upcoming" } | { task: WorkTask };

function TaskCountdown({ dueAt, overdue }: { dueAt?: string | null; overdue?: boolean }) {
  const [now, setNow] = useState(() => Date.now());

  React.useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  if (!dueAt) return null;

  const target = new Date(dueAt).getTime();
  const diffMs = target - now;

  if (diffMs <= 0 || overdue) {
    const pastMinutes = Math.floor(Math.abs(diffMs) / (60 * 1000));
    const h = Math.floor(pastMinutes / 60);
    const m = pastMinutes % 60;
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-danger/40 bg-danger/15 px-2 py-0.5 text-xs font-semibold text-danger-text">
        Overdue {h > 0 ? `${h}h ` : ""}{m}m
      </span>
    );
  }

  const remainingMinutes = Math.floor(diffMs / (60 * 1000));
  const h = Math.floor(remainingMinutes / 60);
  const m = remainingMinutes % 60;
  return (
    <span className="inline-flex items-center gap-1 rounded-md border border-warning/40 bg-warning/15 px-2 py-0.5 text-xs font-semibold text-warning-text">
      ⏱ {h > 0 ? `${h}h ` : ""}{m}m left
    </span>
  );
}

export function MyTasksScreen() {
  const [editor, setEditor] = useState<Editor | null>(null);
  const [decliningTask, setDecliningTask] = useState<WorkTask | null>(null);
  const action = useTaskAction();

  return (
    <MyBoundary>
      {(data) => {
        const today = isMockMode ? "2026-11-10" : todayDate();
        const sections = ownTaskSections(data.tasks, today);

        return (
          <>
            <PageHeader
              breadcrumb={t("nav.me")}
              title={t("me.tasks.title")}
              subtitle={t("phase8.tasks.selfOwned")}
            />
            {action.error && (
              <p role="alert" className="text-danger-text mb-4">
                {action.error.message}
              </p>
            )}

            {/* Waiting for Activation Section (D3: Assigned tasks needing activation) */}
            {sections.pendingActivation.length > 0 && (
              <div className="mb-6">
                <GlassCard className="border-violet/30 bg-violet/[0.04]">
                  <CardHeader
                    title={`Waiting for activation (${sections.pendingActivation.length})`}
                  />
                  <div className="flex flex-col gap-4">
                    {sections.pendingActivation.map((task) => (
                      <div
                        key={task.id}
                        className="rounded-card border border-violet/25 bg-white/[0.03] p-4 transition-all"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <h3 className="font-semibold text-white">{task.title}</h3>
                            {task.source === "iris" && (
                              <Badge tone="violet" className="gap-1">
                                <Sparkles className="size-3" /> via Iris
                              </Badge>
                            )}
                          </div>
                          <Badge tone="violet">Waiting for activation</Badge>
                        </div>

                        <p className="type-label mt-2">
                          Estimated: {task.estimatedLabel || `${task.estimatedMinutes ?? 60}m`} · Assigned by {task.assignedBy || "Admin"} · {t(`work.${task.priority}`)}
                        </p>

                        {task.estimateReason && (
                          <p className="mt-1 text-xs text-muted/80">{task.estimateReason}</p>
                        )}
                        {task.note && (
                          <p className="type-body mt-2 whitespace-pre-wrap">{task.note}</p>
                        )}

                        <div className="mt-4 flex flex-wrap items-center gap-3">
                          <Button
                            size="sm"
                            disabled={action.isPending}
                            onClick={() => action.mutate({ kind: "start", id: task.id })}
                            className="bg-sky text-navy hover:bg-sky/90 font-semibold"
                          >
                            <Play className="size-3.5 fill-current mr-1" />
                            Start Working
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={action.isPending}
                            onClick={() => setDecliningTask(task)}
                            className="text-danger-text hover:border-danger/40"
                          >
                            <XCircle className="size-3.5 mr-1" />
                            Decline
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </GlassCard>
              </div>
            )}

            {/* Not Started Section (D3: Self-created tasks before start) */}
            {sections.notStarted.length > 0 && (
              <div className="mb-6">
                <GlassCard>
                  <CardHeader title={`Not started (${sections.notStarted.length})`} />
                  <div className="flex flex-col gap-4">
                    {sections.notStarted.map((task) => (
                      <div
                        key={task.id}
                        className="rounded-card border border-line-soft bg-white/[0.02] p-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <h3 className="font-semibold text-white">{task.title}</h3>
                            {task.source === "iris" && (
                              <Badge tone="violet" className="gap-1">
                                <Sparkles className="size-3" /> via Iris
                              </Badge>
                            )}
                          </div>
                          <Badge tone="neutral">Not started</Badge>
                        </div>

                        <p className="type-label mt-2">
                          Estimated: {task.estimatedLabel || `${task.estimatedMinutes ?? 60}m`} · {t(`work.${task.priority}`)}
                        </p>

                        {task.note && (
                          <p className="type-body mt-2 whitespace-pre-wrap">{task.note}</p>
                        )}

                        <div className="mt-4 flex flex-wrap items-center gap-3">
                          <Button
                            size="sm"
                            disabled={action.isPending}
                            onClick={() => action.mutate({ kind: "start", id: task.id })}
                            className="bg-sky text-navy hover:bg-sky/90 font-semibold"
                          >
                            <Play className="size-3.5 fill-current mr-1" />
                            Start Working
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </GlassCard>
              </div>
            )}

            {/* Standard Today & Upcoming Grid */}
            <div className="grid items-start gap-6 xl:grid-cols-2">
              {(["today", "upcoming"] as const).map((bucket) => (
                <GlassCard key={bucket} className="min-w-0">
                  <CardHeader title={t(`phase8.tasks.${bucket}`)} />
                  <Button className="mb-4" onClick={() => setEditor({ bucket })}>
                    {t(bucket === "today" ? "phase8.tasks.addToday" : "phase8.tasks.addUpcoming")}
                  </Button>
                  <div className="flex flex-col gap-4">
                    {sections[bucket].map((task) => (
                      <div key={task.id} className="rounded-card border border-line-soft p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <h3 className="font-semibold text-white">{task.title}</h3>
                            {task.source === "iris" && (
                              <Badge tone="violet" className="gap-1">
                                <Sparkles className="size-3" /> via Iris
                              </Badge>
                            )}
                          </div>

                          {task.status === "in_progress" && (
                            <TaskCountdown
                              dueAt={task.dueAt}
                              overdue={Boolean(task.overdue || (task.due && task.due < today))}
                            />
                          )}
                          {task.status !== "in_progress" && task.due && task.due < today && (
                            <Badge tone="warning">{t("work.overdue")}</Badge>
                          )}
                        </div>

                        <p className="type-label mt-2">
                          {task.client ? `${task.client} · ` : ""}
                          {task.due ? formatShortDate(task.due) : ""}
                          {task.estimatedLabel ? ` · Est: ${task.estimatedLabel}` : ""}
                          {` · `}
                          {t(`work.${task.priority}`)}
                          {task.assignedBy ? ` · Assigned by ${task.assignedBy}` : ""}
                        </p>

                        {task.note && (
                          <p className="type-body mt-2 whitespace-pre-wrap">{task.note}</p>
                        )}
                        {task.legacyAssignedBy && (
                          <p className="type-label mt-2 text-xs">
                            {t("phase8.tasks.legacy", { name: task.legacyAssignedBy })}
                          </p>
                        )}

                        <div className="mt-4 flex flex-wrap items-center gap-3">
                          <Select
                            aria-label={`${t("work.status")} · ${task.title}`}
                            value={task.status}
                            disabled={action.isPending}
                            onChange={(status) =>
                              action.mutate({
                                kind: "status",
                                id: task.id,
                                status: status as TaskStatus,
                              })
                            }
                            options={(["pending", "in_progress", "done", "blocked"] as const).map(
                              (status) => ({
                                value: status,
                                label: t(`status.task.${status}`),
                              }),
                            )}
                          />
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => setEditor({ task })}
                          >
                            {t("phase8.tasks.changeDate")}
                          </Button>
                          {/* Decline button for assigned tasks while in progress */}
                          {!task.isSelfCreated && task.assignedBy && (
                            <Button
                              variant="secondary"
                              size="sm"
                              disabled={action.isPending}
                              onClick={() => setDecliningTask(task)}
                              className="text-danger-text hover:border-danger/40"
                            >
                              Decline
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                    {!sections[bucket].length && (
                      <p className="type-label py-4">{t("me.tasks.empty")}</p>
                    )}
                  </div>
                </GlassCard>
              ))}
            </div>

            {/* Declined Tasks Section */}
            {sections.declined.length > 0 && (
              <div className="mt-6">
                <GlassCard className="border-danger/20 bg-danger/[0.02]">
                  <CardHeader title={`Declined Tasks (${sections.declined.length})`} />
                  <div className="flex flex-col gap-3">
                    {sections.declined.map((task) => (
                      <div
                        key={task.id}
                        className="rounded-card border border-danger/20 bg-white/[0.02] p-4 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-white">{task.title}</span>
                          <Badge tone="danger">Declined</Badge>
                        </div>
                        <p className="text-muted mt-1">
                          {task.declinedAt ? `Declined on ${formatShortDate(task.declinedAt)}` : ""}
                          {task.declinedBy ? ` by ${task.declinedBy}` : ""}
                          {task.faceToFaceConfirmed ? " · Face-to-face discussed" : ""}
                        </p>
                        {task.declineReason && (
                          <p className="mt-2 text-white/80 italic bg-white/5 rounded-md p-2">
                            &ldquo;{task.declineReason}&rdquo;
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </GlassCard>
              </div>
            )}

            {/* Done History Card */}
            <div className="mt-6">
              <GlassCard>
                <CardHeader title={t("phase8.tasks.doneHistory")} />
                <ul className="space-y-3">
                  {sections.done.map((task) => (
                    <li key={task.id} className="type-body">
                      <span className="font-semibold text-white">{task.title}</span> ·{" "}
                      {formatShortDate(task.completed ?? task.due)}
                    </li>
                  ))}
                </ul>
              </GlassCard>
            </div>

            {/* Task Editor Dialog */}
            <Dialog
              open={editor !== null}
              onOpenChange={(open) => {
                if (!open) setEditor(null);
              }}
            >
              {editor && <TaskEditor editor={editor} close={() => setEditor(null)} />}
            </Dialog>

            {/* Decline Dialog */}
            <DeclineDialog
              key={decliningTask?.id}
              task={decliningTask}
              onClose={() => setDecliningTask(null)}
              onConfirm={(reason, faceToFaceConfirmed) => {
                if (decliningTask) {
                  action.mutate(
                    {
                      kind: "decline",
                      id: decliningTask.id,
                      reason,
                      faceToFaceConfirmed,
                    },
                    {
                      onSuccess: () => setDecliningTask(null),
                    },
                  );
                }
              }}
              isSubmitting={action.isPending}
            />
          </>
        );
      }}
    </MyBoundary>
  );
}

function TaskEditor({ editor, close }: { editor: Editor; close: () => void }) {
  const action = useTaskAction();
  const task = "task" in editor ? editor.task : undefined;
  const [due, setDue] = useState(task?.due ?? "");
  const [optimizing, setOptimizing] = useState(false);
  const [aiSuggestion, setAiSuggestion] = useState<string | null>(null);

  const form = useForm<TaskInput>({
    resolver: zodResolver(ownTaskSchema),
    defaultValues: {
      title: "",
      client: "",
      note: "",
      priority: "medium",
      bucket: "bucket" in editor ? editor.bucket : "today",
    },
  });

  async function handleOptimize() {
    const currentTitle = form.getValues("title");
    const currentNote = form.getValues("note") ?? "";
    if (!currentTitle.trim() && !currentNote.trim()) return;

    setOptimizing(true);
    try {
      const result = await optimizeTaskWithIris({
        title: currentTitle,
        note: currentNote,
        client: form.getValues("client"),
        priority: form.getValues("priority"),
        bucket: "bucket" in editor ? editor.bucket : "today",
        due: form.getValues("due"),
      });
      form.setValue("title", result.title, { shouldValidate: true });
      if (result.client) form.setValue("client", result.client);
      if (result.note) form.setValue("note", result.note);
      if (result.priority) form.setValue("priority", result.priority);
      if ("bucket" in editor && editor.bucket === "upcoming" && result.recommendedDue) {
        form.setValue("due", result.recommendedDue);
      }
      setAiSuggestion(result.explanation);
    } catch {
      // Gracefully continue
    } finally {
      setOptimizing(false);
    }
  }

  const title = task
    ? t("phase8.tasks.changeDate")
    : t(
        "bucket" in editor && editor.bucket === "today"
          ? "phase8.tasks.addToday"
          : "phase8.tasks.addUpcoming",
      );

  return (
    <DialogContent title={title} description={task?.title}>
      {task ? (
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            action.mutate({ kind: "reschedule", id: task.id, due }, { onSuccess: close });
          }}
        >
          <Field htmlFor="reschedule-due" label={t("work.due")} required>
            <DatePicker
              id="reschedule-due"
              min={isMockMode ? "2026-11-10" : todayDate()}
              value={due}
              onChange={setDue}
            />
          </Field>
          {action.error && (
            <p role="alert" className="text-danger-text">
              {action.error.message}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={close}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={action.isPending || !due}>
              {t("common.apply")}
            </Button>
          </DialogFooter>
        </form>
      ) : (
        <form
          className="space-y-4"
          onSubmit={form.handleSubmit((values) =>
            action.mutate({ kind: "create", input: values }, { onSuccess: close }),
          )}
        >
          <Field htmlFor="create-title" label={t("work.title")} required>
            <Input id="create-title" {...form.register("title")} />
          </Field>

          {aiSuggestion && (
            <div className="rounded-lg border border-sky/30 bg-sky/10 p-3 text-xs text-sky-text">
              <div className="flex items-center gap-1.5 font-medium mb-1">
                <Sparkles className="size-3.5" />
                <span>Iris Optimized</span>
              </div>
              <p className="text-muted">{aiSuggestion}</p>
            </div>
          )}

          <div className="flex justify-end">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={optimizing}
              onClick={() => void handleOptimize()}
              className="text-xs text-sky-text hover:text-white"
            >
              <Sparkles className="size-3 mr-1" />
              {optimizing ? "Optimizing…" : "Improve with Iris"}
            </Button>
          </div>

          <Field htmlFor="create-client" label={t("work.client")}>
            <Input id="create-client" {...form.register("client")} />
          </Field>
          {"bucket" in editor && editor.bucket === "upcoming" && (
            <Controller
              control={form.control}
              name="due"
              render={({ field }) => (
                <Field htmlFor="create-due" label={t("work.due")} required>
                  <DatePicker
                    id="create-due"
                    min={isMockMode ? "2026-11-11" : todayDate()}
                    value={field.value ?? ""}
                    onChange={field.onChange}
                  />
                </Field>
              )}
            />
          )}
          <Controller
            control={form.control}
            name="priority"
            render={({ field }) => (
              <Field htmlFor="create-priority" label={t("work.priority")} required>
                <Select
                  aria-label={t("work.priority")}
                  value={field.value}
                  onChange={field.onChange}
                  options={(["low", "medium", "high"] as const).map((p) => ({
                    value: p,
                    label: t(`work.${p}`),
                  }))}
                />
              </Field>
            )}
          />
          <Field htmlFor="create-note" label={t("phase8.tasks.note")}>
            <Textarea id="create-note" rows={3} {...form.register("note")} />
          </Field>
          {action.error && (
            <p role="alert" className="text-danger-text">
              {action.error.message}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={close}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={action.isPending}>
              {t("common.apply")}
            </Button>
          </DialogFooter>
        </form>
      )}
    </DialogContent>
  );
}
