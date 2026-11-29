// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sidebarNav } from "@/components/shell/nav";
import { manualContent, manualFor, parseInline, searchManual } from "./logic";
import { ManualScreen, ManualTopicScreen } from "./manual-screen";

const nav = vi.hoisted(() => ({ query: "", push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => nav,
  useSearchParams: () => new URLSearchParams(nav.query),
}));

const topics = (groups = manualContent) => groups.flatMap((group) => group.topics);
const ids = (groups = manualContent) => topics(groups).map((topic) => topic.id);

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
  nav.query = "";
  window.history.replaceState(null, "", "/");
});

describe("manual content", () => {
  it("has unique topic ids, known roles and working related links", () => {
    expect(new Set(ids()).size).toBe(ids().length);
    for (const topic of topics()) {
      expect(topic.audience.every((role) => role === "admin" || role === "employee")).toBe(true);
      for (const related of topic.related) expect(ids()).toContain(related);
    }
  });

  it("is linked from the Support group of both sidebars", () => {
    for (const [role, href] of [
      ["admin", "/admin/manual/"],
      ["employee", "/me/manual/"],
    ] as const) {
      const support = sidebarNav[role].find((group) => group.label === "nav.support");
      expect(support?.items.map((item) => item.href)).toContain(href);
    }
  });
});

describe("role filtering", () => {
  it("shows admins every topic", () => {
    expect(ids(manualFor("admin"))).toEqual(ids());
  });

  it("hides admin-only topics, steps, pages and related links from employees", () => {
    const employee = manualFor("employee");
    for (const hidden of ["payroll", "kpi-rules", "fingerprint", "settings", "automation"]) {
      expect(ids(employee)).not.toContain(hidden);
    }
    expect(ids(employee)).toContain("attendance");
    for (const topic of topics(employee)) {
      expect(topic.pages.some((page) => page.startsWith("/admin/"))).toBe(false);
      expect(topic.steps.some((step) => typeof step !== "string" && step.role === "admin")).toBe(false);
      for (const related of topic.related) expect(ids(employee)).toContain(related);
    }
  });
});

describe("search", () => {
  it("filters by title and step text, ignoring case and formatting marks", () => {
    expect(ids(searchManual(manualContent, "LUNCH ZONE"))).toContain("lunch-zone");
    expect(ids(searchManual(manualContent, "click Start Break"))).toEqual(["lunch-zone"]);
    expect(searchManual(manualContent, "zzzz-nothing")).toEqual([]);
  });

  it("never matches text hidden from the role", () => {
    expect(ids(searchManual(manualFor("employee"), "Finalize Month"))).toEqual([]);
    expect(ids(searchManual(manualFor("admin"), "Finalize Month"))).toContain("payroll");
  });

  it("parses nested inline marks", () => {
    expect(parseInline("a **b (`/x/*`)** c").map((part) => part.type)).toEqual(["text", "bold", "text"]);
  });
});

describe("manual pages", () => {
  const heading = () => screen.getByRole("heading", { level: 1 }).textContent;

  it("gives every topic its own page link and highlights search matches", () => {
    const { container } = render(<ManualScreen panel="employee" />);
    expect(container.querySelectorAll('a[href*="manual/topic"]')).toHaveLength(
      ids(manualFor("employee")).length,
    );

    const box = screen.getByRole("searchbox", { name: "Search the manual" });
    fireEvent.change(box, { target: { value: "payslip" } });
    expect(container.querySelector("mark")?.textContent?.toLowerCase()).toBe("payslip");
    expect(window.location.search).toBe("?q=payslip");

    fireEvent.change(box, { target: { value: "zzzz-nothing" } });
    expect(screen.getByText("No matching topics")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(screen.queryByText("No matching topics")).toBeNull();
  });

  it("sends an old #topic deep link to that topic's page", () => {
    window.history.replaceState(null, "", "#attendance");
    render(<ManualScreen panel="admin" />);
    expect(nav.replace).toHaveBeenCalledWith(expect.stringMatching(/manual\/topic\/\?id=attendance/));
  });

  it("plays the closing animation before leaving a topic", () => {
    vi.useFakeTimers();
    nav.query = "id=attendance";
    const { container } = render(<ManualTopicScreen panel="admin" />);
    expect(heading()).toContain("Company Attendance Table");
    expect(container.querySelector(".manual-open")).toBeTruthy();

    fireEvent.click(screen.getByRole("link", { name: "All topics" }));
    expect(container.querySelector(".manual-close")).toBeTruthy();
    expect(nav.push).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(420));
    expect(nav.push).toHaveBeenCalledWith(expect.stringContaining("/admin/manual"));
  });

  it("does not show an admin topic to an employee", () => {
    nav.query = "id=payroll";
    render(<ManualTopicScreen panel="employee" />);
    expect(screen.getByText("Topic not found")).toBeTruthy();
  });
});
