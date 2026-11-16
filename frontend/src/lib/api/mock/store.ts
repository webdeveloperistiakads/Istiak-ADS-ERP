import type { Department, Employee, JobRole } from "@/types";
import { ApiError } from "../types";
import { departments, employees, roles } from "./data/organization";
import { t } from "@/lib/i18n";

interface Store {
  employees: Employee[];
  departments: Department[];
  roles: JobRole[];
}
const key = "ia.mock.people";
const initial = (): Store => structuredClone({ employees, departments, roles });

/** Read on each call so reloads and logout/login in the same tab retain session edits. */
export function readPeople(): Store {
  if (typeof window === "undefined") return initial();
  try {
    const raw = window.sessionStorage.getItem(key);
    if (raw) return JSON.parse(raw) as Store;
  } catch {
    /* Unavailable storage leaves the initial read-only fixtures usable. */
  }
  return initial();
}

export function writePeople(store: Store) {
  try {
    window.sessionStorage.setItem(key, JSON.stringify(store));
  } catch {
    throw new ApiError(t("people.storageError"), 422, "storage");
  }
}
