import type { AdminData, AiReport, Complaint, LegacyComplaintStatus } from "@/lib/api/admin-c-types";
import { migrateComplaint } from "@/lib/logic/complaints";

/** Fixture rows keep the PDF's single status; `demoStatus` turns it into the Phase 8 model. */
type LegacyComplaint = Omit<Complaint, "resolution" | "validity"> & { status: LegacyComplaintStatus };

// Demo coverage of both status dimensions (progress and validity).
const demoStatus: Record<
  string,
  Partial<Pick<Complaint, "resolution" | "validity" | "hideName" | "taggedIds">>
> = {
  "C-0142": { validity: "valid" },
  "C-0141": { resolution: "unsolved", validity: "valid" },
  "C-0140": { validity: "invalid" },
  "C-0139": { hideName: true, taggedIds: ["sadia.karim", "IA-1024"] },
  "C-0138": { validity: "valid" },
  "C-0137": { validity: "invalid" },
};

function toComplaint(legacy: LegacyComplaint): Complaint {
  return { ...migrateComplaint(legacy as unknown as Complaint), ...demoStatus[legacy.id] };
}
import { employees, settings } from "./organization";

export function initialAdmin(): AdminData {
  const orderedIds = ["IA-1024", "IA-1001", "IA-1002", "IA-1003", "IA-1015", "IA-1013", "IA-1011", "IA-1019"];
  const roster = [
    ...orderedIds.map((id) => employees.find((employee) => employee.id === id)!),
    ...employees.filter((employee) => !orderedIds.includes(employee.id)),
  ];
  const reports = ["2026-11-08", "2026-11-09", "2026-11-10"].flatMap((date) =>
    roster.map((employee, index) => ({
      id: date + "-" + employee.id,
      employeeId: employee.id,
      date,
      submittedAt:
        index >= 22
          ? undefined
          : date === "2026-11-09" && [6, 7, 21].includes(index)
            ? "2026-11-10T" + (index === 6 ? "09:15" : "10:02")
            : date + "T" + (["21:42", "20:05", "21:58", "19:31", "23:12", "19:20"][index] ?? "21:10"),
      sizeMb: [1.8, 2.6, 1.2, 0.9, 1.1, 3.4, 0.6, 0.8][index] ?? 1.2,
      pages: [
        [
          "Shapla Foods — winter campaign",
          "Launched 4 winter ad sets. CTR 2.1%.",
          "Nodi Fashion — pixel check",
          "Waiting for website admin access.",
          "Tomorrow: retargeting audiences for Meghna Textiles.",
        ],
        [
          "Completed work",
          "Reviewed campaign delivery and client feedback.",
          "Shared progress with the team.",
        ],
        ["Tomorrow", "Follow up on access blockers.", "Prepare the next client delivery."],
      ],
      summary:
        employee.id === "IA-1024"
          ? "Launched 4 winter ad sets for Shapla Foods (CTR 2.1%). Nodi Fashion pixel check blocked: waiting for website admin access. Plans retargeting audiences for Meghna Textiles tomorrow."
          : "Completed client delivery work and documented progress. Follow-up tasks and client feedback are recorded for tomorrow.",
    })),
  );
  // Rahim Uddin's own history from the "Daily report" page of the PDF:
  // today is still open, 8 Nov was a leave day, 5 Nov is missing.
  const rahimSubmitted: Record<string, [time: string, sizeMb: number] | null> = {
    "2026-11-01": ["19:48", 1.1],
    "2026-11-02": ["21:10", 1.9],
    "2026-11-03": ["20:55", 1.2],
    "2026-11-04": ["23:20", 1.4],
    "2026-11-05": null,
    "2026-11-07": ["22:15", 2.1],
    "2026-11-08": null,
    "2026-11-10": null,
  };
  const rahimTemplate = reports.find((report) => report.employeeId === "IA-1024")!;
  for (const [date, submitted] of Object.entries(rahimSubmitted)) {
    const row = {
      ...rahimTemplate,
      id: date + "-IA-1024",
      date,
      submittedAt: submitted ? date + "T" + submitted[0] : undefined,
      sizeMb: submitted ? submitted[1] : rahimTemplate.sizeMb,
    };
    const index = reports.findIndex((report) => report.id === row.id);
    if (index < 0) reports.push(row);
    else reports[index] = row;
  }
  const complaints: LegacyComplaint[] = [
    {
      id: "C-0142",
      title: "AC in editing room not working",
      category: "Facilities",
      employeeId: "IA-1016",
      taggedIds: ["IA-1002", "IA-1019"],
      raisedAt: "2026-11-10T16:50",
      status: "open",
      messages: [
        {
          id: "M1",
          author: "Tasnim Rahman",
          body: "The AC in the editing room has been off since lunch. It's 31°C inside and two render machines shut down from heat. @Tanvir Ahmed and @Imran Kabir are working here too.",
          time: "16:50",
          internal: false,
        },
        {
          id: "M2",
          author: "Tanvir Ahmed",
          body: "Confirming. We moved the Shapla Foods export to the meeting room for now.",
          time: "17:02",
          internal: false,
        },
        {
          id: "M3",
          author: "Sadia Karim",
          body: "Called Hasan Electric, technician can come at 6:30 PM.",
          time: "17:10",
          internal: true,
        },
      ],
    },
    {
      id: "C-0143",
      title: "Meeting room double-booked again",
      category: "Workplace",
      taggedIds: [],
      raisedAt: "2026-11-09T15:00",
      status: "open",
      messages: [
        {
          id: "M4",
          author: "Anonymous",
          body: "Third time this week. Client call had to move to the stairs. Please keep a shared booking calendar.",
          time: "15:00",
          internal: false,
        },
      ],
    },
    {
      id: "C-0144",
      title: "Projector remote missing",
      category: "Facilities",
      employeeId: "IA-1015",
      taggedIds: [],
      raisedAt: "2026-11-09T10:00",
      status: "open",
      messages: [
        {
          id: "M5",
          author: "Arif Chowdhury",
          body: "Conference room projector remote has been missing since Thursday.",
          time: "10:00",
          internal: false,
        },
      ],
    },
    {
      id: "C-0145",
      title: "Lunch allowance not added",
      category: "Salary",
      employeeId: "IA-1013",
      taggedIds: [],
      raisedAt: "2026-11-08T12:00",
      status: "open",
      messages: [
        {
          id: "M6",
          author: "Jannatul Ferdous",
          body: "October lunch allowance is missing from my salary slip.",
          time: "12:00",
          internal: false,
        },
      ],
    },
    ...[
      ["Overtime hours not counted on 7 Nov", "IA-1015"],
      ["Need second monitor for design work", "IA-1013"],
      ["Overtime on 4 Nov shows 0 points", "IA-1024"],
    ].map(([title, employeeId], index): LegacyComplaint => ({
      id: "C-01" + (41 - index),
      title,
      category: index === 1 ? "Facilities" : "Salary",
      employeeId,
      taggedIds: [],
      raisedAt: employeeId === "IA-1024" ? "2026-11-05T11:00" : "2026-11-09T11:00",
      status: "in_review",
      messages: [
        {
          id: "MR" + index,
          author: employees.find((employee) => employee.id === employeeId)!.fullName,
          body: title + ". Please check this when possible.",
          time: "11:00",
          internal: false,
        },
        ...(employeeId === "IA-1024"
          ? [
              {
                id: "MR" + index + "-reply",
                author: "Sadia Karim",
                body: "Checking with the overtime rule",
                time: "15:20",
                internal: false,
              },
            ]
          : []),
      ],
    })),
    // Rahim Uddin's two resolved complaints from the "Complaint zone" page of the PDF.
    // They take the place of two filler rows below, so the inbox total stays 18.
    {
      id: "C-0138",
      title: "Wi-Fi drops on 3rd floor",
      category: "Facilities",
      employeeId: "IA-1024",
      taggedIds: ["IA-1011"],
      raisedAt: "2026-11-02T12:10",
      status: "resolved",
      messages: [
        {
          id: "MW1",
          author: "Rahim Uddin",
          body: "The Wi-Fi on the 3rd floor drops every few minutes. Uploads to Ads Manager keep failing.",
          time: "12:10",
          internal: false,
        },
        {
          id: "MW2",
          author: "Sadia Karim",
          body: "Resolved 6 Nov · new router installed",
          time: "14:00",
          internal: false,
        },
      ],
    },
    {
      id: "C-0129",
      title: "Desk chair broken",
      category: "Facilities",
      employeeId: "IA-1024",
      taggedIds: [],
      raisedAt: "2026-10-14T10:30",
      status: "resolved",
      messages: [
        {
          id: "MD1",
          author: "Rahim Uddin",
          body: "The gas lift on my desk chair is broken and it keeps sinking.",
          time: "10:30",
          internal: false,
        },
        {
          id: "MD2",
          author: "Sadia Karim",
          body: "Resolved 16 Oct",
          time: "11:00",
          internal: false,
        },
      ],
    },
    ...Array.from(
      {
        length: 18,
      },
      (_, index): LegacyComplaint => ({
        id: "C-0" + (138 - index),
        title:
          index === 0
            ? "Wi-Fi drops on 3rd floor"
            : ["Desk chair repair", "Scanner punch correction", "Meeting room equipment"][index % 3],
        category: "Facilities",
        employeeId: employees[index % employees.length].id,
        taggedIds: [],
        raisedAt: "2026-11-06T10:00",
        status: "resolved",
        messages: [
          {
            id: "MS" + index,
            author: "Sadia Karim",
            body: "Resolved after checking with the team.",
            time: "14:00",
            internal: false,
          },
        ],
      }),
    ).filter((_, index) => index !== 0 && index !== 9),
  ];
  const departmentScores = [86, 84, 79, 74, 69];
  const departmentIds = [
    "video-editing",
    "graphic-design",
    "digital-marketing",
    "sales-content",
    "web-development",
  ];
  const aiReports: AiReport[] = [
    {
      id: "week-44",
      period: "weekly",
      label: "Week 44 · 25–31 Oct",
      from: "2026-10-25",
      to: "2026-10-31",
    },
    {
      id: "week-45",
      period: "weekly",
      label: "Week 45 · 1–7 Nov",
      from: "2026-11-01",
      to: "2026-11-07",
    },
    {
      id: "month-11",
      period: "monthly",
      label: "November 2026 · so far",
      from: "2026-11-01",
      to: "2026-11-10",
    },
  ].map((period, index) => ({
    ...period,
    period: period.period as AiReport["period"],
    summary:
      index === 0
        ? "Team productivity reached 74. The team completed 35 tasks; 10 late check-ins affected delivery. Follow up on client access and report quality."
        : index === 2
          ? "November's mock productivity score is 77. Campaign delivery and reporting remain steady across the month. Late check-ins and client-access blockers need attention."
          : "Team productivity rose to 78 (+4), the best week this quarter, driven by Video Editing and Graphic Design finishing client work early. Lateness is the main drag: 13 late check-ins, 9 of them on Saturday and Sunday mornings. Web Development has 2 tasks blocked on client access for more than 3 days.",
    suggestions: ["Remind Sat/Sun start time", "Chase Padma Travels access", "Recognise Tanvir Ahmed"],
    departments: departmentIds.map((departmentId, i) => ({
      departmentId,
      score: departmentScores[i] - (index === 0 ? 4 : index === 2 ? 1 : 0),
      previous: departmentScores[i] - [7, 5, 3, 1, -2][i],
    })),
    trend: [68, 70, 69, 72, 71, 74, 74, 78].map((score, i) => ({
      label: "W" + (38 + i),
      score: score - (index === 0 ? 4 : index === 2 ? 1 : 0),
    })),
    tasks: Array.from(
      {
        length: index === 0 ? 35 : index === 2 ? 70 : 41,
      },
      (_, i) => ({
        id: "T" + i,
        onTime: i < (index === 0 ? 29 : index === 2 ? 61 : 35),
      }),
    ),
    submittedReports: index === 0 ? 136 : index === 2 ? 244 : 142,
    expectedReports: index === 2 ? 273 : 156,
    lateEvents: Array.from(
      {
        length: index === 0 ? 10 : index === 2 ? 20 : 13,
      },
      (_, i) => "L" + i,
    ),
    highlights: [
      {
        employeeId: "IA-1002",
        title: "Tanvir Ahmed · score 92",
        body: "Delivered 2 reels a day early; overtime used for client revisions, not rework.",
      },
      {
        employeeId: "IA-1001",
        title: "Nusrat Jahan · score 90",
        body: "Perfect attendance; 11 creatives approved on first review.",
      },
      {
        employeeId: "IA-1003",
        title: "Farhana Akter · score 87",
        body: "Campaign reports now include ROAS per ad set; clients replied faster.",
      },
    ],
    attention: [
      {
        employeeId: "IA-1019",
        title: "Imran Kabir · score 54",
        body: "4 late check-ins and 2 late reports. Reports are short and repeat the same tasks.",
      },
      {
        employeeId: "IA-1007",
        title: "Web Development · 2 blocked tasks",
        body: "Padma Travels booking page waiting on client server access since 4 Nov.",
      },
      {
        employeeId: "IA-1016",
        title: "Tasnim Rahman · 1 absence, no punch",
        body: "No leave request for 9 Nov. Worth a quick check-in.",
      },
    ],
  }));
  return {
    settings: {
      ...settings,
      phone: "+880 1XXX-XXXXXX",
      address: "Uttara, Dhaka",
      lateKpiEnabled: true,
      syncInterval: 5,
      stellarKey: "mock-stellar-key-not-a-real-credential",
      notifications: {
        points: true,
        complaints: true,
        overtime: true,
      },
    },
    salaryHistory: [],
    increments: [
      {
        id: "I-R1",
        employeeId: "IA-1024",
        effectiveDate: "2026-01-01",
        amount: 4000,
        reason: "Annual increment",
      },
      {
        id: "I-R2",
        employeeId: "IA-1024",
        effectiveDate: "2025-07-01",
        amount: 4000,
        reason: "Probation confirmed",
      },
      ...[
        ["IA-1001", 5000],
        ["IA-1007", 6000],
        ["IA-1003", 4000],
        ["IA-1015", 3000],
        ["IA-1002", 4000],
        ["IA-1013", 3000],
        ["IA-1009", 2000],
        ["IA-1011", 2000],
      ].map(([employeeId, amount], index) => ({
        id: "I-" + index,
        employeeId: String(employeeId),
        amount: Number(amount),
        effectiveDate: index % 2 === 0 ? "2026-07-01" : "2026-01-01",
        reason: "Annual increment",
      })),
    ],
    // Rahim's earlier months. Deducted counts are the PDF's (−2, −4, −3); earned
    // counts keep each month's net at the PDF's paid salary (33,200 / 32,700 / 34,100).
    historicalPoints: (
      [
        ["08", 14, 2],
        ["09", 11, 4],
        ["10", 24, 3],
      ] as const
    ).flatMap(([month, earned, deducted], index) => [
      {
        id: "H-" + index,
        employeeId: "IA-1024",
        date: "2026-" + month + "-28",
        points: earned,
        reason: "Approved monthly KPI rewards",
        source: {
          kind: "rule" as const,
          ruleName: "Monthly KPI rewards",
        },
      },
      {
        id: "H-" + index + "-D",
        employeeId: "IA-1024",
        date: "2026-" + month + "-28",
        points: -deducted,
        reason: "Monthly KPI deductions",
        source: {
          kind: "rule" as const,
          ruleName: "Monthly KPI deductions",
        },
      },
    ]),
    reports,
    complaints: complaints.map(toComplaint),
    aiReports,
    resets: [],
    finalized: [],
    security: employees.map((employee) => ({
      employeeId: employee.id,
      backupCodesLeft: employee.twoFactor === "not_set" ? 0 : employee.id === "IA-1016" ? 1 : 8,
      lastLogin: employee.twoFactor === "not_set" ? undefined : "2026-11-10T09:53",
    })),
    devices: mockDevices,
    stellar: mockStellar,
  };
}

/** Scanner devices as the server derives them from imported test punches. */
export const mockDevices: AdminData["devices"] = [
  { id: "GATE-1", punches: 412, lastPunch: "2026-11-10T11:18:00.000Z" },
  { id: "GATE-2", punches: 198, lastPunch: "2026-11-10T11:11:00.000Z" },
];

export const mockStellar: AdminData["stellar"] = {
  provider: "test_data",
  account: "",
  credentialSet: false,
  baseUrl: "",
  lastSync: { status: "succeeded", at: "2026-11-10T05:20:00.000Z", inserted: 12 },
};
