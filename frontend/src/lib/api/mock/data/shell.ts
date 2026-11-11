import type { AppNotification, ShellStatus, UserRole } from "@/types";

export const shellStatus: ShellStatus = {
  scannerOnline: true,
  lastSync: "17:20",
  openComplaints: 4,
};

// The PDF shows only the unread counts (admin 3, employee 2). The items below
// are written from events that appear elsewhere in the PDF.
export const notifications: Record<UserRole, AppNotification[]> = {
  admin: [
    { id: "N-A1", title: "New complaint · Facilities", body: "AC in editing room not working — Tasnim Rahman", when: "35 min ago", read: false },
    { id: "N-A2", title: "Overtime waiting approval", body: "4 entries need a decision before points are awarded", when: "2 h ago", read: false },
    { id: "N-A3", title: "2FA not set", body: "Jannatul Ferdous has not turned on 2-step verification", when: "Today", read: false },
    { id: "N-A4", title: "Daily reports · Mon 9 Nov", body: "22 of 27 submitted, 5 missing", when: "Yesterday", read: true },
  ],
  employee: [
    { id: "N-E1", title: "+3 points", body: "Client praised monthly report — Padma Travels", when: "Today", read: false },
    { id: "N-E2", title: "Task due today", body: "Pixel event check — Nodi Fashion, 6:00 PM", when: "Today", read: false },
    { id: "N-E3", title: "Late check-in", body: "9 Nov, 10:12 AM · 1 more late = 1 day salary cut", when: "Mon 9 Nov", read: true },
  ],
};
