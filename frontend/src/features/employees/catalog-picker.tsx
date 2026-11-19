"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Select } from "@/components/surface/select";
import { Field } from "@/components/surface/field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api/client";
import { departmentSchema } from "./schemas";
import type { Department } from "@/types";

const CREATE = "__create_catalog_item__";

/** Shared by employee Add/Edit and the role catalog's department field. */
export function CatalogPicker({
  kind,
  items,
  value,
  onChange,
  departmentId,
  id,
  invalid,
}: {
  kind: "department" | "role";
  items: Department[];
  value: string;
  onChange: (value: string) => void;
  departmentId?: string;
  id: string;
  invalid?: boolean;
}) {
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const label = kind === "department" ? "department" : "role / post";
  const canCreate = kind === "department" || Boolean(departmentId);

  async function create(event: React.FormEvent) {
    event.preventDefault();
    event.stopPropagation();
    const parsed = departmentSchema.safeParse({ name });
    if (!parsed.success) {
      setError(parsed.error.issues[0].message);
      return;
    }
    setSaving(true);
    setError("");
    try {
      const saved =
        kind === "department"
          ? await api.departments.save(parsed.data)
          : await api.roles.save({ ...parsed.data, departmentId: departmentId! });
      // Publish immediately so the new selection has a label before refetch completes.
      const key = ["people", kind === "department" ? "departments" : "roles"];
      client.setQueryData<Department[]>(key, (previous = []) => [
        ...previous.filter((item) => item.id !== saved.id),
        saved,
      ]);
      onChange(saved.id);
      setOpen(false);
      void client.invalidateQueries({ queryKey: ["people"] });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Select
        id={id}
        value={value}
        invalid={invalid}
        onCloseAutoFocus={(event) => {
          if (open) event.preventDefault();
        }}
        onChange={(next) => {
          if (next === CREATE) {
            setName("");
            setError("");
            setOpen(true);
          } else onChange(next);
        }}
        emptyMessage={
          kind === "department"
            ? "No departments yet"
            : departmentId
              ? "No roles / posts for this department yet"
              : "Choose a department first"
        }
        options={items.map((item) => ({ value: item.id, label: item.name }))}
        action={canCreate ? { value: CREATE, label: `+ Add ${label}` } : undefined}
      />
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!saving) setOpen(next);
        }}
      >
        <DialogContent title={`Add ${label}`}>
          <form onSubmit={create} className="flex flex-col gap-4" noValidate>
            <Field htmlFor={`${id}-new-name`} label="Name" required error={error}>
              <Input
                id={`${id}-new-name`}
                autoFocus
                value={name}
                maxLength={80}
                aria-invalid={Boolean(error)}
                aria-describedby={`${id}-new-name-note`}
                onChange={(event) => setName(event.target.value)}
              />
            </Field>
            <DialogFooter>
              <Button variant="secondary" disabled={saving} onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                Save
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
