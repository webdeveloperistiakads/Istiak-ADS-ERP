import type { AttendanceStatus, ComplaintStatus, MonthlySummary, TaskStatus } from "@/types";
import type { MessageKey } from "@/lib/i18n";

export interface AttendanceDay {
  date: string;
  weeklyOff: boolean;
  records: { employeeId: string; status: AttendanceStatus }[];
}
export interface DashboardData {
  attendance: AttendanceDay[];
  summaries: MonthlySummary[];
  overtime: { employeeId: string; minutes: number; pending: boolean }[];
  tasks: {
    id: string;
    employeeId: string;
    title: MessageKey;
    when: MessageKey;
    due: string;
    status: TaskStatus;
  }[];
  activity: { employeeId: string; points: number; reason: MessageKey; when: string }[];
  complaints: { employeeId?: string; title: MessageKey; when: MessageKey; status: ComplaintStatus }[];
}
