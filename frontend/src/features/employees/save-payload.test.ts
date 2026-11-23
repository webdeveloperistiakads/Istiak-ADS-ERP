import { describe, expect, it } from "vitest";
import { generateTempPassword } from "@/lib/employees";
import { createEmployeeSchema, employeeSavePayload, type EmployeeValues } from "./schemas";

const values: EmployeeValues = {
  id: "IA-2001",
  fullName: "New Person",
  username: "new.person",
  departmentId: "graphic-design",
  roleId: "graphic-designer",
  joiningDate: "2026-11-01",
  baseSalary: 30000,
  fingerprintId: "",
  reportsTo: "",
  workingHours: 8,
  officeStart: "10:00",
  officeEnd: "19:00",
  graceMinutes: 10,
  weeklyOff: ["fri"],
  status: "active",
  tempPassword: "Ads@Slip0Pass7",
};

describe("Add Employee payload", () => {
  it("sends the slip's temporary password when creating", () => {
    expect(employeeSavePayload(values, false)).toEqual(values);
  });

  it("never sends a password when editing, or a blank one", () => {
    const { tempPassword, ...profile } = values;
    expect(tempPassword).toBeTruthy();
    expect(employeeSavePayload(values, true)).toEqual(profile);
    expect(employeeSavePayload({ ...values, tempPassword: "" }, false)).toEqual(profile);
  });

  it("generated slip passwords pass the create rules", () => {
    for (let i = 0; i < 20; i++) {
      const parsed = createEmployeeSchema.safeParse({ ...values, tempPassword: generateTempPassword() });
      expect(parsed.success).toBe(true);
    }
  });
});
