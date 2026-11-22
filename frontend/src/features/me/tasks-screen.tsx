"use client";

import { formatShortDate } from "@/lib/format";

import { useState } from "react";
import { Sparkles } from "lucide-react";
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

type Editor = { bucket: "today" | "upcoming" } | { task: WorkTask };

export function MyTasksScreen() {
  const [editor, setEditor] = useState<Editor | null>(null);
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
              <p role="alert" className="text-danger-text">
                {action.error.message}
              </p>
            )}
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
                          <h3 className="font-semibold text-white">{task.title}</h3>
                          {task.due < today && <Badge tone="warning">{t("work.overdue")}</Badge>}
                        </div>
                        <p className="type-label mt-2">
                          {task.client} · {formatShortDate(task.due)} · {t(`work.${task.priority}`)}
                        </p>
                        {task.note && <p className="type-body mt-2 whitespace-pre-wrap">{task.note}</p>}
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
                              action.mutate({ kind: "status", id: task.id, status: status as TaskStatus })
                            }
                            options={(["pending", "in_progress", "done", "blocked"] as const).map(
                              (status) => ({
                                value: status,
                                label: t(`status.task.${status}`),
                              }),
                            )}
                          />
                          <Button variant="secondary" size="sm" onClick={() => setEditor({ task })}>
                            {t("phase8.tasks.changeDate")}
                          </Button>
                        </div>
                      </div>
                    ))}
                    {!sections[bucket].length && <p className="type-label py-4">{t("me.tasks.empty")}</p>}
                  </div>
                </GlassCard>
              ))}
            </div>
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
            <Dialog
              open={editor !== null}
              onOpenChange={(open) => {
                if (!open) setEditor(null);
              }}
            >
              {editor && <TaskEditor editor={editor} close={() => setEditor(null)} />}
            </Dialog>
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
            <Button type="submit" disabled={action.isPending}>
              {t("phase8.tasks.save")}
            </Button>
          </DialogFooter>
        </form>
      ) : (
        <form
          noValidate
          className="space-y-4"
          onSubmit={form.handleSubmit((input) =>
            action.mutate({ kind: "create", input }, { onSuccess: close }),
          )}
        >
          <div className="flex items-center justify-between rounded-card border border-sky/30 bg-sky/10 px-3 py-2 text-xs">
            <div className="flex items-center gap-2">
              <Sparkles className="size-4 text-sky-400" />
              <span className="font-medium text-sky-200">Iris Task Assistant</span>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="h-7 text-xs"
              disabled={optimizing}
              onClick={handleOptimize}
            >
              {optimizing ? "Analyzing with Iris..." : "✨ Optimize with Iris"}
            </Button>
          </div>
          {aiSuggestion && (
            <p className="rounded-card border border-sky/40 bg-sky/5 p-2.5 text-xs text-sky-300">
              💡 {aiSuggestion}
            </p>
          )}
          {(["title", "client"] as const).map((name) => (
            <Field
              key={name}
              htmlFor={`own-task-${name}`}
              label={t(name === "title" ? "work.title" : "work.client")}
              required={name === "title"}
              error={form.formState.errors[name]?.message}
            >
              <Input id={`own-task-${name}`} {...form.register(name)} />
            </Field>
          ))}
          <Field
            htmlFor="own-task-note"
            label={t("phase8.tasks.note")}
            error={form.formState.errors.note?.message}
          >
            <Textarea id="own-task-note" {...form.register("note")} />
          </Field>
          <Field htmlFor="own-task-priority" label={t("work.priority")}>
            <Controller
              control={form.control}
              name="priority"
              render={({ field }) => (
                <Select
                  id="own-task-priority"
                  value={field.value}
                  onChange={field.onChange}
                  options={(["low", "medium", "high"] as const).map((value) => ({
                    value,
                    label: t(`work.${value}`),
                  }))}
                />
              )}
            />
          </Field>
          {"bucket" in editor && editor.bucket === "upcoming" && (
            <Field
              htmlFor="own-task-due"
              label={t("work.due")}
              required
              error={form.formState.errors.due?.message}
            >
              <Controller
                control={form.control}
                name="due"
                render={({ field }) => (
                  <DatePicker
                    id="own-task-due"
                    min={isMockMode ? "2026-11-10" : todayDate()}
                    value={field.value ?? ""}
                    onChange={field.onChange}
                  />
                )}
              />
            </Field>
          )}
          {action.error && (
            <p role="alert" className="text-danger-text">
              {action.error.message}
            </p>
          )}
          <DialogFooter>
            <Button variant="secondary" onClick={close}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={action.isPending}>
              {t("work.addTask")}
            </Button>
          </DialogFooter>
        </form>
      )}
    </DialogContent>
  );
}
