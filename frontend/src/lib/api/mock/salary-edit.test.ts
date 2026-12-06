import { afterEach, describe, expect, it, vi } from "vitest";
import { baseForMonth, payrollRows, payrollTotals } from "@/lib/logic/admin-c";
import { canModifyChange } from "@/lib/logic/salary";
import { employees } from "./data/organization";
import { initialWork } from "./data/work";
import { executeAdmin, readAdmin } from "./admin-c-store";
import { readPeople } from "./store";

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

const set = (amount: number, changeType: "initial" | "edit" | "increment" | "decrement", effectiveMonth: string, reason = "Review") =>
  executeAdmin({ kind: "salaryChange", employeeId: "IA-1024", amount, changeType, effectiveMonth, reason });
const net = (month: string) => {
  const admin = readAdmin();
  const row = payrollRows(readPeople().employees, initialWork(), admin, month).find((r) => r.employeeId === "IA-1024")!;
  return row.base;
};

describe("salary changes (mock server)", () => {
  it("a change effective next month leaves this and past months alone", async () => {
    session();
    const before = { oct: net("2026-10"), nov: net("2026-11") };
    await set(40000, "increment", "2026-12");
    expect(net("2026-10")).toBe(before.oct);
    expect(net("2026-11")).toBe(before.nov);
    expect(net("2026-12")).toBe(40000);
    // Today's base is still the November salary.
    expect(readPeople().employees.find((e) => e.id === "IA-1024")!.baseSalary).toBe(before.nov);
  });

  it("a change effective this month updates Base and the net payable total", async () => {
    session();
    const totalBefore = payrollTotals(payrollRows(readPeople().employees, initialWork(), readAdmin(), "2026-11"));
    await set(35000, "increment", "2026-11");
    const totalAfter = payrollTotals(payrollRows(readPeople().employees, initialWork(), readAdmin(), "2026-11"));
    expect(net("2026-11")).toBe(35000);
    expect(totalAfter.base - totalBefore.base).toBe(35000 - 32000);
    // Net follows the new base; the late-day cut is base/30 per day, so it grows by 100 too.
    expect(totalAfter.net - totalBefore.net).toBe(35000 - 32000 - 100);
    expect(net("2026-10")).toBe(32000);
    expect(readPeople().employees.find((e) => e.id === "IA-1024")!.baseSalary).toBe(35000);
    const [entry] = readAdmin().salaryHistory;
    expect(entry).toMatchObject({ oldAmount: 32000, newAmount: 35000, changeType: "increment", changedBy: "Sadia Karim" });
  });

  it("enforces the same rules as the server", async () => {
    session();
    await expect(set(35000, "edit", "2026-11", "  ")).rejects.toThrow(); // reason
    await expect(set(30000, "increment", "2026-11")).rejects.toThrow(); // must raise
    await expect(set(40000, "decrement", "2026-11")).rejects.toThrow(); // must lower
    await expect(set(32000, "edit", "2026-11")).rejects.toThrow(); // unchanged
    await expect(set(-5, "edit", "2026-11")).rejects.toThrow();
    await expect(set(1.5, "edit", "2026-11")).rejects.toThrow();
    await expect(set(40000, "initial", "2026-11", "")).rejects.toThrow(); // salary already set
    await expect(set(40000, "edit", "2000-01")).rejects.toThrow(); // before joining
    expect(readAdmin().salaryHistory).toHaveLength(0);
  });

  it("only the latest change can be edited or deleted; deleting restores the old salary", async () => {
    session();
    await set(34000, "increment", "2026-11", "A");
    await set(36000, "increment", "2026-12", "B");
    const [first, second] = readAdmin().salaryHistory;
    const history = readAdmin().salaryHistory;
    expect(canModifyChange(first, history, [])).toBe(false);
    expect(canModifyChange(second, history, [])).toBe(true);
    expect(canModifyChange(second, history, ["2026-12"])).toBe(false);
    await expect(executeAdmin({ kind: "salaryChangeDelete", id: first.id })).rejects.toThrow();
    await executeAdmin({ kind: "salaryChangeDelete", id: second.id });
    expect(readAdmin().salaryHistory).toHaveLength(1);
    await executeAdmin({ kind: "salaryChangeDelete", id: first.id });
    expect(readAdmin().salaryHistory).toHaveLength(0);
    expect(readPeople().employees.find((e) => e.id === "IA-1024")!.baseSalary).toBe(32000);
    expect(baseForMonth(readPeople().employees.find((e) => e.id === "IA-1024")!, "2026-11", readAdmin().increments, [])).toBe(32000);
  });
});
