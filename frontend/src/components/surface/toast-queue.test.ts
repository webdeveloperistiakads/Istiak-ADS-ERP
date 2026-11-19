import { describe, expect, it } from "vitest";
import { enqueueToast, MAX_TOASTS, TOAST_DURATION, type ToastItem } from "./toast-queue";

describe("toast queue", () => {
  it("keeps at most three, dropping the oldest", () => {
    let items: ToastItem[] = [];
    for (let id = 0; id < 5; id++) items = enqueueToast(items, { title: `Message ${id}` }, id);
    expect(MAX_TOASTS).toBe(3);
    expect(items.map((item) => item.title)).toEqual(["Message 2", "Message 3", "Message 4"]);
  });

  it("replaces the same message instead of stacking it, restarting its timer", () => {
    let items = enqueueToast([], { title: "Settings saved", tone: "success" }, 1);
    items = enqueueToast(items, { title: "Other", tone: "info" }, 2);
    items = enqueueToast(items, { title: "Settings saved", tone: "success" }, 3);
    expect(items.map((item) => [item.title, item.id])).toEqual([
      ["Other", 2],
      ["Settings saved", 3],
    ]);
  });

  it("treats a different tone or description as a different message", () => {
    let items = enqueueToast([], { title: "Saved", tone: "success" }, 1);
    items = enqueueToast(items, { title: "Saved", tone: "danger" }, 2);
    items = enqueueToast(items, { title: "Saved", tone: "success", description: "Company" }, 3);
    expect(items).toHaveLength(3);
  });

  it("closes success toasts after about four seconds", () => {
    expect(TOAST_DURATION.success).toBe(4000);
    expect(TOAST_DURATION.danger).toBeGreaterThan(TOAST_DURATION.success);
  });
});
