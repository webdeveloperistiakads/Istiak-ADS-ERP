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

const unset = { ...employee, baseSalary: 0 } as Employee;
const unsetView = { ...view, employees: [unset] } as unknown as AdminView;
const reasonField = () => screen.getByLabelText(/Reason/);

describe("Set / Edit salary modal", () => {
  it("shows the employee, the current base and a live preview with the formatted amount", () => {
    open({ employee, mode: "edit" });
    expect(screen.getAllByText("Rahim Uddin").length).toBeGreaterThan(0);
    expect(screen.getByText(/Design · IA-1024/)).toBeTruthy();
    expect(screen.getByText("25,000 BDT")).toBeTruthy();
    const input = screen.getByLabelText(/New base salary/) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "28000" } });
    expect(input.value).toBe("28,000");
    expect(screen.getByRole("status").textContent).toBe("25,000 → 28,000 (+3,000, +12%)");
  });

  it("Edit offers 'correct the current salary' and 'change from a month'", () => {
    open({ employee, mode: "edit" });
    expect(screen.getByLabelText(/Correct the current salary/)).toBeTruthy();
    fireEvent.click(screen.getByLabelText(/Change salary from a month/));
    expect(screen.getByLabelText("Kind of change *")).toBeTruthy();
    expect(screen.getByLabelText(/Effective from/)).toBeTruthy();
  });

  it("a correction needs a reason, then sends the command", () => {
    open({ employee, mode: "edit" });
    fireEvent.change(screen.getByLabelText(/New base salary/), { target: { value: "30000" } });
    fireEvent.click(screen.getByRole("button", { name: "Save salary" }));
    expect(screen.getByText("A reason is required.")).toBeTruthy();
    expect(mutate).not.toHaveBeenCalled();
    fireEvent.change(reasonField(), { target: { value: "Typed wrong" } });
    fireEvent.click(screen.getByRole("button", { name: "Save salary" }));
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(mutate.mock.calls[0][0]).toMatchObject({ kind: "salaryChange", employeeId: "IA-1024", amount: 5000, changeType: "increment", reason: "Typed wrong" });
  });

  it("Set salary saves an initial entry and needs no reason", () => {
    render(<SalaryChangeDialog view={unsetView} target={{ employee: unset, mode: "set" }} onClose={() => {}} />);
    expect(screen.getByText("Not set")).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/New base salary/), { target: { value: "30000" } });
    expect(screen.getByRole("status").textContent).toBe("Starting salary 30,000 BDT");
    fireEvent.click(screen.getByRole("button", { name: "Save salary" }));
    expect(mutate.mock.calls[0][0]).toMatchObject({ kind: "salaryChange", amount: 30000, changeType: "initial", reason: "" });
  });

  it("Add increment takes the increase, or a new total with a live preview", () => {
    open({ employee, mode: "increment" });
    fireEvent.change(screen.getByLabelText(/Increase by/), { target: { value: "5000" } });
    expect(screen.getByRole("status").textContent).toBe("25,000 → 30,000 (+5,000, +20%)");
    fireEvent.click(screen.getByLabelText(/Enter the new total instead/));
    fireEvent.change(screen.getByLabelText(/New total salary/), { target: { value: "23000" } });
    expect(screen.getByRole("status").textContent).toBe("25,000 → 23,000 (−2,000, −8%)");
    fireEvent.change(reasonField(), { target: { value: "Cut" } });
    fireEvent.click(screen.getByRole("button", { name: "Save salary" }));
    expect(mutate.mock.calls[0][0]).toMatchObject({ kind: "salaryChange", amount: 2000, changeType: "decrement" });
  });

  it("rejects an increase of 0 without sending", () => {
    open({ employee, mode: "increment" });
    fireEvent.change(screen.getByLabelText(/Increase by/), { target: { value: "0" } });
    fireEvent.change(reasonField(), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Save salary" }));
    expect(screen.getByText("Enter an amount above 0.")).toBeTruthy();
    expect(mutate).not.toHaveBeenCalled();
  });
});
