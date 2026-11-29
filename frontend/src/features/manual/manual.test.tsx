// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { sidebarNav } from "@/components/shell/nav";
import { manualContent, manualFor, parseInline, searchManual } from "./logic";
import { ManualScreen } from "./manual-screen";

const topics = (groups = manualContent) => groups.flatMap((group) => group.topics);
const ids = (groups = manualContent) => topics(groups).map((topic) => topic.id);

afterEach(() => {
  cleanup();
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

describe("ManualScreen", () => {
  it("opens the deep-linked topic and follows hash changes", () => {
    window.history.replaceState(null, "", "#attendance");
    render(<ManualScreen panel="admin" />);
    const title = () => screen.getByRole("heading", { level: 2 }).textContent;
    expect(title()).toContain("Company Attendance Table");

    act(() => {
      window.location.hash = "payroll";
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(title()).toContain("Admin Payroll");
  });

  it("does not open an admin topic from an employee deep link", () => {
    window.history.replaceState(null, "", "#payroll");
    render(<ManualScreen panel="employee" />);
    expect(screen.getByRole("heading", { level: 2 }).textContent).toContain("Secure Sign-In");
  });

  it("highlights matches, then shows and clears the no-results state", () => {
    const { container } = render(<ManualScreen panel="employee" />);
    const box = screen.getByRole("searchbox", { name: "Search the manual" });

    fireEvent.change(box, { target: { value: "payslip" } });
    expect(container.querySelector("mark")?.textContent?.toLowerCase()).toBe("payslip");

    fireEvent.change(box, { target: { value: "zzzz-nothing" } });
    expect(screen.getByText("No matching topics")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(screen.queryByText("No matching topics")).toBeNull();
  });
});
