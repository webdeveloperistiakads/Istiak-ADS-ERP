"use client";
import { useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Pencil, Plus } from "lucide-react";
import { PageHeader } from "@/components/shell/app-shell";
import { GlassCard, CardHeader } from "@/components/surface/glass-card";
import { DataTable } from "@/components/surface/data-table";
import { PointsBadge } from "@/components/surface/badge";
import { Field } from "@/components/surface/field";
import { Select } from "@/components/surface/select";
import { SegmentedControl } from "@/components/surface/segmented-control";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { formatBdt, formatSigned } from "@/lib/format";
import { t } from "@/lib/i18n";
import { formatDisplayDate } from "@/lib/format";
import { todayDate } from "@/lib/clock";
import type { KpiRule } from "@/lib/api/work-types";
import { WorkBoundary, type WorkView } from "./boundary";
import { useWorkCommand } from "./hooks";
import { previewRules } from "./logic";
import { ruleSchema, conditions, events, conditionEvent } from "./schemas";
import { Stepper, CheckField } from "./shared";
const blank: KpiRule = {
  id: "",
  name: "",
  event: "check_in",
  condition: "late_minutes",
  threshold: 10,
  direction: "deduct",
  points: 1,
  departmentIds: [],
  maxPerDay: 1,
  enabled: true,
};

export function RulesScreen() {
  const [filter, setFilter] = useState("all");
  const [selected, setSelected] = useState<KpiRule | null>(null);
  const [preview, setPreview] = useState(false);
  const change = useWorkCommand();
  return (
    <WorkBoundary>
      {(view) => {
        const { data, employees } = view;
        const rule = selected ?? data.rules[0] ?? blank;
        const today = todayDate();
        const result = previewRules(
          data.rules,
          data.events,
          employees,
          undefined,
          undefined,
          view.settings,
          today,
        );
        return (
          <>
            <PageHeader
              breadcrumb={t("work.performance")}
              title={t("nav.kpiRules")}
              subtitle={t("work.rulesIntro")}
              actions={
                <>
                  <Button variant="secondary" onClick={() => setPreview(true)}>
                    {t("work.testRules")}
                  </Button>
                  <Button
                    onClick={() =>
                      setSelected({
                        ...blank,
                      })
                    }
                  >
                    <Plus />
                    {t("work.newRule")}
                  </Button>
                </>
              }
            />
            <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)]">
              <GlassCard padding="none" className="min-w-0">
                <div className="p-5">
                  <CardHeader
                    title={t("work.activeRules")}
                    subtitle={t("work.rulesCount", {
                      count: data.rules.length,
                      on: data.rules.filter((r) => r.enabled).length,
                    })}
                    action={
                      <SegmentedControl
                        size="sm"
                        aria-label={t("work.rule")}
                        value={filter}
                        onChange={setFilter}
                        options={[
                          {
                            value: "all",
                            label: t("people.all"),
                          },
                          {
                            value: "reward",
                            label: t("work.positive"),
                          },
                          {
                            value: "deduct",
                            label: t("work.negative"),
                          },
                        ]}
                      />
                    }
                  />
                </div>
                {change.error && (
                  <p role="alert" className="px-5 text-danger-text">
                    {change.error.message}
                  </p>
                )}
                <DataTable
                  caption={t("nav.kpiRules")}
                  rows={data.rules.filter((r) => filter === "all" || r.direction === filter)}
                  rowKey={(r) => r.id}
                  columns={[
                    {
                      key: "rule",
                      header: t("work.rule"),
                      cell: (r) => (
                        <div className="max-w-44 whitespace-normal py-4">
                          <p className="font-semibold text-white">{r.name}</p>
                          <p className="type-label text-xs">
                            {r.departmentIds.length
                              ? r.departmentIds
                                  .map((id) => view.departments.find((d) => d.id === id)?.name)
                                  .join(", ")
                              : t("work.allDepartments")}
                          </p>
                        </div>
                      ),
                    },
                    {
                      key: "event",
                      header: t("work.linkedEvent"),
                      cell: (r) => t(`work.${r.event}`),
                    },
                    {
                      key: "condition",
                      header: t("work.condition"),
                      cell: (r) => (
                        <p className="max-w-44 whitespace-normal py-4 text-xs">
                          {t(`work.${r.condition}`)} · {r.threshold}
                        </p>
                      ),
                    },
                    {
                      key: "points",
                      header: t("work.count"),
                      cell: (r) => <PointsBadge points={r.points * (r.direction === "reward" ? 1 : -1)} />,
                    },
                    {
                      key: "on",
                      header: t("work.on"),
                      cell: (r) => (
                        <Switch
                          checked={r.enabled}
                          disabled={change.isPending}
                          aria-label={t("work.enabled") + " · " + r.name}
                          onCheckedChange={(enabled) =>
                            change.mutate(
                              {
                                kind: "rule",
                                value: {
                                  ...r,
                                  enabled,
                                },
                              },
                              {
                                onSuccess: () => {
                                  if (selected?.id === r.id)
                                    setSelected({
                                      ...r,
                                      enabled,
                                    });
                                },
                              },
                            )
                          }
                        />
                      ),
                    },
                    {
                      key: "edit",
                      header: t("people.actions"),
                      cell: (r) => (
                        <Button
                          variant="secondary"
                          size="icon-sm"
                          aria-label={t("people.edit", {
                            name: r.name,
                          })}
                          onClick={() =>
                            setSelected({
                              ...r,
                            })
                          }
                        >
                          <Pencil />
                        </Button>
                      ),
                    },
                  ]}
                />
              </GlassCard>
              <RuleBuilder
                key={rule.id + String(rule.enabled)}
                view={view}
                initial={rule}
                onSave={(r) => setSelected(r)}
                onDelete={() =>
                  setSelected({
                    ...blank,
                  })
                }
              />
            </div>
            <Dialog open={preview} onOpenChange={setPreview}>
              <DialogContent
                title={t("work.previewTitle", {
                  from: formatDisplayDate(result.from),
                  to: formatDisplayDate(result.to),
                })}
                description={t("work.rulePreview", {
                  fires: result.fires,
                  people: result.people,
                  points: formatSigned(result.points),
                  salary: formatBdt(result.salary, true),
                })}
              >
                <DataTable
                  caption={t("work.testRules")}
                  rows={data.rules}
                  rowKey={(r) => r.id}
                  columns={[
                    {
                      key: "rule",
                      header: t("work.rule"),
                      cell: (r) => r.name,
                    },
                    {
                      key: "fires",
                      header: t("work.count"),
                      cell: (r) => {
                        const hits = result.rows.filter((row) => row.ruleId === r.id);
                        return (
                          <span>
                            {hits.length} · {formatSigned(hits.reduce((sum, row) => sum + row.points, 0))}
                          </span>
                        );
                      },
                    },
                  ]}
                />
              </DialogContent>
            </Dialog>
          </>
        );
      }}
    </WorkBoundary>
  );
}

function RuleBuilder({
  view,
  initial,
  onSave,
  onDelete,
}: {
  view: WorkView;
  initial: KpiRule;
  onSave: (r: KpiRule) => void;
  onDelete: () => void;
}) {
  const form = useForm<KpiRule>({
    resolver: zodResolver(ruleSchema),
    defaultValues: initial,
  });
  const values = useWatch({
    control: form.control,
  }) as KpiRule;
  const [confirm, setConfirm] = useState(false);
  const save = useWorkCommand();
  const valid = ruleSchema.safeParse(values);
  const result = previewRules(
    valid.success ? [valid.data] : [],
    view.data.events,
    view.employees,
    undefined,
    undefined,
    view.settings,
    todayDate(),
  );
  return (
    <GlassCard className="min-w-0">
      <p className="type-eyebrow">{t("work.builder")}</p>
      <h2 className="type-section mb-5">{initial.name || t("work.newRule")}</h2>
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={form.handleSubmit((value) =>
          save.mutate(
            {
              kind: "rule",
              value,
            },
            {
              onSuccess: (data) => {
                const saved = data.rules.find((r) => r.id === value.id) ?? data.rules.at(-1)!;
                onSave(saved);
              },
            },
          ),
        )}
      >
        <Field
          htmlFor="rule-name"
          label={t("work.ruleName")}
          required
          error={form.formState.errors.name?.message}
        >
          <Input
            id="rule-name"
            {...form.register("name")}
            aria-invalid={Boolean(form.formState.errors.name)}
          />
        </Field>
        <Field
          htmlFor="rule-event"
          label={t("work.linkedEvent")}
          error={form.formState.errors.event?.message}
        >
          <Controller
            control={form.control}
            name="event"
            render={({ field }) => (
              <Select
                id="rule-event"
                value={field.value}
                onChange={(v) => {
                  field.onChange(v);
                  form.setValue(
                    "condition",
                    conditions.find((c) => conditionEvent[c] === v)!,
                  );
                }}
                options={events.map((event) => ({
                  value: event,
                  label: t(`work.${event}`),
                }))}
              />
            )}
          />
        </Field>
        <Field
          htmlFor="rule-condition"
          label={t("work.condition")}
          error={form.formState.errors.condition?.message}
        >
          <Controller
            control={form.control}
            name="condition"
            render={({ field }) => (
              <div
                id="rule-condition"
                role="group"
                aria-label={t("work.condition")}
                className="well flex flex-wrap gap-2 p-3"
              >
                {conditions
                  .filter((condition) => conditionEvent[condition] === values.event)
                  .map((condition) => (
                    <Button
                      key={condition}
                      type="button"
                      size="sm"
                      variant={field.value === condition ? "primary" : "secondary"}
                      className="h-auto min-h-11 whitespace-normal rounded-full px-4 py-2 text-left"
                      aria-pressed={field.value === condition}
                      onClick={() => field.onChange(condition)}
                    >
                      {t(`work.${condition}`)}
                    </Button>
                  ))}
              </div>
            )}
          />
        </Field>
        <Field
          htmlFor="rule-threshold"
          label={t("work.threshold")}
          error={form.formState.errors.threshold?.message}
        >
          <Input
            id="rule-threshold"
            type="number"
            min={0}
            {...form.register("threshold", {
              valueAsNumber: true,
            })}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field htmlFor="rule-type" label={t("work.type")}>
            <Controller
              control={form.control}
              name="direction"
              render={({ field }) => (
                <Select
                  id="rule-type"
                  value={field.value}
                  onChange={field.onChange}
                  options={[
                    {
                      value: "reward",
                      label: t("work.reward"),
                    },
                    {
                      value: "deduct",
                      label: t("work.deduct"),
                    },
                  ]}
                />
              )}
            />
          </Field>
          <Field htmlFor="rule-points" label={t("work.count")} error={form.formState.errors.points?.message}>
            <Controller
              control={form.control}
              name="points"
              render={({ field }) => (
                <Stepper id="rule-points" value={field.value} onChange={field.onChange} />
              )}
            />
          </Field>
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 type-label">{t("work.appliesTo")}</legend>
          <Controller
            control={form.control}
            name="departmentIds"
            render={({ field }) => (
              <>
                <CheckField
                  id="rule-all"
                  label={t("work.allDepartments")}
                  checked={!field.value.length}
                  onChange={() => field.onChange([])}
                />
                {view.departments.map((d) => (
                  <CheckField
                    key={d.id}
                    id={"rule-dept-" + d.id}
                    label={d.name}
                    checked={field.value.includes(d.id)}
                    onChange={(checked) =>
                      field.onChange(
                        checked ? [...field.value, d.id] : field.value.filter((id) => id !== d.id),
                      )
                    }
                  />
                ))}
              </>
            )}
          />
        </fieldset>
        <Field
          htmlFor="rule-max"
          label={t("work.maxPerDay")}
          error={form.formState.errors.maxPerDay?.message}
        >
          <Input
            id="rule-max"
            type="number"
            min={1}
            max={100}
            {...form.register("maxPerDay", {
              valueAsNumber: true,
            })}
          />
        </Field>
        <Controller
          control={form.control}
          name="enabled"
          render={({ field }) => (
            <CheckField
              id="builder-on"
              label={t("work.enabled")}
              checked={field.value}
              onChange={field.onChange}
            />
          )}
        />
        <GlassCard surface="tint" padding="sm">
          <p className="type-label">
            {t("work.rulePreview", {
              fires: result.fires,
              people: result.people,
              points: formatSigned(result.points),
              salary: formatBdt(result.salary, true),
            })}
          </p>
        </GlassCard>
        {save.error && (
          <p role="alert" className="text-danger-text">
            {save.error.message}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          {initial.id && (
            <Button variant="ghost" className="mr-auto" size="sm" onClick={() => setConfirm(true)}>
              {t("work.deleteRule")}
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={() => form.reset(initial)}>
            {t("common.cancel")}
          </Button>
          <Button size="sm" type="submit" disabled={save.isPending}>
            {t("work.saveRule")}
          </Button>
        </div>
      </form>
      <Dialog open={confirm} onOpenChange={setConfirm}>
        <DialogContent title={t("work.deleteConfirm")} description={t("work.deleteBody")}>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setConfirm(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              variant="danger"
              disabled={save.isPending}
              onClick={() =>
                save.mutate(
                  {
                    kind: "deleteRule",
                    id: initial.id,
                  },
                  {
                    onSuccess: () => {
                      setConfirm(false);
                      onDelete();
                    },
                  },
                )
              }
            >
              {t("work.deleteRule")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </GlassCard>
  );
}
