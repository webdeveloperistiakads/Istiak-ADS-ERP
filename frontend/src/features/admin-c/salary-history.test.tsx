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
  oldAmount: from,
  newAmount: to,
  changeType: "increment",
  effectiveMonth: month,
  reason: `reason ${id}`,
  createdAt,
  changedBy: "Admin",
});
const history = [
  change("a", "2026-10", 20000, 25000, "2026-10-01T10:00:00Z"),
  change("b", "2026-12", 25000, 28000, "2026-11-20T10:00:00Z"),
];

describe("salary history timeline", () => {
  it("lists the latest on top with old → new and who changed it", () => {
    render(<SalaryTimeline history={history} employeeId="IA-1" />);
    const items = screen.getAllByTestId("salary-change");
    expect(items).toHaveLength(2);
    expect(within(items[0]).getByText("25,000 → 28,000")).toBeTruthy();
    expect(within(items[0]).getByText(/by Admin/)).toBeTruthy();
  });

  it("is read-only without edit props; admins get icons only on the latest change", () => {
    const { rerender } = render(<SalaryTimeline history={history} employeeId="IA-1" />);
    expect(screen.queryByRole("button")).toBeNull();
    rerender(
      <SalaryTimeline history={history} employeeId="IA-1" finalizedMonths={[]} onEdit={() => {}} />,
    );
    const items = screen.getAllByTestId("salary-change");
    expect(within(items[0]).getAllByRole("button")).toHaveLength(2);
    expect(within(items[1]).queryAllByRole("button")).toHaveLength(0);
    rerender(
      <SalaryTimeline history={history} employeeId="IA-1" finalizedMonths={["2026-12"]} onEdit={() => {}} />,
    );
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });
});
