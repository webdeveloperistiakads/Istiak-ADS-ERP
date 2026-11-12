"use client";

import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus } from "lucide-react";
import { PageHeader } from "@/components/shell/app-shell";
import { DataTable } from "@/components/surface/data-table";
import { Field } from "@/components/surface/field";
import { GlassCard } from "@/components/surface/glass-card";
import { Select } from "@/components/surface/select";
import { useToast } from "@/components/surface/toast";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api/client";
import { employeeCounts } from "@/lib/employees";
import { t } from "@/lib/i18n";
import type { Department, JobRole } from "@/types";
import { usePeople } from "./hooks";
import { roleSchema } from "./schemas";
import { QueryState } from "./query-state";

export function CatalogScreen({ kind }: { kind: "departments" | "roles" }) {
  const people = usePeople();
  const [selected, setSelected] = useState<Department | JobRole | null | undefined>(undefined);
  const isRoles = kind === "roles";

  if (people.error) return <QueryState error={people.error} retry={people.retry} />;
  if (people.loading) return <QueryState />;

  const departments = people.departments.data!;
  const rows = isRoles ? people.roles.data! : departments;
  const counts = employeeCounts(people.employees.data!, isRoles ? "roleId" : "departmentId");

  return (
    <>
      <PageHeader
        breadcrumb={t("people.breadcrumb")}
        title={t(isRoles ? "nav.roles" : "nav.departments")}
        subtitle={t(isRoles ? "people.roleHelp" : "people.departmentHelp")}
        actions={
          <Button onClick={() => setSelected(null)}>
            <Plus />
            {t(isRoles ? "people.addRole" : "people.addDepartment")}
          </Button>
        }
      />
      <GlassCard padding="none">
        <DataTable
          caption={t(isRoles ? "nav.roles" : "nav.departments")}
          rows={rows}
          rowKey={(row) => row.id}
          columns={[
            {
              key: "name",
              header: t("people.name"),
              sortValue: (row) => row.name,
              cell: (row) => <span className="font-semibold text-white">{row.name}</span>,
            },
            ...(isRoles
              ? [
                  {
                    key: "department",
                    header: t("people.department"),
                    cell: (row: Department | JobRole) =>
                      departments.find(
                        (d) => d.id === ("departmentId" in row ? row.departmentId : ""),
                      )?.name,
                  },
                ]
              : []),
            {
              key: "count",
              header: t("nav.employees"),
              sortValue: (row) => counts[row.id] ?? 0,
              cell: (row) => t("people.count", { count: counts[row.id] ?? 0 }),
            },
            {
              key: "edit",
              header: t("people.actions"),
              align: "right",
              cell: (row) => (
                <Button
                  variant="secondary"
                  size="icon-sm"
                  aria-label={t("people.edit", { name: row.name })}
                  onClick={() => setSelected(row)}
                >
                  <Pencil />
                </Button>
              ),
            },
          ]}
        />
      </GlassCard>
      <Dialog
        open={selected !== undefined}
        onOpenChange={(open) => {
          if (!open) setSelected(undefined);
        }}
      >
        {selected !== undefined && (
          <CatalogForm
            kind={kind}
            selected={selected}
            departments={departments}
            close={() => setSelected(undefined)}
          />
        )}
      </Dialog>
    </>
  );
}

function CatalogForm({
  kind,
  selected,
  departments,
  close,
}: {
  kind: "departments" | "roles";
  selected: Department | JobRole | null;
  departments: Department[];
  close: () => void;
}) {
  const client = useQueryClient();
  const toast = useToast();
  const isRoles = kind === "roles";
  const form = useForm<{ name: string; departmentId: string }>({
    resolver: zodResolver(roleSchema),
    defaultValues: {
      name: selected?.name ?? "",
      departmentId:
        selected && "departmentId" in selected
          ? selected.departmentId
          : isRoles
            ? ""
            : "none",
    },
  });

  const save = useMutation({
    mutationFn: (values: { name: string; departmentId: string }): Promise<Department | JobRole> =>
      isRoles
        ? api.roles.save({ ...values, id: selected?.id })
        : api.departments.save({ name: values.name, id: selected?.id }),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ["people"] }),
        client.invalidateQueries({ queryKey: ["auth", "me"] }),
      ]);
      toast({ title: t("people.saved"), tone: "success" });
      close();
    },
  });

  const modalTitle = t(
    isRoles
      ? selected
        ? "people.editRole"
        : "people.addRole"
      : selected
        ? "people.editDepartment"
        : "people.addDepartment",
  );

  return (
    <DialogContent title={modalTitle}>
      <form
        onSubmit={form.handleSubmit((values) => save.mutate(values))}
        className="flex flex-col gap-4"
        noValidate
      >
        <Field
          htmlFor="catalog-name"
          label={t("people.name")}
          required
          error={form.formState.errors.name?.message}
        >
          <Input
            id="catalog-name"
            autoFocus
            {...form.register("name")}
            aria-invalid={Boolean(form.formState.errors.name)}
            aria-describedby="catalog-name-note"
          />
        </Field>
        {isRoles && (
          <Field
            htmlFor="catalog-department"
            label={t("people.department")}
            required
            error={form.formState.errors.departmentId?.message}
          >
            <Controller
              control={form.control}
              name="departmentId"
              render={({ field }) => (
                <Select
                  id="catalog-department"
                  value={field.value}
                  onChange={field.onChange}
                  invalid={Boolean(form.formState.errors.departmentId)}
                  options={departments.map((d) => ({ value: d.id, label: d.name }))}
                />
              )}
            />
          </Field>
        )}
        {save.error && <p role="alert" className="text-sm text-danger-text">{save.error.message}</p>}
        <DialogFooter>
          <Button variant="secondary" onClick={close}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {t("people.save")}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
