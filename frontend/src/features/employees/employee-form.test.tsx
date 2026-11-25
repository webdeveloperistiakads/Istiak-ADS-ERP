// @vitest-environment jsdom
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { settings } from "@/lib/api/mock/data/organization";
import { EmployeeEditor } from "./employee-form";
import type { Department, Employee, JobRole } from "@/types";

const mocks = vi.hoisted(() => ({
  departments: vi.fn(),
  roles: vi.fn(),
  employees: vi.fn(),
  saveDepartment: vi.fn(),
  saveRole: vi.fn(),
  saveEmployee: vi.fn(),
  available: vi.fn(),
  settings: vi.fn(),
  push: vi.fn(),
  query: "",
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push }),
  useSearchParams: () => new URLSearchParams(mocks.query),
}));
vi.mock("@/components/shell/app-shell", () => ({ PageHeader: () => null }));
vi.mock("@/components/surface/toast", () => ({ useToast: () => vi.fn() }));
vi.mock("@/components/surface/date-picker", () => ({
  DatePicker: ({ id, value, onChange }: { id: string; value: string; onChange: (value: string) => void }) => (
    <input id={id} value={value} onChange={(event) => onChange(event.target.value)} />
  ),
}));
vi.mock("@/lib/api/client", () => ({
  api: {
    auth: { me: () => Promise.resolve(null) },
    departments: { list: mocks.departments, save: mocks.saveDepartment },
    roles: { list: mocks.roles, save: mocks.saveRole },
    employees: { list: mocks.employees, save: mocks.saveEmployee, usernameAvailable: mocks.available },
    settings: { get: mocks.settings },
  },
}));

let departments: Department[];
let roles: JobRole[];
const manager = {
  id: "IA-1001",
  fullName: "Existing Manager",
  username: "existing.manager",
  departmentId: "sales",
  roleId: "seller",
  joiningDate: "2026-11-01",
  baseSalary: 0,
  officeStart: "10:00",
  officeEnd: "19:00",
  workingHours: 9,
  graceMinutes: 10,
  weeklyOff: ["fri"],
  status: "active",
  twoFactor: "not_set",
  todayStatus: "on_time",
  avatarTone: "sky",
  reportsTo: "",
} as Employee;
beforeAll(() => {
  // DOM APIs used by Radix in a real browser.
  HTMLElement.prototype.scrollIntoView = vi.fn();
  HTMLElement.prototype.hasPointerCapture = () => false;
  HTMLElement.prototype.setPointerCapture = vi.fn();
  HTMLElement.prototype.releasePointerCapture = vi.fn();
  window.PointerEvent = MouseEvent as typeof PointerEvent;
});
beforeEach(() => {
  departments = [
    { id: "sales", name: "Sales" },
    { id: "engineering", name: "Engineering" },
  ];
  roles = [
    { id: "seller", name: "Seller", departmentId: "sales" },
    { id: "engineer", name: "Engineer", departmentId: "engineering" },
  ];
  mocks.query = "";
  mocks.departments.mockImplementation(async () => [...departments]);
  mocks.roles.mockImplementation(async () => [...roles]);
  mocks.employees.mockResolvedValue([manager]);
  mocks.settings.mockResolvedValue(settings);
  mocks.available.mockResolvedValue(true);
  mocks.saveEmployee.mockImplementation(async (value) => ({ ...manager, ...value }));
  mocks.saveDepartment.mockImplementation(async (value) => {
    const saved = { id: "new-dept", ...value };
    departments.push(saved);
    return saved;
  });
  mocks.saveRole.mockImplementation(async (value) => {
    const saved = { id: "new-role", ...value };
    roles.push(saved);
    return saved;
  });
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
function mount(editing = false) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <EmployeeEditor editing={editing} />
    </QueryClientProvider>,
  );
  return userEvent.setup();
}
async function pick(user: ReturnType<typeof userEvent.setup>, id: string, name: string) {
  await user.click(document.getElementById(id)!);
  await user.click(await screen.findByRole("option", { name }));
}
it("loads API options, filters roles and clears an incompatible role when department changes", async () => {
  const user = mount();
  await screen.findByLabelText(/Department/);
  await pick(user, "departmentId", "Sales");
  await user.click(document.getElementById("roleId")!);
  expect(screen.getByRole("option", { name: "Seller" })).toBeTruthy();
  expect(screen.queryByRole("option", { name: "Engineer" })).toBeNull();
  await user.click(screen.getByRole("option", { name: "Seller" }));
  await pick(user, "departmentId", "Engineering");
  expect(document.getElementById("roleId")!.textContent).not.toContain("Seller");
  await pick(user, "roleId", "Engineer");
  await pick(user, "reportsTo", "Existing Manager");
  expect(mocks.departments).toHaveBeenCalled();
  expect(mocks.roles).toHaveBeenCalled();
});
it("quick-creates empty catalogs, selects them, and saves the chosen employee values", async () => {
  departments = [];
  roles = [];
  mocks.employees.mockResolvedValue([]);
  const user = mount();
  await screen.findByLabelText(/Department/);
  await user.click(document.getElementById("reportsTo")!);
  expect(screen.getAllByRole("option")).toHaveLength(1);
  await user.keyboard("{Escape}");
  for (const [id, label, name] of [
    ["departmentId", "department", "  Operations  "],
    ["roleId", "role / post", "Coordinator"],
  ]) {
    await user.click(document.getElementById(id)!);
    expect(
      screen.getByRole("option", {
        name: id === "departmentId" ? "No departments yet" : "No roles / posts for this department yet",
      }),
    ).toBeTruthy();
    await user.click(screen.getByRole("option", { name: `+ Add ${label}` }));
    const input = screen.getByRole("dialog").querySelector("input")!;
    await user.type(input, name);
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.getElementById(id)!.textContent).toContain(name.trim());
    expect(document.getElementById(id)!.getAttribute("aria-invalid")).toBeNull();
  }
  expect(mocks.saveDepartment).toHaveBeenCalledWith({ name: "Operations" });
  expect(mocks.saveRole).toHaveBeenCalledWith({ name: "Coordinator", departmentId: "new-dept" });
  fireEvent.change(document.getElementById("fullName")!, { target: { value: "New Employee" } });
  fireEvent.change(document.getElementById("username")!, { target: { value: "new.employee" } });
  fireEvent.change(document.getElementById("tempPassword")!, { target: { value: "Employee.Test!2026" } });
  fireEvent.change(document.getElementById("joiningDate")!, { target: { value: "2026-11-19" } });
  await user.click(screen.getByRole("button", { name: "Create employee" }));
  await waitFor(() =>
    expect(mocks.saveEmployee).toHaveBeenCalledWith(
      expect.objectContaining({
        departmentId: "new-dept",
        roleId: "new-role",
        reportsTo: "",
        tempPassword: "Employee.Test!2026",
      }),
      undefined,
    ),
  );
});
it("preserves a valid edit selection and clears it after a department change", async () => {
  mocks.query = "id=IA-1001";
  const user = mount(true);
  await screen.findByLabelText(/Department/);
  expect(document.getElementById("roleId")!.textContent).toContain("Seller");
  await pick(user, "departmentId", "Engineering");
  expect(document.getElementById("roleId")!.textContent).not.toContain("Seller");
  await pick(user, "roleId", "Engineer");
});
it("keeps a failed quick-create dialog open and allows retry without losing the employee form", async () => {
  departments = [];
  mocks.saveDepartment.mockRejectedValueOnce(new Error("Department name already exists"));
  const user = mount();
  await screen.findByLabelText(/Department/);
  await pick(user, "departmentId", "+ Add department");
  await user.type(screen.getByRole("dialog").querySelector("input")!, "Operations");
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect((await screen.findByRole("alert")).textContent).toContain("already exists");
  expect(mocks.saveEmployee).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

it("searches long department, role and Reports to lists without selecting search text", async () => {
  departments = Array.from({ length: 10 }, (_, index) => ({
    id: `dept-${index}`,
    name: `Department ${index}`,
  }));
  roles = Array.from({ length: 10 }, (_, index) => ({
    id: `role-${index}`,
    name: `Post ${index}`,
    departmentId: "dept-9",
  }));
  mocks.employees.mockResolvedValue(
    Array.from({ length: 10 }, (_, index) => ({
      ...manager,
      id: `IA-${1100 + index}`,
      fullName: `Manager ${index}`,
    })),
  );
  const user = mount();
  await screen.findByLabelText(/Department/);
  for (const [id, search, expected] of [
    ["departmentId", "Department 9", "Department 9"],
    ["roleId", "Post 9", "Post 9"],
    ["reportsTo", "Manager 9", "Manager 9"],
  ]) {
    await user.click(document.getElementById(id)!);
    await user.type(screen.getByRole("textbox", { name: "Search options" }), search);
    expect(screen.getByRole("option", { name: expected })).toBeTruthy();
    expect(screen.queryByRole("option", { name: expected.replace("9", "8") })).toBeNull();
    await user.keyboard("{ArrowDown}{Enter}");
    expect(document.getElementById(id)!.textContent).toContain(expected);
  }
});
