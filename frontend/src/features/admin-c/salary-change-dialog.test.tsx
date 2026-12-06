// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AdminView } from "./boundary";
import type { Employee } from "@/types";
import { SalaryChangeDialog } from "./salary-change-dialog";

const mutate = vi.fn();
vi.mock("./hooks", () => ({ useAdminCommand: () => ({ mutate, mutateAsync: mutate, isPending: false, error: null }) }));
vi.mock("@/components/surface/toast", () => ({ useToast: () => vi.fn() }));

afterEach(() => {
  cleanup();
  mutate.mockReset();
});

const employee = {
  id: "IA-1024",
  fullName: "Rahim Uddin",
  username: "rahim",
  departmentId: "d1",
  roleId: "r1",
  joiningDate: "2024-01-05",
  baseSalary: 25000,
  avatarTone: "sky",
} as unknown as Employee;
const view = {
  employees: [employee],
  departments: [{ id: "d1", name: "Design" }],
  admin: { increments: [], salaryHistory: [], finalized: [] },
} as unknown as AdminView;

function open(target: React.ComponentProps<typeof SalaryChangeDialog>["target"]) {
  render(<SalaryChangeDialog view={view} target={target} onClose={() => {}} />);
}

describe("Set / Edit salary modal", () => {
  it("shows the employee, the current base and a live preview with the formatted amount", () => {
    open({ employee });
    expect(screen.getAllByText("Rahim Uddin").length).toBeGreaterThan(0);
    expect(screen.getByText(/Design · IA-1024/)).toBeTruthy();
    expect(screen.getByText("25,000 BDT")).toBeTruthy();
    const input = screen.getByLabelText(/New base salary/) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "28000" } });
    expect(input.value).toBe("28,000");
    expect(screen.getByRole("status").textContent).toBe("25,000 → 28,000 (+3,000, +12%)");
  });

  it("requires a reason unless the type is Initial, then sends the command", () => {
    open({ employee, type: "increment" });
    fireEvent.change(screen.getByLabelText(/New base salary/), { target: { value: "28000" } });
    fireEvent.click(screen.getByRole("button", { name: "Save salary" }));
    expect(screen.getByText("A reason is required.")).toBeTruthy();
    expect(mutate).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "Annual review" } });
    fireEvent.click(screen.getByRole("button", { name: "Save salary" }));
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(mutate.mock.calls[0][0]).toMatchObject({
      kind: "salaryChange",
      employeeId: "IA-1024",
      amount: 28000,
      changeType: "increment",
      reason: "Annual review",
    });
  });

  it("rejects an increment that lowers the salary", () => {
    open({ employee, type: "increment" });
    fireEvent.change(screen.getByLabelText(/New base salary/), { target: { value: "20000" } });
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Save salary" }));
    expect(screen.getByText("An increment must raise the salary.")).toBeTruthy();
    expect(mutate).not.toHaveBeenCalled();
  });
});
