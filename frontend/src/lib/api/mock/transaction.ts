import { ApiError } from "../types";
import { t } from "@/lib/i18n";

/** Session-storage writes are individually atomic. Restore earlier writes if
 * a multi-store domain action fails, so retry cannot see half a submission. */
export function commitMockRecords(records: Record<string, unknown>) {
  const storage = window.sessionStorage;
  const encoded = Object.entries(records).map(([key, value]) => [key, JSON.stringify(value)] as const);
  const previous = new Map(encoded.map(([key]) => [key, storage.getItem(key)]));
  const written: string[] = [];
  try {
    for (const [key, value] of encoded) {
      storage.setItem(key, value);
      written.push(key);
    }
  } catch {
    for (const key of written.reverse()) {
      const value = previous.get(key);
      if (value == null) storage.removeItem(key);
      else storage.setItem(key, value);
    }
    throw new ApiError(t("people.storageError"), 422, "storage");
  }
}
