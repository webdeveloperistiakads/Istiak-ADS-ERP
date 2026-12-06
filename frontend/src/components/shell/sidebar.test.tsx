// @vitest-environment jsdom
import * as React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "./app-shell";
import { SidebarNav } from "./sidebar";

const pathState = vi.hoisted(() => ({ pathname: "/admin/dashboard/" }));

vi.mock("next/navigation", () => ({
  usePathname: () => pathState.pathname,
}));
vi.mock("@/lib/auth/session", () => ({
  useSession: () => ({ data: { fullName: "Demo Admin", role: "admin" } }),
  useLogout: () => ({ mutate: vi.fn() }),
}));
vi.mock("@/lib/hooks/use-shell", () => ({
  useShellStatus: () => ({ data: { scannerOnline: true, lastSync: "2026-11-25T10:00:00Z" } }),
  useNotifications: () => ({ data: [] }),
  useMarkNotificationsRead: () => ({ mutate: vi.fn() }),
}));
vi.mock("@/lib/hooks/use-branding", () => ({
  useBranding: () => ({ data: null }),
  useBrandingFavicon: () => {},
}));
vi.mock("@/components/surface/break-lock", () => ({
  BreakLock: () => null,
}));

afterEach(cleanup);

describe("SidebarNav Ask Istiak AI highlight & AppShell launcher removal", () => {
  it("highlights the Ask Istiak AI link in admin and employee sidebars and activates on the Istiak AI route", () => {
    pathState.pathname = "/admin/dashboard/";
    const { rerender } = render(<SidebarNav panel="admin" onLogout={vi.fn()} />);
    const adminIris = screen.getByRole("link", { name: "Ask Istiak AI" });
    expect(adminIris.className).toContain("iris-nav-pill");
    expect(adminIris.className).toContain("font-semibold");
    expect(adminIris.className).not.toContain("iris-nav-pill-active");

    pathState.pathname = "/admin/istiak-ai/";
    rerender(<SidebarNav panel="admin" onLogout={vi.fn()} />);
    expect(screen.getByRole("link", { name: "Ask Istiak AI" }).className).toContain(
      "iris-nav-pill-active",
    );

    pathState.pathname = "/me/istiak-ai/";
    rerender(<SidebarNav panel="employee" onLogout={vi.fn()} />);
    const empIris = screen.getByRole("link", { name: "Ask Istiak AI" });
    expect(empIris.getAttribute("href")).toMatch(/^\/me\/istiak-ai\/?$/);
    expect(empIris.className).toContain("iris-nav-pill");
    expect(empIris.className).toContain("iris-nav-pill-active");
  });

  it("does not render a floating Ask Istiak AI button in AppShell for admin or employee", () => {
    pathState.pathname = "/admin/fingerprint/";
    const { rerender } = render(
      <AppShell panel="admin">
        <div>content</div>
      </AppShell>,
    );
    expect(screen.queryByRole("button", { name: "Ask Istiak AI" })).toBeNull();

    pathState.pathname = "/me/dashboard/";
    rerender(
      <AppShell panel="employee">
        <div>content</div>
      </AppShell>,
    );
    expect(screen.queryByRole("button", { name: "Ask Istiak AI" })).toBeNull();
  });
});
