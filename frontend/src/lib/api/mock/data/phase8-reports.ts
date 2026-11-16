import { dailyPdfFileName, dailySnapshotHash } from "@/lib/logic/reports";
import { isScheduledDay, monthDates } from "@/lib/logic/leave";
import { overtimeMinutes } from "@/lib/logic/work";
import { buildTimeSnapshot, dhakaInstant } from "@/lib/logic/time";
import type { BreakEntry, DailyReportV2, MeetingEntry, ReportItem } from "../../phase8-types";
import { initialAdmin } from "./admin-c";
import { employees, roles } from "./organization";
import { breaks, meetings } from "./phase8";
import { initialWork } from "./work";

// Demo daily reports in the structured Phase 8 format. Mock only.

export const PDF_GENERATOR = "jspdf-v1";

const doneByDate: Record<string, string[]> = {
  "2026-11-01": [
    "Set up November campaign calendar — Shapla Foods",
    "Refreshed lookalike audiences — Padma Travels",
  ],
  "2026-11-02": ["Shapla Foods ad set built and scheduled", "Weekly spend report sent to Nabila"],
  "2026-11-03": [
    "Reviewed Shapla Foods headlines with the client",
    "Fixed UTM tags on three Nodi Fashion ads",
  ],
  "2026-11-04": ["Meghna Textiles creative approved on first review", "Paused two under-performing ad sets"],
  "2026-11-07": [
    "Winter campaign launched for Shapla Foods (4 ad sets)",
    "Budget split agreed: 60% Meta, 40% Google",
  ],
  "2026-11-09": ["Shapla Foods carousel copy delivered early", "Helped finish the Nodi Fashion product feed"],
};

const upcomingPool = [
  "Retargeting audiences for Meghna Textiles",
  "Padma Travels banner set revisions",
  "Monthly performance report draft",
  "Pixel check for Nodi Fashion once access arrives",
];

const teamDone = [
  "Finished the planned client delivery for today",
  "Reviewed feedback and updated the working files",
  "Shared progress with the team lead",
];
const teamUpcoming = ["Follow up on client feedback", "Prepare the next delivery"];

const items = (prefix: string, texts: string[]): ReportItem[] =>
  texts.map((text, index) => ({ id: `${prefix}:${index + 1}`, text }));

function roleName(roleId: string): string {
  return roles.find((role) => role.id === roleId)?.name ?? "";
}

interface SeedInput {
  employeeId: string;
  date: string;
  submittedAt: string;
  done: string[];
  upcoming: string[];
  dayNote: string;
  time: DailyReportV2["time"];
}

function report(input: SeedInput): DailyReportV2 {
  const employee = employees.find((item) => item.id === input.employeeId)!;
  const value: DailyReportV2 = {
    id: `${input.date}-${input.employeeId}`,
    kind: "daily",
    employeeId: input.employeeId,
    date: input.date,
    nameSnapshot: employee.fullName,
    usernameSnapshot: employee.username,
    roleSnapshot: roleName(employee.roleId),
    done: items("done", input.done),
    upcoming: items("next", input.upcoming),
    dayNote: input.dayNote,
    time: input.time,
    status: "submitted",
    submittedAt: input.submittedAt,
    sourceVersion: "seed",
  };
  value.pdf = {
    fileName: dailyPdfFileName(employee.username, input.date),
    contentHash: dailySnapshotHash(value),
    generatorVersion: PDF_GENERATOR,
  };
  return value;
}

/** November: the reports of the old upload fixtures, rebuilt as structured reports. */
function novemberReports(): DailyReportV2[] {
  const work = initialWork();
  return initialAdmin().reports.flatMap((legacy) => {
    if (!legacy.submittedAt) return [];
    const [submittedDate, submittedTime] = legacy.submittedAt.split("T");
    const submittedAt = dhakaInstant(submittedDate, submittedTime);
    const isRahim = legacy.employeeId === "IA-1024";
    const overtime = work.overtime
      .filter(
        (entry) =>
          entry.employeeId === legacy.employeeId && entry.date === legacy.date && entry.status === "approved",
      )
      .reduce((sum, entry) => sum + overtimeMinutes(entry), 0);
    const dayIndex = Number(legacy.date.slice(8));
    return [
      report({
        employeeId: legacy.employeeId,
        date: legacy.date,
        submittedAt,
        done: isRahim ? (doneByDate[legacy.date] ?? teamDone.slice(0, 2)) : teamDone,
        upcoming: isRahim ? [upcomingPool[dayIndex % 4], upcomingPool[(dayIndex + 1) % 4]] : teamUpcoming,
        dayNote:
          isRahim && legacy.date === "2026-11-03"
            ? "Nodi Fashion pixel check is blocked: waiting for website admin access."
            : "",
        time: buildTimeSnapshot({
          date: legacy.date,
          record: work.attendance.find(
            (item) => item.employeeId === legacy.employeeId && item.date === legacy.date,
          ),
          meetings: meetings.filter((item) => item.employeeId === legacy.employeeId),
          breaks: breaks.filter((item) => item.employeeId === legacy.employeeId),
          approvedOvertimeMinutes: overtime,
          now: submittedAt,
        }),
      }),
    ];
  });
}

/** October: a full closed month for Rahim, so monthly reports have real sources. */
function octoberReports(): DailyReportV2[] {
  const rahim = employees.find((item) => item.id === "IA-1024")!;
  const skipped = ["2026-10-14", "2026-10-27"];
  const clients = ["Shapla Foods", "Padma Travels", "Meghna Textiles", "Nodi Fashion"];
  return monthDates("2026-10")
    .filter((date) => isScheduledDay(rahim, date) && !skipped.includes(date))
    .map((date) => {
      const day = Number(date.slice(8));
      const client = clients[day % clients.length];
      const breakEntry: BreakEntry = {
        id: `seed-break:${date}`,
        employeeId: rahim.id,
        version: 2,
        startedAt: dhakaInstant(date, "13:30"),
        endedAt: dhakaInstant(date, day % 3 === 0 ? "14:15" : "14:05"),
      };
      const meeting: MeetingEntry = {
        id: `seed-meeting:${date}`,
        employeeId: rahim.id,
        date,
        title: `${client} weekly sync`,
        startAt: dhakaInstant(date, "11:00"),
        endAt: dhakaInstant(date, "11:40"),
        createdAt: dhakaInstant(date, "11:40"),
        updatedAt: dhakaInstant(date, "11:40"),
      };
      const overtime = day % 6 === 0 ? 60 : 0;
      // One report is a day late, so the Late status has an example.
      const submittedAt =
        date === "2026-10-20" ? dhakaInstant("2026-10-21", "09:20") : dhakaInstant(date, "19:40");
      return report({
        employeeId: rahim.id,
        date,
        submittedAt,
        done: [
          `${client} campaign checks and budget pacing`,
          `Creative brief sent for ${clients[(day + 1) % 4]}`,
        ].concat(day % 4 === 0 ? [`${client} monthly numbers shared with the client`] : []),
        upcoming: [`${clients[(day + 2) % 4]} audience refresh`, "Daily spend review"],
        dayNote: day === 12 ? "Meta billing was down for two hours; campaigns resumed by 3 PM." : "",
        time: buildTimeSnapshot({
          date,
          record: { date, checkIn: "09:55", checkOut: overtime ? "20:05" : "19:05" },
          meetings: day % 2 === 0 ? [meeting] : [],
          breaks: [breakEntry],
          approvedOvertimeMinutes: overtime,
          now: submittedAt,
        }),
      });
    });
}

let cache: DailyReportV2[] | undefined;

export function seedDailyReports(): DailyReportV2[] {
  cache ??= [...octoberReports(), ...novemberReports()];
  return cache;
}
