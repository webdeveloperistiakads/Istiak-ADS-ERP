import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Complaint } from "../admin-c-types";
import type { MentionAccount } from "../phase8-types";
import {
  complaintCounts,
  filterComplaints,
  insertMention,
  mentionQuery,
  mentionRecipients,
  migrateComplaint,
  publicComplaint,
  searchAccounts,
  unresolvedCount,
} from "@/lib/logic/complaints";
import { readAdmin } from "./admin-c-store";
import { mockAdapter as api } from "./mock-adapter";
import { readPhase8 } from "./phase8-store";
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

const labels = { anonymous: "Anonymous", you: "You", youHidden: "You (hidden)" };
const accounts: MentionAccount[] = [
  { id: "sadia.karim", username: "sadia.karim", displayName: "Sadia Karim", role: "admin", active: true },
  { id: RAHIM, username: "rahim.uddin", displayName: "Rahim Uddin", role: "employee", active: true },
  { id: OTHER, username: "nusrat.jahan", displayName: "Nusrat Jahan", role: "employee", active: true },
  { id: "IA-1099", username: "old.account", displayName: "Old Account", role: "employee", active: false },
];

const complaint: Complaint = {
  id: "C-1",
  title: "Access",
  category: "Tools & access",
  employeeId: RAHIM,
  taggedIds: [OTHER, "sadia.karim"],
  hideName: true,
  raisedAt: "2026-11-10T11:30",
  resolution: "review",
  validity: "unassessed",
  messages: [
    { id: "1", author: "Rahim Uddin", body: "Expired again", time: "11:30", internal: false },
    { id: "2", author: "Sadia Karim", body: "On it", time: "12:00", internal: false },
    { id: "3", author: "Sadia Karim", body: "Private note about Rahim", time: "12:05", internal: true },
    { id: "4", author: "Rahim Uddin", body: "Thanks", time: "12:30", internal: false },
  ],
};

beforeEach(() => {
  stubSession();
});
afterEach(() => vi.unstubAllGlobals());

describe("complaint visibility and anonymity", () => {
  const view = (viewerId: string, source = complaint) => publicComplaint(source, viewerId, accounts, labels);

  it("shows the complaint to an untagged employee", () => {
    const seen = view("IA-1001");
    expect(seen).toMatchObject({ id: "C-1", title: "Access", body: "Expired again", mine: false });
    expect(seen.tagged.map((item) => item.username)).toEqual(["nusrat.jahan", "sadia.karim"]);
  });

  it("hides the author's name from everyone else, in the complaint and in their messages", () => {
    for (const viewer of [OTHER, "IA-1001"]) {
      const seen = view(viewer);
      expect(seen.authorLabel).toBe("Anonymous");
      expect(seen.messages.map((message) => message.authorLabel)).toEqual([
        "Anonymous",
        "Sadia Karim",
        "Anonymous",
      ]);
      const text = JSON.stringify(seen);
      expect(text).not.toContain("Rahim");
      expect(text).not.toContain(RAHIM);
      expect(text).not.toContain("rahim.uddin");
    }
    expect(view(RAHIM)).toMatchObject({ mine: true, authorLabel: "You (hidden)" });
    expect(view(RAHIM).messages[0].authorLabel).toBe("You (hidden)");
  });

  it("shows the real name when it is not hidden", () => {
    const named = { ...complaint, hideName: false };
    expect(view(OTHER, named).authorLabel).toBe("Rahim Uddin");
    expect(view(RAHIM, named).authorLabel).toBe("You");
    // A complaint with no author on record is anonymous to everyone.
    expect(view(OTHER, { ...named, employeeId: undefined }).authorLabel).toBe("Anonymous");
  });

  it("never lets an internal note, or a hint that one exists, leave the admin view", () => {
    for (const viewer of [RAHIM, OTHER, "IA-1001"]) {
      const seen = view(viewer);
      const text = JSON.stringify(seen);
      expect(seen.messages).toHaveLength(3);
      expect(text).not.toContain("Private note");
      expect(text).not.toContain("internal");
    }
  });

  it("filters All, Mine and Tagged, and searches the text", () => {
    const other = {
      ...complaint,
      id: "C-2",
      title: "Chair",
      employeeId: OTHER,
      taggedIds: [RAHIM],
      hideName: false,
    };
    const list = [view(RAHIM), publicComplaint(other, RAHIM, accounts, labels)];
    expect(filterComplaints(list, RAHIM, "all")).toHaveLength(2);
    expect(filterComplaints(list, RAHIM, "mine").map((item) => item.id)).toEqual(["C-1"]);
    expect(filterComplaints(list, RAHIM, "tagged").map((item) => item.id)).toEqual(["C-2"]);
    expect(filterComplaints(list, RAHIM, "all", " chair ").map((item) => item.id)).toEqual(["C-2"]);
  });
});

describe("@-mentions", () => {
  it("finds the @ token before the caret", () => {
    expect(mentionQuery("Please ask @nus", 15)).toEqual({ query: "nus", start: 11 });
    expect(mentionQuery("@", 1)).toEqual({ query: "", start: 0 });
    expect(mentionQuery("mail me at a@b", 14)).toBeNull();
    expect(mentionQuery("@nusrat done", 12)).toBeNull();
    expect(mentionQuery("@nus later", 4)).toEqual({ query: "nus", start: 0 });
  });

  it("lists every account by username, including admins, minus those already tagged", () => {
    expect(searchAccounts(accounts, "", []).map((item) => item.username)).toEqual([
      "sadia.karim",
      "rahim.uddin",
      "nusrat.jahan",
      "old.account",
    ]);
    expect(searchAccounts(accounts, "sad", []).map((item) => item.role)).toEqual(["admin"]);
    expect(searchAccounts(accounts, "jah", []).map((item) => item.username)).toEqual(["nusrat.jahan"]);
    expect(searchAccounts(accounts, "", [RAHIM, OTHER], 1)).toHaveLength(1);
    expect(searchAccounts(accounts, "nus", [OTHER])).toEqual([]);
  });

  it("inserts the username in place of the typed token", () => {
    expect(insertMention("Please ask @nus about it", 15, "nusrat.jahan")).toEqual({
      text: "Please ask @nusrat.jahan  about it",
      caret: 25,
    });
    expect(insertMention("no token", 8, "x")).toEqual({ text: "no token", caret: 8 });
  });

  it("notifies active tagged accounts once, never the author or inactive accounts", () => {
    const recipients = mentionRecipients([OTHER, RAHIM, "sadia.karim", "IA-1099"], RAHIM, accounts);
    expect(recipients.map((item) => item.id)).toEqual(["sadia.karim", OTHER]);
  });
});

describe("complaint status rules", () => {
  it("migrates the old single status", () => {
    const legacy = (status: "open" | "in_review" | "resolved") =>
      migrateComplaint({
        ...complaint,
        resolution: undefined,
        validity: undefined,
        status,
      } as unknown as Complaint);
    expect(legacy("open")).toMatchObject({ resolution: "review", validity: "unassessed" });
    expect(legacy("in_review")).toMatchObject({ resolution: "review", validity: "unassessed" });
    expect(legacy("resolved")).toMatchObject({ resolution: "resolved", validity: "unassessed" });
    expect("status" in legacy("open")).toBe(false);
    // Already migrated data is left alone.
    expect(migrateComplaint({ ...complaint, resolution: "unsolved", validity: "valid" })).toMatchObject({
      resolution: "unsolved",
      validity: "valid",
    });
  });

  it("counts Review and Unsolved as unresolved, whatever the validity", () => {
    const list = readAdmin().complaints;
    expect(complaintCounts(list)).toEqual({ review: 6, resolved: 18, unsolved: 1 });
    expect(unresolvedCount(list)).toBe(7);
  });

  it("allows all nine combinations, including reopening", async () => {
    await signIn("admin");
    const id = "C-0142";
    for (const resolution of ["resolved", "unsolved", "review"] as const) {
      for (const validity of ["valid", "invalid", "unassessed"] as const) {
        const saved = await api.complaints.setStatus(id, { resolution, validity });
        expect(saved).toMatchObject({ resolution, validity });
      }
    }
    expect(readAdmin().complaints.find((item) => item.id === id)?.events).toHaveLength(9);
  }, 20_000);

  it("ignores a no-op, validates input and notifies the author on a real change", async () => {
    await signIn("admin");
    const before = readAdmin().complaints.find((item) => item.id === "C-0142")!;
    const same = await api.complaints.setStatus("C-0142", {
      resolution: before.resolution,
      validity: before.validity,
    });
    expect(same.events ?? []).toHaveLength(0);
    expect(readPhase8().notices.some((notice) => notice.id.startsWith("complaint-status:C-0142"))).toBe(
      false,
    );

    const bad = { resolution: "closed", validity: "valid" } as unknown as Parameters<
      typeof api.complaints.setStatus
    >[1];
    await expectStatus(() => api.complaints.setStatus("C-0142", bad), 422);
    await expectStatus(
      () => api.complaints.setStatus("C-9999", { resolution: "resolved", validity: "valid" }),
      404,
    );

    const changed = await api.complaints.setStatus("C-0142", { resolution: "resolved", validity: "valid" });
    expect(changed.events?.[0]).toMatchObject({
      by: "sadia.karim",
      fromResolution: "review",
      toResolution: "resolved",
      toValidity: "valid",
    });
    const notices = readPhase8().notices.filter((notice) => notice.id.startsWith("complaint-status:C-0142"));
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({ to: before.employeeId });
    expect(notices[0].body).toContain("Resolved");
  });

  it("refuses the retired admin command", async () => {
    await signIn("admin");
    const retired = { kind: "complaintStatus", id: "C-0142", status: "resolved" } as unknown as Parameters<
      typeof api.admin.execute
    >[0];
    await expectStatus(() => api.admin.execute(retired), 422);
  });
});

describe("complaints API", () => {
  const value = {
    subject: "Projector is broken",
    category: "Facilities",
    body: "@nusrat.jahan can confirm.",
    taggedIds: [OTHER, OTHER, "sadia.karim", RAHIM, "IA-9999"],
    hideName: true,
  };

  it("checks access on every method", async () => {
    await expectEmployeeOnly([() => api.complaints.listPublic(), () => api.complaints.getPublic("C-0142")]);
    await expectAdminOnly([
      () => api.complaints.setStatus("C-0142", { resolution: "resolved", validity: "valid" }),
    ]);
    await expectSignedIn([() => api.complaints.mentionAccounts()]);
  });

  it("lists every company complaint for any employee, ten per page, without private fields", async () => {
    await signIn("employee");
    const first = await api.complaints.listPublic();
    expect(first).toMatchObject({ total: 25, page: 1, pageSize: 10 });
    expect(first.items).toHaveLength(10);
    expect((await api.complaints.listPublic({ page: 3 })).items).toHaveLength(5);
    const mine = await api.complaints.listPublic({ filter: "mine" });
    expect(mine.total).toBeGreaterThan(0);
    expect(mine.items.every((item) => item.mine)).toBe(true);
    const text = JSON.stringify([
      first,
      await api.complaints.listPublic({ page: 2 }),
      await api.complaints.listPublic({ page: 3 }),
    ]);
    for (const secret of ["employeeId", "hideName", "internal", "baseSalary", "events"]) {
      expect(text).not.toContain(secret);
    }
    await expectStatus(() => api.complaints.getPublic("C-9999"), 404);
    await expectStatus(() => api.complaints.listPublic({ filter: "everything" as "all" }), 422);
  });

  it("lets everyone, including the admin, read the mention directory with usernames only", async () => {
    await signIn("employee");
    const directory = await api.complaints.mentionAccounts();
    expect(directory).toHaveLength(28);
    expect(
      directory.filter((account) => account.role === "admin").map((account) => account.username),
    ).toEqual(["sadia.karim"]);
    expect(Object.keys(directory[0]).sort()).toEqual(["active", "displayName", "id", "role", "username"]);
    await signIn("admin");
    await expect(api.complaints.mentionAccounts()).resolves.toHaveLength(28);
  });

  it("sends a complaint: tags are cleaned, tagged people are notified once, the name stays hidden", async () => {
    await signIn("employee");
    await api.me.execute({ kind: "saveComplaintDraft", value });
    expect(readPhase8().notices.some((notice) => notice.id.startsWith("complaint-"))).toBe(false);

    await api.me.execute({ kind: "sendComplaint", value });
    const saved = readAdmin().complaints[0];
    expect(saved).toMatchObject({
      employeeId: RAHIM,
      taggedIds: [OTHER, "sadia.karim"],
      hideName: true,
      resolution: "review",
      validity: "unassessed",
    });
    const notices = readPhase8().notices.filter((notice) => notice.id.includes(saved.id));
    expect(notices.map((notice) => notice.to).sort()).toEqual([OTHER, "admin"].sort());
    // The tagged colleague's notification does not reveal the hidden author.
    const tagNotice = notices.find((notice) => notice.to === OTHER)!;
    expect(tagNotice.body).toContain("Anonymous");
    expect(JSON.stringify(notices)).not.toContain("Rahim");

    const own = await api.complaints.getPublic(saved.id);
    expect(own).toMatchObject({ mine: true, authorLabel: "You (hidden)" });
    expect(
      (await api.complaints.listPublic({ filter: "tagged" })).items.some((item) => item.id === saved.id),
    ).toBe(false);
  });

  it("keeps internal notes admin-only and status changes admin-only", async () => {
    await signIn("admin");
    await api.admin.execute({ kind: "reply", id: "C-0142", body: "Vendor is unreliable", internal: true });
    await api.admin.execute({ kind: "reply", id: "C-0142", body: "Technician booked", internal: false });
    const adminView = (await api.admin.get()).complaints.find((item) => item.id === "C-0142")!;
    expect(adminView.messages.some((message) => message.body === "Vendor is unreliable")).toBe(true);
    expect(adminView.employeeId).toBeDefined();

    await signIn("employee");
    const seen = await api.complaints.getPublic("C-0142");
    expect(seen.messages.some((message) => message.body === "Technician booked")).toBe(true);
    expect(JSON.stringify(seen)).not.toContain("Vendor is unreliable");
    expect(JSON.stringify(await api.me.get())).not.toContain("Vendor is unreliable");
    await expectStatus(
      () => api.complaints.setStatus("C-0142", { resolution: "resolved", validity: "valid" }),
      403,
    );
    await expectStatus(() => api.admin.get(), 403);
  });
});
