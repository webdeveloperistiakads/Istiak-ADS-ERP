import { nowInstant } from "@/lib/clock";
import { t } from "@/lib/i18n";
import {
  type ComplaintFilter,
  filterComplaints,
  publicComplaint,
  resolutions,
  validities,
} from "@/lib/logic/complaints";
import type { ComplaintResolution, ComplaintValidity } from "@/types";
import type { Complaint } from "../admin-c-types";
import type { MentionAccount, Page, PublicComplaint } from "../phase8-types";
import { ApiError } from "../types";
import { readAdmin } from "./admin-c-store";
import { demoAccounts } from "./data/demo-accounts";
import { addNotice, PHASE8_KEY, readPhase8 } from "./phase8-store";
import { readPeople } from "./store";
import { commitMockRecords } from "./transaction";

const PAGE_SIZE = 10;
const ADMIN_KEY = "ia.mock.admin-c.v1";
const ADMIN_NAME = "Sadia Karim";

const labels = () => ({
  anonymous: t("dashboard.anonymous"),
  you: t("phase8.complaints.you"),
  youHidden: t("phase8.complaints.youHidden"),
});

/** Every account that can be @-tagged: all employees and the admins. */
export function mentionDirectory(): MentionAccount[] {
  const employees: MentionAccount[] = readPeople().employees.map((employee) => ({
    id: employee.id,
    username: employee.username,
    displayName: employee.fullName,
    role: "employee",
    active: true,
  }));
  const admins: MentionAccount[] = demoAccounts
    .filter((account) => account.role === "admin")
    .map((account) => ({
      id: account.username,
      username: account.username,
      displayName: ADMIN_NAME,
      role: "admin",
      active: true,
    }));
  return [...admins, ...employees].sort((a, b) => a.username.localeCompare(b.username));
}

/** Every company complaint, sanitized for one employee, newest first. */
export function publicComplaints(viewerId: string): PublicComplaint[] {
  const accounts = mentionDirectory();
  return readAdmin().complaints
    .map((complaint) => publicComplaint(complaint, viewerId, accounts, labels()))
    .sort((a, b) => b.raisedAt.localeCompare(a.raisedAt));
}

export function listPublicComplaints(
  viewerId: string,
  query: { filter?: ComplaintFilter; search?: string; page?: number } = {},
): Page<PublicComplaint> {
  const filter = query.filter ?? "all";
  if (!["all", "mine", "tagged"].includes(filter)) throw new ApiError(t("work.invalid"), 422, "validation");
  const matching = filterComplaints(publicComplaints(viewerId), viewerId, filter, query.search);
  const pages = Math.max(1, Math.ceil(matching.length / PAGE_SIZE));
  const page = Math.min(Math.max(1, Math.floor(query.page ?? 1)), pages);
  return {
    items: matching.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    total: matching.length,
    page,
    pageSize: PAGE_SIZE,
  };
}

export function getPublicComplaint(viewerId: string, id: string): PublicComplaint {
  const found = publicComplaints(viewerId).find((complaint) => complaint.id === id);
  if (!found) throw new ApiError(t("phase8.complaints.notFound"), 404, "not_found");
  return found;
}

/** Admin only: sets progress and validity together. No change means no audit entry and no notice. */
export function setComplaintStatus(
  id: string,
  input: { resolution: ComplaintResolution; validity: ComplaintValidity },
  adminUsername: string,
): Complaint {
  if (!resolutions.includes(input?.resolution) || !validities.includes(input?.validity)) {
    throw new ApiError(t("work.invalid"), 422, "validation");
  }
  const admin = readAdmin();
  const complaint = admin.complaints.find((item) => item.id === id);
  if (!complaint) throw new ApiError(t("phase8.complaints.notFound"), 404, "not_found");
  if (complaint.resolution === input.resolution && complaint.validity === input.validity) {
    return structuredClone(complaint);
  }

  complaint.events = [
    ...(complaint.events ?? []),
    {
      id: crypto.randomUUID(),
      complaintId: id,
      by: adminUsername,
      at: nowInstant(),
      fromResolution: complaint.resolution,
      toResolution: input.resolution,
      fromValidity: complaint.validity,
      toValidity: input.validity,
    },
  ];
  complaint.resolution = input.resolution;
  complaint.validity = input.validity;

  const phase8 = readPhase8();
  if (complaint.employeeId) {
    // The notice names the complaint and its new status only: nothing internal.
    addNotice(phase8, {
      id: `complaint-status:${id}:${complaint.events.length}`,
      to: complaint.employeeId,
      title: t("phase8.complaints.notice.status"),
      body: `${complaint.title} · ${t(`status.complaint.${input.resolution}`)} · ${t(`phase8.complaints.validity.${input.validity}`)}`,
    });
  }
  commitMockRecords({ [ADMIN_KEY]: admin, [PHASE8_KEY]: phase8 });
  return structuredClone(complaint);
}
