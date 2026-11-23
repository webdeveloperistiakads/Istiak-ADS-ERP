import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

it("date filters use the given 2027 date in HTTP mode", async () => {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_API_MODE", "http");
  const { weekRange, lastWeekRange, periodContains, filterTasks } = await import("./work");

  expect(weekRange("2027-03-17")).toEqual({ from: "2027-03-15", to: "2027-03-21" });
  expect(lastWeekRange("2027-03-17")).toEqual({ from: "2027-03-08", to: "2027-03-14" });

  expect(periodContains("2027-03-17", "weekly", "2027-03-17")).toBe(true);
  expect(periodContains("2027-03-14", "weekly", "2027-03-17")).toBe(false);
  expect(periodContains("2027-03-10", "monthly", "2027-03-17")).toBe(true);
  expect(periodContains("2027-02-28", "monthly", "2027-03-17")).toBe(false);

  const tasks = [
    {
      id: "1",
      title: "Alpha",
      client: "Acme",
      employeeId: "e1",
      status: "pending",
      priority: "medium",
      due: "2027-03-17",
      description: "",
    },
  ] as unknown as Parameters<typeof filterTasks>[0];
  const employees = [{ id: "e1", departmentId: "d1" }] as unknown as Parameters<typeof filterTasks>[1];
  const base = { search: "", employeeId: "all", departmentId: "all", overdue: false };
  expect(filterTasks(tasks, employees, { ...base, due: "today" }, "2027-03-17")).toHaveLength(1);
  expect(filterTasks(tasks, employees, { ...base, due: "today" }, "2027-03-18")).toHaveLength(0);
  expect(filterTasks(tasks, employees, { ...base, due: "week" }, "2027-03-17")).toHaveLength(1);
  expect(filterTasks(tasks, employees, { ...base, due: "week" }, "2027-03-24")).toHaveLength(0);
});
