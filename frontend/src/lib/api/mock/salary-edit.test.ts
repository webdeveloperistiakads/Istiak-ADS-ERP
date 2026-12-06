import { afterEach, describe, expect, it, vi } from "vitest";
import { baseForMonth, payrollRows, payrollTotals } from "@/lib/logic/admin-c";
import { changesFor, convertLegacy } from "@/lib/logic/salary";
import type { SalaryChangeType } from "@/lib/api/admin-c-types";
import { initialWork } from "./data/work";
import { executeAdmin, readAdmin } from "./admin-c-store";
import { readPeople, writePeople } from "./store";

function session() {
  const storage = new Map<string, string>();
  vi.stubGlobal("window", {
    sessionStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  });
}
afterEach(() => vi.unstubAllGlobals());

/** An employee with no salary at all: base 0 and no increments. */
function unsetEmployee() {
  session();
  const people = readPeople();
  const used = new Set(readAdmin().increments.map((item) => item.employeeId));
  const employee = people.employees.find((item) => !used.has(item.id))!;
  employee.baseSalary = 0;
  writePeople(people);
  return employee.id;
}
const send = (id: string, amount: number, changeType: SalaryChangeType, effectiveMonth: string, reason = "Review") =>
  executeAdmin({ kind: "salaryChange", employeeId: id, amount, changeType, effectiveMonth, reason });
const baseOf = (id: string, month: string) =>
  payrollRows(readPeople().employees, initialWork(), readAdmin(), month).find((row) => row.employeeId === id)!.base;
const history = (id: string) => changesFor(readAdmin().salaryHistory, id);

describe("set the starting salary first", () => {
  it("blocks everything but the initial salary, then allows increments", async () => {
    const id = unsetEmployee();
    await expect(send(id, 5000, "increment", "2026-11")).rejects.toThrow();
    await send(id, 30000, "initial", "2026-11", "");
    expect(baseOf(id, "2026-11")).toBe(30000);
    await send(id, 5000, "increment", "2026-11");
    expect(baseOf(id, "2026-11")).toBe(35000);
    expect(readPeople().employees.find((e) => e.id === id)!.baseSalary).toBe(35000);
    await expect(send(id, 1000, "initial", "2026-11", "")).rejects.toThrow();
    expect(history(id).map((e) => [e.changeType, e.oldAmount, e.newAmount])).toEqual([
      ["initial", 0, 30000],
      ["increment", 30000, 35000],
    ]);
  });

  it("rejects bad input like the server does", async () => {
    const id = unsetEmployee();
    await send(id, 30000, "initial", "2026-11", "");
    await expect(send(id, 5000, "increment", "2026-11", "  ")).rejects.toThrow(); // reason
    await expect(send(id, 0, "increment", "2026-11")).rejects.toThrow();
    await expect(send(id, 1.5, "increment", "2026-11")).rejects.toThrow();
    await expect(send(id, 40000, "decrement", "2026-11")).rejects.toThrow(); // below 0
    await expect(send(id, 30000, "correction", "2026-11")).rejects.toThrow(); // no change
    await expect(send(id, 5000, "increment", "1999-01")).rejects.toThrow(); // before joining
    expect(history(id)).toHaveLength(1);
  });
});

describe("past months stay protected", () => {
  it("a change from December never moves October or November", async () => {
    const id = unsetEmployee();
    await send(id, 30000, "initial", "2026-10", "");
    await send(id, 5000, "increment", "2026-12");
    expect([baseOf(id, "2026-10"), baseOf(id, "2026-11"), baseOf(id, "2026-12")]).toEqual([30000, 30000, 35000]);
    // Correct the starting salary: the raise follows, nothing before October exists.
    const [initial] = history(id);
    await executeAdmin({ kind: "salaryChangeEdit", id: initial.id, amount: 20000, changeType: "initial", effectiveMonth: "2026-10", reason: "Typed wrong" });
    expect([baseOf(id, "2026-10"), baseOf(id, "2026-11"), baseOf(id, "2026-12")]).toEqual([20000, 20000, 25000]);
    const edited = history(id)[0];
    expect(edited).toMatchObject({ editedBy: "Sadia Karim" });
    expect(edited.editedAt).toBeTruthy();
  });

  it("changing a legacy employee's salary leaves earlier months alone and moves the totals", async () => {
    session();
    const people = readPeople();
    const target = people.employees.find((e) => e.id === "IA-1024")!;
    const before = { oct: baseForMonth(target, "2026-10", readAdmin().increments), nov: target.baseSalary };
    const totalBefore = payrollTotals(payrollRows(people.employees, initialWork(), readAdmin(), "2026-11"));
    await send("IA-1024", 35000, "correction", "2026-11", "Review");
    const totalAfter = payrollTotals(payrollRows(readPeople().employees, initialWork(), readAdmin(), "2026-11"));
    expect(baseOf("IA-1024", "2026-10")).toBe(before.oct);
    expect(baseOf("IA-1024", "2026-11")).toBe(35000);
    expect(totalAfter.base - totalBefore.base).toBe(35000 - before.nov);
    expect(readPeople().employees.find((e) => e.id === "IA-1024")!.baseSalary).toBe(35000);
  });
});

describe("edit and delete", () => {
  it("deleting a middle entry shifts later months; the starting salary goes last", async () => {
    const id = unsetEmployee();
    await send(id, 30000, "initial", "2026-10", "");
    await send(id, 5000, "increment", "2026-11", "A");
    await send(id, 2000, "increment", "2026-12", "B");
    const [first, second, third] = history(id);
    await expect(executeAdmin({ kind: "salaryChangeDelete", id: first.id })).rejects.toThrow();
    await executeAdmin({ kind: "salaryChangeDelete", id: second.id });
    expect(baseOf(id, "2026-12")).toBe(32000);
    await executeAdmin({ kind: "salaryChangeDelete", id: third.id });
    await executeAdmin({ kind: "salaryChangeDelete", id: first.id });
    expect(readPeople().employees.find((e) => e.id === id)!.baseSalary).toBe(0);
    expect(history(id)).toHaveLength(0);
  });

  it("refuses to change a finalized month", async () => {
    const id = unsetEmployee();
    await executeAdmin({ kind: "finalize", month: "2026-10" });
    await expect(send(id, 30000, "initial", "2026-10", "")).rejects.toThrow();
  });
});

describe("bulk set", () => {
  it("saves every starting salary or none", async () => {
    const id = unsetEmployee();
    await expect(
      executeAdmin({ kind: "salaryBulk", effectiveMonth: "2026-11", items: [{ employeeId: id, amount: 30000 }, { employeeId: "IA-NOPE", amount: 1 }] }),
    ).rejects.toThrow();
    expect(history(id)).toHaveLength(0);
    await executeAdmin({ kind: "salaryBulk", effectiveMonth: "2026-11", items: [{ employeeId: id, amount: 30000 }] });
    expect(baseOf(id, "2026-11")).toBe(30000);
  });
});

describe("legacy conversion (the 80,000 typed as an increment)", () => {
  it("turns the first increment of a zero-base employee into the initial salary", () => {
    const employee = { id: "IA-1", baseSalary: 85000, joiningDate: "2026-01-05" };
    const increments = [
      { id: "i1", employeeId: "IA-1", effectiveDate: "2026-11-03", amount: 80000, reason: "Salary" },
      { id: "i2", employeeId: "IA-1", effectiveDate: "2026-11-09", amount: 5000, reason: "Raise" },
    ];
    const chain = changesFor(convertLegacy(employee, increments, "Admin", "2026-11-10"), "IA-1");
    expect(chain.map((e) => [e.changeType, e.oldAmount, e.newAmount, e.effectiveMonth])).toEqual([
      ["initial", 0, 80000, "2026-11"],
      ["increment", 80000, 85000, "2026-11"],
    ]);
  });
});
