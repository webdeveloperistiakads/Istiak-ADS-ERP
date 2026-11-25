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

describe("SidebarNav Ask Iris highlight & AppShell launcher removal", () => {
  it("highlights the Ask Iris link in admin and employee sidebars and activates on the Iris route", () => {
    pathState.pathname = "/admin/dashboard/";
    const { rerender } = render(<SidebarNav panel="admin" onLogout={vi.fn()} />);
    const adminIris = screen.getByRole("link", { name: "Ask Iris" });
    expect(adminIris.className).toContain("iris-nav-pill");
    expect(adminIris.className).toContain("font-semibold");
    expect(adminIris.className).not.toContain("iris-nav-pill-active");

    pathState.pathname = "/admin/iris/";
    rerender(<SidebarNav panel="admin" onLogout={vi.fn()} />);
    expect(screen.getByRole("link", { name: "Ask Iris" }).className).toContain(
      "iris-nav-pill-active",
    );

    pathState.pathname = "/me/iris/";
    rerender(<SidebarNav panel="employee" onLogout={vi.fn()} />);
    const empIris = screen.getByRole("link", { name: "Ask Iris" });
    expect(empIris.getAttribute("href")).toMatch(/^\/me\/iris\/?$/);
    expect(empIris.className).toContain("iris-nav-pill");
    expect(empIris.className).toContain("iris-nav-pill-active");
  });

  it("does not render a floating Ask Iris button in AppShell for admin or employee", () => {
    pathState.pathname = "/admin/fingerprint/";
    const { rerender } = render(
      <AppShell panel="admin">
        <div>content</div>
      </AppShell>,
    );
    expect(screen.queryByRole("button", { name: "Ask Iris" })).toBeNull();

    pathState.pathname = "/me/dashboard/";
    rerender(
      <AppShell panel="employee">
        <div>content</div>
      </AppShell>,
    );
    expect(screen.queryByRole("button", { name: "Ask Iris" })).toBeNull();
  });
});
