import { z } from "zod";
import { isPasswordValid } from "@/lib/auth/password-rules";
import { t } from "@/lib/i18n";

const required = z.string().trim().min(1, t("employeeForm.required"));
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, t("employeeForm.scheduleError"));

export const employeeSchema = z
  .object({
    id: required.regex(/^IA-\d{4}$/, t("employeeForm.idError")),
    fullName: required.max(80),
    username: required.regex(/^[a-z0-9.]+$/, t("employeeForm.usernameError")),
    departmentId: required,
    roleId: required,
    joiningDate: z.iso.date(),
    baseSalary: z.number().min(0, t("employeeForm.salaryError")).max(10000000),
    fingerprintId: z.string().trim().max(50),
    reportsTo: z.string(),
    workingHours: z.number().min(1, t("employeeForm.hoursError")).max(24, t("employeeForm.hoursError")),
    officeStart: time,
    officeEnd: time,
    graceMinutes: z.number().int().min(0, t("employeeForm.graceError")).max(60, t("employeeForm.graceError")),
    weeklyOff: z
      .array(z.enum(["sun", "mon", "tue", "wed", "thu", "fri", "sat"]))
      .min(1, t("employeeForm.offError"))
      .max(6, t("employeeForm.offError")),
    status: z.enum(["active", "on_leave"]),
  })
  .superRefine((values, ctx) => {
    const minutes = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
    if (
      minutes(values.officeEnd) <= minutes(values.officeStart) ||
      values.workingHours * 60 > minutes(values.officeEnd) - minutes(values.officeStart)
    )
      ctx.addIssue({ code: "custom", path: ["officeEnd"], message: t("employeeForm.scheduleError") });
    if (values.reportsTo === values.id)
      ctx.addIssue({ code: "custom", path: ["reportsTo"], message: t("employeeForm.managerError") });
  });

export const createEmployeeSchema = employeeSchema.safeExtend({
  tempPassword: z.string().refine(isPasswordValid, t("auth.newPassword.rulesError")),
});
export const editEmployeeSchema = employeeSchema.safeExtend({ tempPassword: z.string() });
export type EmployeeValues = z.infer<typeof createEmployeeSchema>;
export type EmployeeInput = z.infer<typeof employeeSchema>;
/**
 * Create sends the slip's temporary password once (the server stores only its hash and forces
 * a new password at first sign-in). Edits never carry a password.
 */
export type EmployeeSaveInput = EmployeeInput & { tempPassword?: string };

/** What the Add/Edit Employee form sends: the slip password on create only, never on edit. */
export function employeeSavePayload(values: EmployeeValues, editing: boolean): EmployeeSaveInput {
  const { tempPassword, ...value } = values;
  return editing || !tempPassword ? value : { ...value, tempPassword };
}

export const departmentSchema = z.object({
  name: z.string().trim().min(1, t("employeeForm.required")).max(80),
});
export const roleSchema = departmentSchema.extend({
  departmentId: z.string().min(1, t("employeeForm.required")),
});
