// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sidebarNav } from "./nav";
import { SCENE_MS, SectionLoader } from "./section-loader";
import { scenes } from "./section-scenes";

const nav = vi.hoisted(() => ({ pathname: "/admin/dashboard/" }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.pathname }));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  nav.pathname = "/admin/dashboard/";
});

describe("section loading scenes", () => {
  it("has its own drawing for every sidebar section", () => {
    const sections = [...sidebarNav.admin, ...sidebarNav.employee]
      .flatMap((group) => group.items)
      .map((item) => item.href.split("/")[2]);
    const drawings = new Map(
      sections.map((section) => [section, renderToStaticMarkup(<svg>{scenes[section]}</svg>)]),
    );
    for (const drawing of drawings.values()) expect(drawing).not.toBe("<svg></svg>");
    // "daily-reports" (admin) and "daily-report" (employee) are the same page type.
    expect(new Set(drawings.values()).size).toBe(drawings.size - 1);
  });

  it("plays when another section opens, then clears itself", () => {
    vi.useFakeTimers();
    const { rerender } = render(<SectionLoader panel="admin" />);
    expect(screen.queryByRole("status")).toBeNull();

    nav.pathname = "/admin/departments/";
    rerender(<SectionLoader panel="admin" />);
    expect(screen.getByRole("status").textContent).toContain("Loading Departments");

    act(() => vi.advanceTimersByTime(SCENE_MS));
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("stays quiet when moving within one section", () => {
    nav.pathname = "/admin/manual/";
    const { rerender } = render(<SectionLoader panel="admin" />);
    nav.pathname = "/admin/manual/topic/";
    rerender(<SectionLoader panel="admin" />);
    expect(screen.queryByRole("status")).toBeNull();
  });
});
