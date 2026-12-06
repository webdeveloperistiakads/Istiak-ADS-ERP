// @vitest-environment jsdom
import * as React from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SalaryChange } from "@/lib/api/admin-c-types";
import { SalaryTimeline } from "./salary-history";

vi.mock("./hooks", () => ({ useAdminCommand: () => ({ mutate: vi.fn(), isPending: false, error: null }) }));
vi.mock("@/components/surface/toast", () => ({ useToast: () => vi.fn() }));
afterEach(cleanup);

const change = (id: string, month: string, from: number, to: number, createdAt: string): SalaryChange => ({
  id,
  employeeId: "IA-1",
  amount: to - from,
  oldAmount: from,
  newAmount: to,
  changeType: "increment",
  effectiveMonth: month,
  reason: `reason ${id}`,
  createdAt,
  changedBy: "Admin",
});
const history: SalaryChange[] = [
  { ...change("a", "2026-10", 0, 20000, "2026-10-01T10:00:00Z"), changeType: "initial" },
  change("b", "2026-12", 20000, 25000, "2026-11-20T10:00:00Z"),
  { ...change("c", "2026-12", 25000, 28000, "2026-11-21T10:00:00Z"), editedBy: "Sadia", editedAt: "2026-11-22T09:00:00Z" },
];

describe("salary history timeline", () => {
  it("lists the latest on top with type badge, old → new, difference, who and the edited tag", () => {
    render(<SalaryTimeline history={history} employeeId="IA-1" />);
    const items = screen.getAllByTestId("salary-change");
    expect(items).toHaveLength(3);
    expect(within(items[0]).getByText("25,000 → 28,000")).toBeTruthy();
    expect(within(items[0]).getByText("+3,000")).toBeTruthy();
    expect(within(items[0]).getByText("Increment")).toBeTruthy();
    expect(within(items[0]).getByText("edited")).toBeTruthy();
    expect(within(items[0]).getByText(/edited by Sadia · 2026-11-22/)).toBeTruthy();
    expect(within(items[2]).getByText("Initial")).toBeTruthy();
    expect(within(items[0]).getByText(/by Admin/)).toBeTruthy();
  });

  it("is read-only without onEdit; admins can edit or delete every entry", () => {
    const { rerender } = render(<SalaryTimeline history={history} employeeId="IA-1" />);
    expect(screen.queryByRole("button")).toBeNull();
    rerender(<SalaryTimeline history={history} employeeId="IA-1" finalizedMonths={[]} onEdit={() => {}} />);
    const items = screen.getAllByTestId("salary-change");
    for (const item of items) expect(within(item).getAllByRole("button")).toHaveLength(2);
  });

  it("explains why the starting salary can't be deleted yet and why finalized months are locked", () => {
    render(<SalaryTimeline history={history} employeeId="IA-1" finalizedMonths={["2026-12"]} onEdit={() => {}} />);
    const items = screen.getAllByTestId("salary-change");
    const buttons = (index: number) => within(items[index]).getAllByRole("button") as HTMLButtonElement[];
    expect(buttons(0).every((button) => button.disabled)).toBe(true); // December: finalized
    expect(buttons(0)[0].title).toBe("This payroll month is finalized.");
    const [edit, remove] = buttons(2);
    expect(edit.disabled).toBe(false);
    expect(remove.disabled).toBe(true); // initial with later entries
    expect(remove.title).toMatch(/Delete the later changes first/);
  });
});
