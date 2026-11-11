import type { CompanySettings, Department, Employee, JobRole, MonthlySummary } from "@/types";

// Mock data copied from the design PDF (docs/design-reference). "Today" is Tue 10 Nov 2026.
// Only people whose full record appears in the PDF are listed; the PDF counts 27
// employees but names fewer, so the rest are added when the Employees screen is built.

export const settings: CompanySettings = {
  name: "Istiak Ads",
  timezone: "Asia/Dhaka",
  currency: "BDT",
  officeStart: "10:00",
  officeEnd: "19:00",
  pointValue: 100,
  latesPerDeduction: 2,
  salaryDayDivisor: 30,
  graceMinutes: 10,
};

export const departments: Department[] = [
  { id: "digital-marketing", name: "Digital Marketing", shortName: "Digital Mktg", leadId: "IA-1003" },
  { id: "graphic-design", name: "Graphic Design", leadId: "IA-1001" },
  { id: "video-editing", name: "Video Editing", leadId: "IA-1002" },
  { id: "web-development", name: "Web Development", shortName: "Web Dev", leadId: "IA-1007" },
  { id: "sales-content", name: "Sales & Content", leadId: "IA-1011" },
  { id: "hr-operations", name: "HR & Operations" },
];

export const roles: JobRole[] = [
  { id: "campaign-manager", name: "Campaign Manager", departmentId: "digital-marketing" },
  { id: "media-buyer", name: "Media Buyer", departmentId: "digital-marketing" },
  { id: "seo-specialist", name: "SEO Specialist", departmentId: "digital-marketing" },
  { id: "team-lead", name: "Team Lead", departmentId: "digital-marketing" },
  { id: "senior-graphic-designer", name: "Senior Graphic Designer", departmentId: "graphic-design" },
  { id: "graphic-designer", name: "Graphic Designer", departmentId: "graphic-design" },
  { id: "junior-graphic-designer", name: "Junior Graphic Designer", departmentId: "graphic-design" },
  { id: "video-editor", name: "Video Editor", departmentId: "video-editing" },
  { id: "motion-designer", name: "Motion Designer", departmentId: "video-editing" },
  { id: "laravel-developer", name: "Laravel Developer", departmentId: "web-development" },
  { id: "front-end-developer", name: "Front-end Developer", departmentId: "web-development" },
  { id: "content-writer", name: "Content Writer", departmentId: "sales-content" },
  { id: "sales-executive", name: "Sales Executive", departmentId: "sales-content" },
];

type Row = [
  id: string,
  fullName: string,
  username: string,
  departmentId: string,
  roleId: string,
  baseSalary: number,
  officeStart: string,
  officeEnd: string,
  todayStatus: Employee["todayStatus"],
  avatarTone: Employee["avatarTone"],
  extra?: Partial<Employee>,
];

const rows: Row[] = [
  ["IA-1001", "Nusrat Jahan", "nusrat.jahan", "graphic-design", "senior-graphic-designer", 45000, "10:00", "19:00", "on_time", "sky"],
  ["IA-1002", "Tanvir Ahmed", "tanvir.ahmed", "video-editing", "video-editor", 38000, "10:00", "19:00", "on_time", "lavender"],
  ["IA-1003", "Farhana Akter", "farhana.akter", "digital-marketing", "campaign-manager", 42000, "10:00", "19:00", "late", "mint"],
  ["IA-1007", "Sabbir Hossain", "sabbir.hossain", "web-development", "laravel-developer", 48000, "11:00", "20:00", "on_time", "slate"],
  ["IA-1009", "Sharmin Sultana", "sharmin.sultana", "sales-content", "content-writer", 26000, "10:00", "19:00", "leave", "pink", { status: "on_leave" }],
  ["IA-1011", "Mehedi Hasan", "mehedi.hasan", "sales-content", "sales-executive", 24000, "09:30", "18:30", "late", "sky"],
  ["IA-1013", "Jannatul Ferdous", "jannatul.f", "graphic-design", "graphic-designer", 30000, "10:00", "19:00", "on_time", "lavender", { twoFactor: "not_set" }],
  ["IA-1015", "Arif Chowdhury", "arif.chowdhury", "web-development", "front-end-developer", 40000, "11:00", "20:00", "on_time", "mint"],
  ["IA-1019", "Imran Kabir", "imran.kabir", "video-editing", "motion-designer", 28000, "10:00", "19:00", "late", "slate"],
  ["IA-1024", "Rahim Uddin", "rahim.uddin", "digital-marketing", "media-buyer", 32000, "10:00", "19:00", "on_time", "peach", { joiningDate: "2025-01-12" }],
  // New hire from the Create employee screen; still on a temporary password.
  ["IA-1028", "Ayesha Siddika", "ayesha.siddika", "graphic-design", "junior-graphic-designer", 22000, "10:00", "19:00", "on_time", "pink", { twoFactor: "not_set", fingerprintId: "STL-0428" }],
];

export const employees: Employee[] = rows.map(
  ([id, fullName, username, departmentId, roleId, baseSalary, officeStart, officeEnd, todayStatus, avatarTone, extra]) => ({
    id,
    fullName,
    username,
    departmentId,
    roleId,
    baseSalary,
    officeStart,
    officeEnd,
    weeklyOff: ["fri"],
    status: "active",
    twoFactor: "on",
    todayStatus,
    avatarTone,
    ...extra,
  }),
);

// November 2026, month to date (Salary table + Attendance late counts).
const summaryRows: [employeeId: string, earned: number, deducted: number, lateDays: number][] = [
  ["IA-1001", 24, 0, 0],
  ["IA-1002", 21, 0, 1],
  ["IA-1003", 20, 1, 2],
  ["IA-1007", 14, 2, 0],
  ["IA-1009", 10, 0, 0],
  ["IA-1011", 10, 4, 3],
  ["IA-1013", 9, 0, 1],
  ["IA-1015", 10, 2, 0],
  ["IA-1019", 3, 5, 4],
  ["IA-1024", 18, 5, 3],
  ["IA-1028", 0, 0, 0],
];

export const monthlySummaries: MonthlySummary[] = summaryRows.map(
  ([employeeId, pointsEarned, pointsDeducted, lateDays]) => ({
    employeeId,
    month: "2026-11",
    pointsEarned,
    pointsDeducted,
    lateDays,
  }),
);
