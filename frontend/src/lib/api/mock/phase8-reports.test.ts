import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DailyReportV2 } from "../phase8-types";
import type { WorkTask } from "../work-types";
import {
  autoFillLists,
  cleanItems,
  dailyPdfFileName,
  dailyStatus,
  expectedReportDates,
  historyCounts,
  isEmptyReport,
  reportHistory,
} from "@/lib/logic/reports";
import { dailyReportPdf, pdfSafe } from "@/lib/reports/pdf-content";
import { drawPdf, type PdfTarget } from "@/lib/reports/pdf-render";
import type { AttendanceRecord } from "@/types";
import { workWithHistory } from "./admin-c-store";
import { mockAdapter as api } from "./mock-adapter";
import { readPhase8 } from "./phase8-store";
import { readPeople } from "./store";
import {
  expectAdminOnly,
  expectEmployeeOnly,
  expectSignedIn,
  expectStatus,
  OTHER,
  RAHIM,
  signIn,
  stubSession,
} from "./test-helpers";

const TODAY = "2026-11-10";
const NOW = "2026-11-10T05:30:00.000Z";

function task(patch: Partial<WorkTask>): WorkTask {
  return {
    id: "T",
    title: "Task",
    client: "",
    employeeId: RAHIM,
    due: TODAY,
    priority: "medium",
    status: "pending",
    ...patch,
  };
}

beforeEach(() => {
  stubSession();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("report auto-fill", () => {
  const tasks = [
    task({ id: "A", title: "Carousel copy", client: "Shapla Foods", status: "done", completed: TODAY }),
    task({ id: "B", title: "Old work", status: "done", completed: "2026-11-09" }),
    task({ id: "C", title: "Banner set", due: "2026-11-12", status: "in_progress" }),
    task({ id: "D", title: "Overdue fix", due: "2026-11-08", status: "blocked" }),
  ];

  it("fills Done from tasks completed that day and Upcoming from open tasks, soonest first", () => {
    const lists = autoFillLists(tasks, TODAY);
    expect(lists.done).toEqual([{ id: "task:A", text: "Carousel copy — Shapla Foods", taskId: "A" }]);
    expect(lists.upcoming.map((item) => [item.taskId, item.dueDate])).toEqual([
      ["D", "2026-11-08"],
      ["C", "2026-11-12"],
    ]);
    expect(autoFillLists(tasks, "2026-11-09").done.map((item) => item.taskId)).toEqual(["B"]);
    expect(autoFillLists([], TODAY)).toEqual({ done: [], upcoming: [] });
  });

  it("trims items, drops empty ones and keeps IDs unique", () => {
    const cleaned = cleanItems([
      { id: "a", text: "  First  " },
      { id: "a", text: "Second" },
      { id: "b", text: "   " },
      { id: "", text: "Third" },
    ]);
    expect(cleaned.map((item) => item.text)).toEqual(["First", "Second", "Third"]);
    expect(new Set(cleaned.map((item) => item.id)).size).toBe(3);
  });

  it("knows an empty report", () => {
    expect(isEmptyReport({ done: [], upcoming: [], dayNote: "  " })).toBe(true);
    expect(isEmptyReport({ done: [], upcoming: [], dayNote: "Sick, short day" })).toBe(false);
  });
});

describe("report status and history", () => {
  const rahim = { id: RAHIM, weeklyOff: ["fri" as const], joiningDate: "2025-01-12" };
  const attendance: AttendanceRecord[] = [
    { employeeId: RAHIM, date: "2026-11-04", status: "on_time", checkIn: "09:55", checkOut: "19:00" },
    { employeeId: RAHIM, date: "2026-11-05", status: "late", checkIn: "10:14", checkOut: "19:02" },
    { employeeId: RAHIM, date: "2026-11-06", status: "weekly_off" },
    { employeeId: RAHIM, date: "2026-11-07", status: "on_time", checkIn: "09:50", checkOut: "21:00" },
    { employeeId: RAHIM, date: "2026-11-08", status: "leave" },
    { employeeId: RAHIM, date: "2026-11-10", status: "on_time", checkIn: "09:52" },
  ];
  const submitted = (date: string, submittedAt: string) =>
    ({ employeeId: RAHIM, date, status: "submitted", submittedAt }) as DailyReportV2;
  const reports = [
    submitted("2026-11-04", "2026-11-04T13:00:00.000Z"),
    submitted("2026-11-07", "2026-11-08T03:00:00.000Z"),
  ];
  const range = { from: "2026-11-01", to: "2026-11-10" };

  it("is late when submitted on a later Dhaka date, missing when not submitted", () => {
    expect(dailyStatus(reports[0])).toBe("submitted");
    expect(dailyStatus(reports[1])).toBe("late");
    // 11:59 PM Dhaka on the same day is still on time.
    expect(dailyStatus(submitted("2026-11-04", "2026-11-04T17:59:00.000Z"))).toBe("submitted");
    expect(dailyStatus(undefined)).toBe("missing");
    expect(dailyStatus({ date: TODAY, status: "draft" })).toBe("missing");
  });

  it("expects no report on Paid Leave, Off, future days or today while it is still open", () => {
    expect(expectedReportDates(rahim, attendance, reports, range, TODAY)).toEqual([
      "2026-11-04",
      "2026-11-05",
      "2026-11-07",
    ]);
    const withToday = [...reports, submitted(TODAY, NOW)];
    expect(expectedReportDates(rahim, attendance, withToday, range, TODAY)).toContain(TODAY);
  });

  it("lists Submitted, Late and Missing days, newest first", () => {
    const rows = reportHistory(rahim, attendance, reports, range, TODAY);
    expect(rows.map((row) => [row.date.slice(8), row.status])).toEqual([
      ["07", "late"],
      ["05", "missing"],
      ["04", "submitted"],
    ]);
    expect(historyCounts(rows)).toEqual({ submitted: 2, late: 1, missing: 1 });
  });
});

describe("PDF content builder", () => {
  async function submittedReport() {
    await signIn("employee");
    const draft = await api.reports.saveDailyDraft({
      date: TODAY,
      done: [
        { id: "1", text: "Launched “winter” ads – 4 sets" },
        { id: "2", text: "বাংলা নোট" },
      ],
      upcoming: [{ id: "3", text: "Retargeting audiences" }],
      dayNote: "Client call moved…",
    });
    return api.reports.submitDaily(draft.id);
  }

  it("names the file IstiakAds_DailyReport_<username>_<date>.pdf", () => {
    expect(dailyPdfFileName("rahim.uddin", TODAY)).toBe("IstiakAds_DailyReport_rahim.uddin_2026-11-10.pdf");
  });

  it("keeps Latin and Unicode text for PDF rendering", () => {
    expect(pdfSafe("Café – “done” → next…")).toBe('Café - "done" -> next...');
    expect(pdfSafe("বাংলা")).toBe("বাংলা");
  });

  it("carries every part of the report, in order", async () => {
    const content = dailyReportPdf(await submittedReport(), NOW);
    expect(content.fileName).toBe("IstiakAds_DailyReport_rahim.uddin_2026-11-10.pdf");
    expect(content.company).toBe("Istiak Ads Management");
    expect(content.title).toBe("Daily Report");
    expect(content.meta).toEqual([
      ["Employee", "Rahim Uddin"],
      ["Role", "Media Buyer"],
      ["Date", "Tue, 10 Nov 2026"],
      ["Status", "Submitted Tue, 10 Nov 2026, 11:30 AM"],
    ]);
    expect(content.sections.map((section) => section.heading)).toEqual([
      "Done",
      "Upcoming",
      "Meetings",
      "Time",
      "Note",
    ]);
    expect(content.sections[0]).toMatchObject({
      kind: "numbered",
      lines: ['Launched "winter" ads - 4 sets', "বাংলা নোট"],
    });
    expect(content.sections[1].lines).toEqual(["Retargeting audiences"]);
    expect(content.sections[2].lines).toEqual(["10:00 AM - 10:30 AM  Padma Travels weekly sync"]);
    // 9:52 AM → 11:30 AM with no break today.
    expect(content.sections[3].lines).toEqual([
      "Break today: 0m",
      "Working time: 1h 38m",
      "Approved overtime: 0m",
    ]);
    expect(content.sections[4].lines).toEqual(["Client call moved..."]);
    expect(content.footer).toBe("Generated Tue, 10 Nov 2026, 11:30 AM");
  });

  it("uses the empty lines for empty sections", async () => {
    await signIn("admin");
    const seeded = (await api.reports.get("2026-11-08-IA-1003")) as DailyReportV2;
    const content = dailyReportPdf(
      { ...seeded, done: [], upcoming: [], dayNote: "", time: { ...seeded.time, meetings: [] } },
      NOW,
    );
    expect(
      content.sections.filter((section) => !section.lines.length).map((section) => section.empty),
    ).toEqual(["No completed tasks", "No pending tasks", "No meetings logged", "No note"]);
  });

  it("draws the logo, header, numbered items and a footer on every page", async () => {
    const report = await submittedReport();
    const long = Array.from({ length: 60 }, (_, index) => ({
      id: `x${index}`,
      text: `Item number ${index + 1}`,
    }));
    const content = dailyReportPdf({ ...report, done: long }, NOW);
    const calls: { page: number; text: string }[] = [];
    const images: string[] = [];
    let pages = 1;
    let current = 1;
    const fake: PdfTarget = {
      setFont: () => undefined,
      setFontSize: () => undefined,
      setTextColor: () => undefined,
      setDrawColor: () => undefined,
      line: () => undefined,
      text: (text) => void calls.push({ page: current, text: String(text) }),
      splitTextToSize: (text) => [text],
      addImage: (data) => void images.push(data),
      addPage: () => {
        pages += 1;
        current = pages;
      },
      setPage: (page) => {
        current = page;
      },
      getNumberOfPages: () => pages,
      internal: { pageSize: { getWidth: () => 595, getHeight: () => 842 } },
    };
    drawPdf(fake, content, "data:image/png;base64,LOGO");

    const texts = calls.map((call) => call.text);
    expect(images).toEqual(["data:image/png;base64,LOGO"]);
    expect(texts.slice(0, 2)).toEqual(["Istiak Ads Management", "Daily Report"]);
    expect(texts).toContain("Rahim Uddin");
    expect(texts).toContain("60.");
    expect(texts).toContain("Item number 60");
    expect(pages).toBeGreaterThan(1);
    for (let page = 1; page <= pages; page++) {
      const onPage = calls.filter((call) => call.page === page).map((call) => call.text);
      expect(onPage).toContain("Generated Tue, 10 Nov 2026, 11:30 AM");
      expect(onPage).toContain(`Page ${page} of ${pages}`);
    }
    // Without a logo the header still prints.
    const plain: string[] = [];
    drawPdf(
      {
        ...fake,
        text: (text) => void plain.push(String(text)),
        addImage: () => {
          throw new Error("no logo");
        },
      },
      content,
    );
    expect(plain[0]).toBe("Istiak Ads Management");
  });
});

describe("reports API", () => {
  const input = {
    date: TODAY,
    done: [{ id: "1", text: " Finished the banner set " }],
    upcoming: [],
    dayNote: "",
  };

  it("checks access on every method", async () => {
    await expectEmployeeOnly([
      () => api.reports.dailyDraft(TODAY),
      () => api.reports.saveDailyDraft(input),
      () => api.reports.submitDaily(`${TODAY}-${RAHIM}`),
      () => api.reports.mine(),
    ]);
    await expectAdminOnly([() => api.reports.list()]);
    await expectSignedIn([() => api.reports.get(`2026-11-09-${RAHIM}`)]);
  });

  it("starts today's draft from the employee's own tasks, with meetings and time added", async () => {
    await signIn("employee");
    const draft = await api.reports.dailyDraft(TODAY);
    const work = workWithHistory();
    const mine = work.tasks.filter((item) => item.employeeId === RAHIM);
    expect(draft).toMatchObject({
      status: "draft",
      employeeId: RAHIM,
      nameSnapshot: "Rahim Uddin",
      roleSnapshot: "Media Buyer",
    });
    expect(draft.upcoming.map((item) => item.taskId).sort()).toEqual(
      mine
        .filter((item) => item.status !== "done")
        .map((item) => item.id)
        .sort(),
    );
    expect(draft.done.map((item) => item.taskId).sort()).toEqual(
      mine
        .filter((item) => item.status === "done" && item.completed === TODAY)
        .map((item) => item.id)
        .sort(),
    );
    expect(draft.time.meetings.map((item) => item.title)).toEqual(["Padma Travels weekly sync"]);
    expect(draft.time.workingSeconds).toBe(98 * 60);
    // Nothing is saved until the employee saves or submits.
    expect(readPhase8().dailyReports.some((report) => report.id === draft.id)).toBe(false);
    await expectStatus(() => api.reports.dailyDraft("2026-11-11"), 422);
    await expectStatus(() => api.reports.dailyDraft("2024-12-31"), 422);
  });

  it("a completed task appears in Done after it is marked done", async () => {
    await signIn("employee");
    const created = await api.tasks.create({ title: "Write ad copy", priority: "medium", bucket: "today" });
    expect((await api.reports.dailyDraft(TODAY)).upcoming.some((item) => item.taskId === created.id)).toBe(
      true,
    );
    await api.tasks.setStatus(created.id, "done");
    const draft = await api.reports.dailyDraft(TODAY);
    expect(draft.done.some((item) => item.taskId === created.id)).toBe(true);
    expect(draft.upcoming.some((item) => item.taskId === created.id)).toBe(false);
  });

  it("saves edits as a draft, then locks the snapshot on submit", async () => {
    await signIn("employee");
    const saved = await api.reports.saveDailyDraft(input);
    expect(saved).toMatchObject({ status: "draft", done: [{ text: "Finished the banner set" }] });
    const submitted = await api.reports.submitDaily(saved.id);
    expect(submitted).toMatchObject({
      status: "submitted",
      submittedAt: NOW,
      pdf: { fileName: "IstiakAds_DailyReport_rahim.uddin_2026-11-10.pdf", generatorVersion: "jspdf-v1" },
    });

    // Locked: no edits, and a retry returns the same report.
    await expectStatus(() => api.reports.saveDailyDraft({ ...input, dayNote: "Changed" }), 409);
    expect(await api.reports.submitDaily(saved.id)).toEqual(submitted);
    // A meeting logged afterwards cannot change the snapshot (and the day is locked).
    await expectStatus(
      () => api.meetings.save({ date: TODAY, title: "Late", startTime: "11:00", endTime: "11:20" }),
      409,
    );
    expect(await api.reports.dailyDraft(TODAY)).toEqual(submitted);
    expect((await api.me.get()).reports.find((report) => report.id === saved.id)).toEqual(submitted);
  });

  it("refuses an empty report, too many items and a running break", async () => {
    await signIn("employee");
    const empty = await api.reports.saveDailyDraft({
      date: TODAY,
      done: [{ id: "1", text: "  " }],
      upcoming: [],
      dayNote: "",
    });
    await expectStatus(() => api.reports.submitDaily(empty.id), 422);
    const many = Array.from({ length: 51 }, (_, index) => ({ id: String(index), text: "x" }));
    await expectStatus(() => api.reports.saveDailyDraft({ ...input, done: many }), 422);
    await expectStatus(
      () => api.reports.saveDailyDraft({ ...input, done: [{ id: "1", text: "x".repeat(501) }] }),
      422,
    );

    const draft = await api.reports.saveDailyDraft(input);
    const running = await api.breaks.start();
    await expectStatus(() => api.reports.submitDaily(draft.id), 409);
    await api.breaks.stop(running.id);
    await expect(api.reports.submitDaily(draft.id)).resolves.toMatchObject({ status: "submitted" });
  });

  it("keeps the KPI proposal on submission and tells the admin once", async () => {
    await signIn("employee");
    const draft = await api.reports.saveDailyDraft(input);
    await api.reports.submitDaily(draft.id);
    await api.reports.submitDaily(draft.id);
    const proposals = (await api.kpi.mine()).filter(
      (item) => item.eventId === `report-submitted:${draft.id}`,
    );
    expect(proposals).toHaveLength(1);
    expect(proposals[0]).toMatchObject({ status: "pending", proposedPoints: 1 });
    expect(
      readPhase8().notices.filter((notice) => notice.id === `report-submitted:${draft.id}`),
    ).toHaveLength(1);
  });

  it("shows employees only their own reports and hides other people's as 404", async () => {
    await signIn("employee");
    const mine = await api.reports.mine({ employeeId: OTHER });
    expect(mine.total).toBeGreaterThan(20);
    expect(mine.items.every((report) => report.employeeId === RAHIM)).toBe(true);
    // Rahim's November: 1–4, 7 and 9 Nov are submitted; 5 Nov is missing and 8 Nov was leave.
    expect((await api.reports.mine({ from: "2026-11-01", to: "2026-11-30" })).total).toBe(6);
    await expect(api.reports.get(`2026-11-09-${RAHIM}`)).resolves.toMatchObject({ employeeId: RAHIM });
    await expectStatus(() => api.reports.get(`2026-11-09-${OTHER}`), 404);
    await expectStatus(() => api.reports.get("missing"), 404);
    await expectStatus(() => api.reports.submitDaily(`2026-11-09-${OTHER}`), 404);
  });

  it("lets the admin read everyone's submitted reports, never drafts", async () => {
    await signIn("employee");
    const draft = await api.reports.saveDailyDraft(input);
    await signIn("admin");
    const day = await api.reports.list({ kind: "daily", from: "2026-11-09", to: "2026-11-09" });
    expect(day.total).toBe(22);
    expect(new Set(day.items.map((report) => report.employeeId)).size).toBe(22);
    expect(
      (await api.reports.list({ employeeId: RAHIM })).items.every((report) => report.employeeId === RAHIM),
    ).toBe(true);
    const department = await api.reports.list({
      from: "2026-11-09",
      to: "2026-11-09",
      departmentId: "web-development",
    });
    const people = readPeople().employees;
    expect(
      department.items.every(
        (report) => people.find((item) => item.id === report.employeeId)?.departmentId === "web-development",
      ),
    ).toBe(true);
    expect(
      (await api.reports.list({ from: TODAY, to: TODAY })).items.some((report) => report.id === draft.id),
    ).toBe(false);
    await expectStatus(() => api.reports.get(draft.id), 404);
    await expect(api.reports.get(`2026-11-09-${OTHER}`)).resolves.toMatchObject({ status: "submitted" });
  });
});
