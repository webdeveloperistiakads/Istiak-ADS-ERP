import { z } from "zod";
import { t } from "@/lib/i18n";

const required = z.string().trim().min(1, t("employeeForm.required"));
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, t("employeeForm.scheduleError"));

export const settingsSchema = z
  .object({
    name: required.max(80),
    phone: z.string().trim().max(30),
    address: z.string().trim().max(250),
    timezone: z.literal("Asia/Dhaka"),
    currency: z.literal("BDT"),
    officeStart: time,
    officeEnd: time,
    graceMinutes: z.number().int().min(0).max(60),
    latesPerDeduction: z.number().int().min(1).max(31),
    salaryDayDivisor: z.literal(30),
    pointValue: z.number().int().min(1).max(10000),
    lateKpiEnabled: z.boolean(),
    syncInterval: z
      .number()
      .int()
      .refine((value) => [1, 5, 10, 15, 30].includes(value)),
    stellarKey: required,
    notifications: z.object({
      points: z.boolean(),
      complaints: z.boolean(),
      overtime: z.boolean(),
    }),
  })
  .refine((value) => value.officeEnd > value.officeStart, {
    path: ["officeEnd"],
    message: t("employeeForm.scheduleError"),
  });

export const incrementSchema = z.object({
  employeeId: required,
  amount: z.number().int().positive().max(1000000),
  effectiveDate: z.iso.date(),
  reason: required.max(200),
});

export const resetSchema = z.object({
  employeeId: required,
  reason: required.max(200),
});

export const replySchema = z.object({
  id: required,
  body: required.max(2000),
  internal: z.boolean(),
});
