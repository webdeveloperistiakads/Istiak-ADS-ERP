import { describe, expect, it } from "vitest";
import type { AdminSettings } from "@/lib/api/admin-c-types";
import { logoRuleProblem } from "@/lib/branding/logo-rules";
import { t } from "@/lib/i18n";
import { dirtySections, sectionPayload, type SettingsValues } from "./settings-sections";

const server: AdminSettings = {
  name: "Istiak Ads",
  timezone: "Asia/Dhaka",
  currency: "BDT",
  officeStart: "10:00",
  officeEnd: "19:00",
  pointValue: 100,
  latesPerDeduction: 3,
  salaryDayDivisor: 30,
  graceMinutes: 10,
  phone: "",
  address: "",
  lateKpiEnabled: false,
  syncInterval: 15,
  stellarKey: "configured",
  notifications: { points: true, complaints: true, overtime: true },
};

const edited: SettingsValues = {
  ...server,
  name: "Istiak Ads Ltd",
  graceMinutes: 20,
  notifications: { points: false, complaints: true, overtime: true },
} as SettingsValues;

describe("Settings sections", () => {
  it("saves only the chosen card's edits on top of the server values", () => {
    const company = sectionPayload(server, edited, "company");
    expect(company.name).toBe("Istiak Ads Ltd");
    expect(company.graceMinutes).toBe(10); // the late-policy edit stays unsaved
    expect(company.notifications.points).toBe(true);
    expect(company.stellarKey).toBe("configured"); // never sent as a secret

    const late = sectionPayload(server, edited, "late-policy");
    expect([late.name, late.graceMinutes]).toEqual(["Istiak Ads", 20]);
  });

  it("'all' sends every card's edits", () => {
    const all = sectionPayload(server, edited, "all");
    expect([all.name, all.graceMinutes, all.notifications.points]).toEqual(["Istiak Ads Ltd", 20, false]);
  });

  it("finds the cards with unsaved changes, including nested notification switches", () => {
    expect(dirtySections({})).toEqual([]);
    expect(dirtySections({ name: true, notifications: { overtime: true } })).toEqual([
      "company",
      "notifications",
    ]);
    expect(dirtySections({ notifications: { points: false } })).toEqual([]);
  });
});

describe("logo rules", () => {
  const png = { type: "image/png", size: 200_000 };
  it("accepts a square PNG/JPG/WEBP of 256-4096 px up to 1 MB", () => {
    expect(logoRuleProblem(png, 256, 256)).toBeNull();
    expect(logoRuleProblem({ type: "image/jpeg", size: 1024 * 1024 }, 4096, 4096)).toBeNull();
    expect(logoRuleProblem({ type: "image/webp", size: 10 }, 512, 512)).toBeNull();
  });

  it("names the broken rule", () => {
    expect(logoRuleProblem({ type: "image/svg+xml", size: 10 })).toBe(t("adminC.logoType"));
    expect(logoRuleProblem({ type: "image/png", size: 1024 * 1024 + 1 })).toBe(t("adminC.logoSize"));
    expect(logoRuleProblem(png, 300, 256)).toBe(t("adminC.logoSquare"));
    expect(logoRuleProblem(png, 128, 128)).toBe(t("adminC.logoPixels"));
    expect(logoRuleProblem(png, 5000, 5000)).toBe(t("adminC.logoPixels"));
  });
});
