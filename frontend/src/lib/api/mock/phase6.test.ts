import { afterEach, describe, expect, it, vi } from "vitest";
import { payrollRows } from "@/features/admin-c/logic";
import {
  attendanceSummary,
  cleanComplaint,
  complaintForViewer,
  dashboardTasks,
  dueState,
  lateNote,
  lateWarning,
  latePointsTip,
  monthPoints,
  pastReportRows,
  pointsChart,
  rankWithValue,
  REPORT_MAX_BYTES,
  reportFileName,
  reportTotals,
  searchColleagues,
  tasksDueSummary,
  toPublicEmployee,
  validateReportFile,
} from "@/features/me/logic";
import { applyReadState, readIdsAfterMarkAll, unreadCount } from "@/features/shell/logic";
import { DEFAULT_SALARY_POLICY } from "@/lib/payroll";
import type { AppNotification } from "@/types";
import type { Complaint } from "../admin-c-types";
import { readAdmin, workWithHistory } from "./admin-c-store";
import { employees } from "./data/organization";
import { executeMy, readMyData } from "./me-store";
import { mockAdapter } from "./mock-adapter";
import { readPeople } from "./store";
import { readWork } from "./work-store";

const RAHIM = "IA-1024";
const TODAY = "2026-11-10";
const NOW = "11:30";

/** A fresh browser tab: empty sessionStorage, nobody signed in. */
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

async function signIn(username: string, password: string) {
  await mockAdapter.auth.login(username, password);
  await mockAdapter.auth.verifyCode("739184");
}

const signInRahim = () => signIn("rahim.uddin", "Ember@Field9");
const signInAdmin = () => signIn("sadia.karim", "Glass@Sky7");

afterEach(() => vi.unstubAllGlobals());

describe("employee-only data", () => {
  it("gives an employee only their own records", () => {
    session();
    const data = readMyData(RAHIM)!;

    expect(data.employee.id).toBe(RAHIM);
    for (const rows of [data.tasks, data.attendance, data.points, data.reports, data.increments]) {
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((row) => row.employeeId === RAHIM)).toBe(true);
    }
    expect(data.payroll.map((row) => row.employeeId)).toEqual([RAHIM, RAHIM, RAHIM, RAHIM]);
    expect(data.colleagues).toHaveLength(26);
    expect(data.colleagues.some((person) => person.id === RAHIM)).toBe(false);
  });

  it("never sends another person's salary, username or schedule", () => {
    session();
    const data = readMyData(RAHIM)!;
    const shared = JSON.stringify([data.colleagues, data.leaderboard, data.complaints]);

    for (const field of ["baseSalary", "username", "officeStart", "fingerprintId"]) {
      expect(shared).not.toContain(field);
    }
    expect(Object.keys(toPublicEmployee(employees[0])).sort()).toEqual([
      "avatarTone",
      "departmentId",
      "fullName",
      "id",
    ]);
    // Rahim's own base salary appears once: on his own record.
    const own = JSON.stringify(data);
    expect(own).not.toContain('"baseSalary":45000');
  });

  it("shows the same salary the admin payroll shows for that person", () => {
    session();
    const data = readMyData(RAHIM)!;
    const adminRow = payrollRows(readPeople().employees, workWithHistory(), readAdmin(), "2026-11").find(
      (row) => row.employeeId === RAHIM,
    )!;
    const mine = data.payroll.at(-1)!;

    expect(mine).toMatchObject({ month: "2026-11", net: adminRow.net, bonus: adminRow.bonus });
    expect(mine.net).toBe(32233);
    expect(data.payroll.map((row) => row.net)).toEqual([33200, 32700, 34100, 32233]);
  });

  it("refuses company-wide data to an employee and the employee data to an admin", async () => {
    session();
    await expect(mockAdapter.me.get()).rejects.toThrow();

    await signInRahim();
    expect((await mockAdapter.me.get()).employee.id).toBe(RAHIM);
    await expect(mockAdapter.work.get()).rejects.toThrow();
    await expect(mockAdapter.employees.list()).rejects.toThrow();
    await expect(mockAdapter.dashboard.get()).rejects.toThrow();
    await expect(mockAdapter.admin.get()).rejects.toThrow();
    await expect(mockAdapter.salary.breakdown("IA-1001", "2026-11")).rejects.toThrow();
    await expect(mockAdapter.points.listForEmployee("IA-1001", "2026-11")).rejects.toThrow();
    expect((await mockAdapter.salary.breakdown(RAHIM, "2026-11"))?.net).toBe(32233);

    await mockAdapter.auth.logout();
    await signInAdmin();
    await expect(mockAdapter.me.get()).rejects.toThrow();
    expect((await mockAdapter.work.get()).tasks.length).toBeGreaterThan(0);
  });

  it("lets an employee move only their own tasks, and the admin board sees the change", async () => {
    session();
    const mine = readWork().tasks.find((task) => task.title === "Retargeting audience setup")!;
    const someoneElses = readWork().tasks.find((task) => task.employeeId !== RAHIM)!;

    await expect(
      executeMy(RAHIM, "rahim.uddin", { kind: "taskStatus", id: someoneElses.id, status: "done" }),
    ).rejects.toThrow();
    expect(readWork().tasks.find((task) => task.id === someoneElses.id)?.status).toBe(
      someoneElses.status,
    );

    const result = await executeMy(RAHIM, "rahim.uddin", {
      kind: "taskStatus",
      id: mine.id,
      status: "in_progress",
    });
    expect(result.data.tasks.find((task) => task.id === mine.id)?.status).toBe("in_progress");
    expect(readWork().tasks.find((task) => task.id === mine.id)?.status).toBe("in_progress");
  });
});

describe("tasks and attendance summaries", () => {
  it("counts Rahim's open, due-today and due-this-week tasks from the shared board", () => {
    session();
    const { tasks } = readMyData(RAHIM)!;

    expect(tasks.filter((task) => task.status !== "done")).toHaveLength(7);
    expect(tasksDueSummary(tasks, TODAY)).toEqual({ thisWeek: 4, today: 1 });
    expect(dashboardTasks(tasks, TODAY).map((task) => task.title)).toEqual([
      "Pixel event check",
      "Winter campaign ad sets",
      "Retargeting audience setup",
      "Weekly performance report",
      "Carousel ad copy",
    ]);
  });

  it("works out time left, overdue days and early completion", () => {
    session();
    const { tasks } = readMyData(RAHIM)!;
    const byTitle = (title: string) => tasks.find((task) => task.title === title)!;

    expect(dueState(byTitle("Pixel event check"), TODAY, NOW)).toEqual({
      kind: "left",
      minutes: 390,
      days: 0,
    });
    expect(dueState(byTitle("Winter campaign ad sets"), TODAY, NOW)).toMatchObject({
      minutes: 30 * 60 + 30,
      days: 1,
    });
    expect(dueState(byTitle("Banner set — late fix"), TODAY, NOW)).toEqual({
      kind: "overdue",
      days: 1,
    });
    expect(dueState(byTitle("Carousel ad copy"), TODAY, NOW)).toEqual({ kind: "done", early: true });
  });

  it("summarises the month from the same punches the admin sees", () => {
    session();
    const data = readMyData(RAHIM)!;
    const summary = attendanceSummary(data.attendance, data.employee, data.settings, "2026-11", TODAY);

    expect(summary).toMatchObject({
      workingDays: 9,
      presentDays: 8,
      leaveDays: 1,
      lateDates: ["2026-11-03", "2026-11-05", "2026-11-09"],
      averageCheckIn: "10:00",
      overtimeMinutes: 270,
      overtimeDays: 2,
    });
  });
});

describe('"next late = cut" warning', () => {
  it("warns when one more late check-in costs a day's salary", () => {
    expect(lateWarning(3, DEFAULT_SALARY_POLICY)).toEqual({
      lateDays: 3,
      toward: 1,
      perCut: 2,
      daysCut: 1,
      latesAway: 1,
      nextLateCuts: true,
    });
    expect(lateWarning(1, DEFAULT_SALARY_POLICY).nextLateCuts).toBe(true);
  });

  it("does not warn right after a cut or with no lates", () => {
    expect(lateWarning(0, DEFAULT_SALARY_POLICY)).toMatchObject({ latesAway: 2, nextLateCuts: false });
    expect(lateWarning(2, DEFAULT_SALARY_POLICY)).toMatchObject({
      toward: 0,
      daysCut: 1,
      nextLateCuts: false,
    });
  });

  it("follows the company's lates-per-cut setting", () => {
    const threePerCut = { ...DEFAULT_SALARY_POLICY, latesPerDeduction: 3 };
    expect(lateWarning(4, threePerCut)).toMatchObject({ toward: 1, latesAway: 2, nextLateCuts: false });
    expect(lateWarning(5, threePerCut)).toMatchObject({ toward: 2, latesAway: 1, nextLateCuts: true });
  });

  it("labels each late day: first, the one that completed a cut, or counted", () => {
    expect([1, 2, 3, 4].map((late) => lateNote(late, DEFAULT_SALARY_POLICY))).toEqual([
      "first",
      "cut",
      "counted",
      "cut",
    ]);
  });
});

describe("points totals and the four-month chart", () => {
  it("totals the month and counts how many times points moved", () => {
    session();
    const month = monthPoints(readMyData(RAHIM)!.points, "2026-11");

    expect(month.totals).toEqual({ earned: 18, deducted: 5, net: 13 });
    expect(month.earnedTimes).toBe(9);
    expect(month.deductedTimes).toBe(5);
    expect(month.entries[0].date).toBe("2026-11-10");
    expect(month.entries.at(-1)?.date).toBe("2026-11-02");
  });

  it("builds chart rows per month, oldest first, with zero for empty months", () => {
    session();
    const { points } = readMyData(RAHIM)!;

    expect(pointsChart(points, ["2026-08", "2026-09", "2026-10", "2026-11"])).toEqual([
      { month: "2026-08", earned: 14, deducted: 2 },
      { month: "2026-09", earned: 11, deducted: 4 },
      { month: "2026-10", earned: 24, deducted: 3 },
      { month: "2026-11", earned: 18, deducted: 5 },
    ]);
    expect(pointsChart(points, ["2026-07"])).toEqual([{ month: "2026-07", earned: 0, deducted: 0 }]);
  });

  it("works out the month without late check-ins and the rank that would give", () => {
    session();
    const data = readMyData(RAHIM)!;
    const ranking = data.leaderboard.kpi.monthly;
    const tip = latePointsTip(monthPoints(data.points, "2026-11").entries, ranking, RAHIM);

    expect(tip).toMatchObject({ lateCount: 3, deductionCount: 5, netWithout: 16, currentRank: 4 });
    expect(tip.rankWithout).toBe(rankWithValue(ranking, RAHIM, 16));
    expect(rankWithValue(ranking, RAHIM, 100)).toBe(1);
    expect(rankWithValue(ranking, RAHIM, -100)).toBe(ranking.length);
  });
});

describe("daily report", () => {
  const pdf = { name: "report.pdf", size: 1_600_000, type: "application/pdf" };

  it("accepts PDFs up to 10 MB and nothing else", () => {
    expect(validateReportFile(pdf)).toBeNull();
    expect(validateReportFile({ ...pdf, name: "REPORT.PDF", type: "" })).toBeNull();
    expect(validateReportFile({ ...pdf, size: REPORT_MAX_BYTES })).toBeNull();
    expect(validateReportFile({ ...pdf, size: REPORT_MAX_BYTES + 1 })).toBe("size");
    expect(validateReportFile({ ...pdf, size: 0 })).toBe("empty");
    expect(validateReportFile({ ...pdf, name: "report.docx" })).toBe("type");
    expect(validateReportFile({ ...pdf, name: "report.pdf.exe" })).toBe("type");
    expect(validateReportFile({ ...pdf, type: "image/png" })).toBe("type");
  });

  it("names the file the way the admin screen does", () => {
    expect(reportFileName("Rahim Uddin", TODAY)).toBe("rahim-uddin-2026-11-10.pdf");
  });

  it("lists past days with leave, missing and submitted states", () => {
    session();
    const data = readMyData(RAHIM)!;
    const rows = pastReportRows(data.reports, data.attendance, "2026-11", TODAY);

    expect(rows.map((row) => [row.date.slice(8), row.status])).toEqual([
      ["09", "submitted"],
      ["08", "leave"],
      ["07", "submitted"],
      ["05", "missing"],
      ["04", "submitted"],
      ["03", "submitted"],
      ["02", "submitted"],
      ["01", "submitted"],
    ]);
    expect(reportTotals(rows)).toEqual({ required: 7, submitted: 6 });
  });

  it("puts a submitted report on the admin Daily reports screen, once", async () => {
    session();
    const todaysReport = () => readAdmin().reports.find((report) => report.id === TODAY + "-" + RAHIM);
    expect(todaysReport()?.submittedAt).toBeUndefined();

    const command = {
      kind: "submitReport" as const,
      fileName: pdf.name,
      fileSize: pdf.size,
      fileType: pdf.type,
      note: "  Ad sets live  ",
    };
    await expect(
      executeMy(RAHIM, "rahim.uddin", { ...command, fileName: "notes.txt" }),
    ).rejects.toThrow();
    expect(todaysReport()?.submittedAt).toBeUndefined();

    await executeMy(RAHIM, "rahim.uddin", command);
    expect(todaysReport()).toMatchObject({
      submittedAt: "2026-11-10T11:30",
      sizeMb: 1.5,
      summary: "Ad sets live",
    });
    await expect(executeMy(RAHIM, "rahim.uddin", command)).rejects.toThrow();
  });
});

describe("complaint tagging and hidden names", () => {
  const colleagues = employees.filter((person) => person.id !== RAHIM).map(toPublicEmployee);

  it("finds colleagues by the start of a name, with or without @", () => {
    expect(searchColleagues("@sab", colleagues, []).map((person) => person.fullName)).toEqual([
      "Sabbir Hossain",
    ]);
    expect(searchColleagues("akter", colleagues, []).map((person) => person.id)).toContain("IA-1003");
    expect(searchColleagues("sab", colleagues, ["IA-1007"])).toEqual([]);
    expect(searchColleagues("  @ ", colleagues, [])).toEqual([]);
    expect(searchColleagues("s", colleagues, [], 3)).toHaveLength(3);
  });

  it("keeps each real colleague once and never tags the author", () => {
    const cleaned = cleanComplaint(
      {
        subject: "  Access  ",
        category: "Tools & access",
        body: " Expired again ",
        taggedIds: ["IA-1003", "IA-1003", RAHIM, "IA-9999"],
        hideName: true,
      },
      RAHIM,
      employees.map((person) => person.id),
    );
    expect(cleaned).toEqual({
      subject: "Access",
      category: "Tools & access",
      body: "Expired again",
      taggedIds: ["IA-1003"],
      hideName: true,
    });
  });

  it("hides the author from tagged people only, and shows nothing to anyone else", () => {
    const complaint: Complaint = {
      id: "C-1",
      title: "Access",
      category: "Tools & access",
      employeeId: RAHIM,
      taggedIds: ["IA-1003"],
      hideName: true,
      raisedAt: "2026-11-10T11:30",
      status: "open",
      messages: [
        { id: "1", author: "Rahim Uddin", body: "Expired again", time: "11:30", internal: false },
        { id: "2", author: "Sadia Karim", body: "On it", time: "12:00", internal: false },
        { id: "3", author: "Sadia Karim", body: "Private note", time: "12:05", internal: true },
      ],
    };
    const people = employees.map(toPublicEmployee);
    const view = (viewerId: string) => complaintForViewer(complaint, viewerId, people, "Anonymous");

    expect(view(RAHIM)).toMatchObject({ mine: true, authorName: "Rahim Uddin" });
    expect(view("IA-1003")).toMatchObject({ mine: false, authorName: "Anonymous" });
    expect(view("IA-1001")).toBeNull();
    expect(view("IA-1003")?.lastReply).toEqual({ author: "Sadia Karim", body: "On it" });
    expect(JSON.stringify(view("IA-1003"))).not.toContain("Private note");

    const named = complaintForViewer({ ...complaint, hideName: false }, "IA-1003", people, "Anonymous");
    expect(named?.authorName).toBe("Rahim Uddin");
  });

  it("saves a draft, then sends the complaint to the admin inbox with the real name", async () => {
    session();
    const value = {
      subject: "Ad account access keeps expiring",
      category: "Tools & access",
      body: "Business Manager access expires every few days.",
      taggedIds: ["IA-1003", "IA-1007"],
      hideName: true,
    };
    const drafted = await executeMy(RAHIM, "rahim.uddin", {
      kind: "saveComplaintDraft",
      value: { ...value, body: "" },
    });
    expect(drafted.data.complaintDraft?.subject).toBe(value.subject);
    expect(readAdmin().complaints).toHaveLength(25);

    await expect(
      executeMy(RAHIM, "rahim.uddin", { kind: "sendComplaint", value: { ...value, body: "  " } }),
    ).rejects.toThrow();

    const sent = await executeMy(RAHIM, "rahim.uddin", { kind: "sendComplaint", value });
    const inbox = readAdmin().complaints;
    expect(inbox).toHaveLength(26);
    expect(inbox[0]).toMatchObject({
      id: "C-0146",
      title: value.subject,
      employeeId: RAHIM,
      taggedIds: ["IA-1003", "IA-1007"],
      hideName: true,
      status: "open",
    });
    expect(inbox[0].messages[0].author).toBe("Rahim Uddin");
    expect(sent.data.complaintDraft).toBeNull();
    expect(sent.data.complaints[0]).toMatchObject({ mine: true, title: value.subject });
    // The tagged colleague sees it without Rahim's name.
    expect(readMyData("IA-1003")?.complaints[0]).toMatchObject({
      mine: false,
      authorName: "Anonymous",
    });
    expect(readMyData("IA-1001")?.complaints.some((item) => item.title === value.subject)).toBe(false);
  });
});

describe("notification read state", () => {
  const items: AppNotification[] = [
    { id: "a", title: "A", body: "", when: "", read: false },
    { id: "b", title: "B", body: "", when: "", read: false },
    { id: "c", title: "C", body: "", when: "", read: true },
  ];

  it("counts unread items and applies remembered reads", () => {
    expect(unreadCount(items)).toBe(2);
    const applied = applyReadState(items, ["a"]);
    expect(applied.map((item) => item.read)).toEqual([true, false, true]);
    expect(unreadCount(applied)).toBe(1);
    // The input is not changed.
    expect(items[0].read).toBe(false);
  });

  it("remembers every listed item after Mark all read, without duplicates", () => {
    expect(readIdsAfterMarkAll(items, ["a", "old"])).toEqual(["a", "old", "b", "c"]);
    expect(unreadCount(applyReadState(items, readIdsAfterMarkAll(items, [])))).toBe(0);
  });

  it("keeps read state per person across reloads of the list", async () => {
    session();
    await signInRahim();
    expect(unreadCount(await mockAdapter.shell.notifications())).toBe(2);
    expect(unreadCount(await mockAdapter.shell.markNotificationsRead())).toBe(0);
    expect(unreadCount(await mockAdapter.shell.notifications())).toBe(0);

    await mockAdapter.auth.logout();
    await signInAdmin();
    expect(unreadCount(await mockAdapter.shell.notifications())).toBe(3);
  });
});
