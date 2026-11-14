import { dhakaInstant } from "@/lib/logic/time";
import type { BreakEntry, LeaveRequest, MeetingEntry, Notice } from "../../phase8-types";

// Demo records for the Phase 8 workflows. Mock only.

const decided = { decidedBy: "sadia.karim" } as const;

export const leaveRequests: LeaveRequest[] = [
  // The existing "leave" days in the attendance fixtures are backed by approved requests.
  {
    id: "L-0001",
    employeeId: "IA-1009",
    from: "2026-11-01",
    to: "2026-11-14",
    type: "paid",
    reason: "Family wedding in Sylhet",
    status: "approved",
    requestedAt: "2026-10-26T05:10:00.000Z",
    decidedAt: "2026-10-27T04:30:00.000Z",
    ...decided,
  },
  {
    id: "L-0002",
    employeeId: "IA-1018",
    from: "2026-11-01",
    to: "2026-11-12",
    type: "paid",
    reason: "Recovering from surgery",
    status: "approved",
    requestedAt: "2026-10-28T06:00:00.000Z",
    decidedAt: "2026-10-28T09:15:00.000Z",
    ...decided,
  },
  {
    id: "L-0003",
    employeeId: "IA-1024",
    from: "2026-11-08",
    to: "2026-11-08",
    type: "paid",
    reason: "Cousin's wedding",
    status: "approved",
    requestedAt: "2026-11-04T07:20:00.000Z",
    decidedAt: "2026-11-04T10:05:00.000Z",
    ...decided,
  },
  {
    id: "L-0004",
    employeeId: "IA-1024",
    from: "2026-10-29",
    to: "2026-10-30",
    type: "paid",
    reason: "Trip to Cox's Bazar",
    status: "rejected",
    requestedAt: "2026-10-20T05:40:00.000Z",
    decidedAt: "2026-10-21T04:45:00.000Z",
    ...decided,
    decisionReason: "Campaign launch week. Please pick dates after 5 Nov.",
  },
  // Crosses a month boundary and a Friday (weekly off stays Off).
  {
    id: "L-0005",
    employeeId: "IA-1003",
    from: "2026-11-27",
    to: "2026-12-01",
    type: "paid",
    reason: "Visiting parents in Rajshahi",
    status: "pending",
    requestedAt: "2026-11-09T08:30:00.000Z",
  },
  {
    id: "L-0006",
    employeeId: "IA-1015",
    from: "2026-11-16",
    to: "2026-11-17",
    type: "paid",
    reason: "Passport renewal appointment",
    status: "pending",
    requestedAt: "2026-11-10T03:50:00.000Z",
  },
];

type MeetingRow = [
  employeeId: string,
  date: string,
  start: string,
  end: string,
  title: string,
  note?: string,
];

// Logged inside each day's attendance interval; none overlap a break.
const meetingRows: MeetingRow[] = [
  ["IA-1024", "2026-11-02", "10:30", "11:00", "Week kickoff with Digital Marketing"],
  [
    "IA-1024",
    "2026-11-03",
    "11:30",
    "12:15",
    "Shapla Foods ad set review",
    "Client asked for two more headline options.",
  ],
  ["IA-1024", "2026-11-04", "16:00", "16:40", "Meghna Textiles creative sign-off"],
  ["IA-1024", "2026-11-05", "12:00", "12:30", "Padma Travels audience research call"],
  [
    "IA-1024",
    "2026-11-07",
    "14:00",
    "15:00",
    "Winter campaign launch planning",
    "Budget split agreed: 60% Meta, 40% Google.",
  ],
  ["IA-1024", "2026-11-09", "11:00", "11:45", "Campaign review with Nabila"],
  ["IA-1024", "2026-11-09", "15:00", "15:30", "Nodi Fashion product feed handover"],
  ["IA-1024", "2026-11-10", "10:00", "10:30", "Padma Travels weekly sync"],
  ["IA-1003", "2026-11-09", "11:00", "11:45", "Campaign review with Nabila"],
  ["IA-1007", "2026-11-09", "12:00", "12:40", "Brand refresh critique"],
  ["IA-1015", "2026-11-09", "14:00", "14:30", "Sprint planning"],
];

export const meetings: MeetingEntry[] = meetingRows.map(
  ([employeeId, date, start, end, title, note], index) => ({
    id: `M-${String(index + 1).padStart(4, "0")}`,
    employeeId,
    date,
    title,
    startAt: dhakaInstant(date, start),
    endAt: dhakaInstant(date, end),
    note,
    createdAt: dhakaInstant(date, end),
    updatedAt: dhakaInstant(date, end),
  }),
);

type BreakRow = [
  employeeId: string,
  date: string,
  start: string,
  end?: string,
  endedBy?: string,
  endReason?: string,
];

// Stopped lunch breaks, one the admin ended, and two running at the mock time
// (11:30 AM): one under an hour and one over it, which the admin sees flagged.
const breakRows: BreakRow[] = [
  ["IA-1024", "2026-11-02", "13:30", "14:00"],
  ["IA-1024", "2026-11-03", "13:30", "14:45", "sadia.karim", "Left running after lunch."],
  ["IA-1024", "2026-11-04", "13:15", "14:00"],
  ["IA-1024", "2026-11-05", "13:30", "14:00"],
  ["IA-1024", "2026-11-07", "13:20", "13:55"],
  ["IA-1024", "2026-11-07", "17:00", "17:15"],
  ["IA-1024", "2026-11-09", "13:30", "14:10"],
  ["IA-1003", "2026-11-09", "13:30", "14:15"],
  ["IA-1015", "2026-11-09", "14:30", "15:10"],
  ["IA-1007", "2026-11-10", "10:20"],
  ["IA-1013", "2026-11-10", "11:10"],
];

export const breaks: BreakEntry[] = breakRows.map(
  ([employeeId, date, start, end, endedBy, endReason], index) => ({
    id: `B-${String(index + 1).padStart(4, "0")}`,
    employeeId,
    startedAt: dhakaInstant(date, start),
    endedAt: end ? dhakaInstant(date, end) : undefined,
    endedBy,
    endReason,
    // Rahim's 75-minute break on 3 Nov was reminded at the one-hour mark.
    remindedAt: endedBy ? dhakaInstant(date, "14:30") : undefined,
    version: end ? 2 : 1,
  }),
);

// Workflow notifications start empty so the unread counts from the design stay as drawn.
export const notices: Notice[] = [];
