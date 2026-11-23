// @vitest-environment jsdom
import * as React from "react";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { t } from "@/lib/i18n";
import { BackGuard, guardedHref, useSettingsDirty } from "./leave-guard";
import { SETTINGS_PAGES, settingsHref, settingsPageFromPath, settingsPathForHash } from "./pages";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), pathname: "/admin/settings/company/" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: router.push, replace: router.replace }),
  usePathname: () => router.pathname,
}));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const twoFactor = vi.hoisted(() => ({ on: true }));
vi.mock("@/lib/auth/session", () => ({ useTwoFactorEnabled: () => twoFactor.on }));

const { SettingsShell } = await import("./settings-shell");
const { SettingsReveal, SettingsSkeleton } = await import("./skeleton");

function setReducedMotion(reduce: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: reduce && query.includes("reduce"),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}

beforeEach(() => {
  vi.resetAllMocks();
  router.pathname = "/admin/settings/company/";
  window.history.replaceState(null, "", "/admin/settings/company/");
  setReducedMotion(false);
});
afterEach(cleanup);

describe("settings routes", () => {
  const routeDir = path.resolve("src/app/(admin)/admin/settings");

  it("has one static page per menu item, and nothing else", () => {
    const folders = readdirSync(routeDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    expect(folders).toEqual(SETTINGS_PAGES.map((page) => page.id).sort());
    for (const { id } of SETTINGS_PAGES) {
      const file = path.join(routeDir, id, "page.tsx");
      expect(existsSync(file), file).toBe(true);
      const source = readFileSync(file, "utf8");
      // Server page with static metadata: exportable, own tab title, no dynamic segment or server-only API.
      expect(source).not.toMatch(
        /"use client"|generateStaticParams|dynamic\s*=|cookies\(|headers\(|redirect\(/,
      );
      expect(source).toMatch(/title: t\("adminC\.[a-zA-Z]+"\) \+ " · " \+ t\("nav\.settings"\)/);
    }
    expect(readFileSync(path.join(routeDir, "page.tsx"), "utf8")).toContain("SettingsRedirect");
  });

  it("maps old #hash links to the matching page", () => {
    expect(settingsPathForHash("")).toBe("/admin/settings/company/");
    expect(settingsPathForHash("#stellar")).toBe("/admin/settings/stellar/");
    expect(settingsPathForHash("#late-policy")).toBe("/admin/settings/late-policy/");
    expect(settingsPathForHash("#Two-Factor")).toBe("/admin/settings/two-factor/");
    expect(settingsPathForHash("#nope")).toBe("/admin/settings/company/");
    for (const { id } of SETTINGS_PAGES) expect(settingsPathForHash("#" + id)).toBe(settingsHref(id));
  });

  it("reads the page from a pathname with or without the trailing slash", () => {
    expect(settingsPageFromPath("/admin/settings/office-hours")).toBe("office-hours");
    expect(settingsPageFromPath("/admin/settings/office-hours/")).toBe("office-hours");
    expect(settingsPageFromPath("/admin/settings/")).toBeNull();
    expect(settingsPageFromPath("/admin/salary/")).toBeNull();
  });
});

describe("unsaved-changes guard", () => {
  function DirtyPage({ save }: { save?: () => Promise<boolean> }) {
    useSettingsDirty("late-policy", true, save);
    return <a href="/admin/dashboard/">{"Dashboard"}</a>;
  }

  it("asks before a link leaves a page with unsaved edits, and shows the menu dot", async () => {
    router.pathname = "/admin/settings/late-policy/";
    const save = vi.fn().mockResolvedValue(true);
    render(
      <SettingsShell>
        <DirtyPage save={save} />
      </SettingsShell>,
    );
    const lateItem = screen.getByRole("link", { name: new RegExp(t("adminC.latePolicy")) });
    expect(lateItem.querySelector("[aria-label]")?.getAttribute("aria-label")).toBe(t("adminC.unsavedBadge"));

    fireEvent.click(screen.getByRole("link", { name: t("adminC.stellar") }));
    expect(await screen.findByText(t("adminC.unsavedTitle"))).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: t("adminC.unsavedStay") }));
    expect(screen.queryByText(t("adminC.unsavedTitle"))).toBeNull();

    fireEvent.click(screen.getByText("Dashboard"));
    await act(async () => {
      fireEvent.click(await screen.findByRole("button", { name: t("adminC.unsavedSave") }));
    });
    expect(save).toHaveBeenCalledTimes(1);
    // The extra Back entry is replaced, not left in history.
    expect(router.replace).toHaveBeenCalledWith("/admin/dashboard/");
  });

  it("hides the Employee 2FA page from the menu while 2-step verification is off", () => {
    twoFactor.on = false;
    try {
      render(<SettingsShell>{null}</SettingsShell>);
      expect(screen.queryByRole("link", { name: t("adminC.twoFactor") })).toBeNull();
      expect(screen.getByRole("link", { name: t("adminC.stellar") })).toBeTruthy();
    } finally {
      twoFactor.on = true;
    }
  });

  it("Discard leaves without saving; Stellar-style pages offer no Save and continue", async () => {
    render(
      <SettingsShell>
        <DirtyPage />
      </SettingsShell>,
    );
    fireEvent.click(screen.getByRole("link", { name: t("adminC.notifications") }));
    await screen.findByText(t("adminC.unsavedTitle"));
    expect(screen.queryByRole("button", { name: t("adminC.unsavedSave") })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: t("adminC.unsavedDiscard") }));
    expect(router.replace).toHaveBeenCalledWith("/admin/settings/notifications/");
  });

  it("only guards same-origin links to another page in this tab", () => {
    const here = new URL("http://app.test/admin/settings/company/") as unknown as Location;
    const link = (href: string, attrs: Record<string, string> = {}) => {
      const a = document.createElement("a");
      a.setAttribute("href", href);
      for (const [key, value] of Object.entries(attrs)) a.setAttribute(key, value);
      return a;
    };
    const click = (init: MouseEventInit = {}) => new MouseEvent("click", { button: 0, ...init });
    expect(guardedHref(link("/admin/settings/stellar/"), click(), here)).toBe("/admin/settings/stellar/");
    expect(guardedHref(link("/admin/settings/company/"), click(), here)).toBeNull();
    expect(guardedHref(link("#top"), click(), here)).toBeNull();
    expect(guardedHref(link("https://example.com/"), click(), here)).toBeNull();
    expect(guardedHref(link("/admin/", { target: "_blank" }), click(), here)).toBeNull();
    expect(guardedHref(link("/admin/"), click({ ctrlKey: true }), here)).toBeNull();
  });

  it("browser Back with unsaved edits lands on a copy of the page and asks", () => {
    const entries = ["/a", "/settings"];
    let index = 1;
    const location = { href: "/settings" } as Location;
    const history = {
      state: null,
      pushState: (_s: unknown, _t: string, url: string) => {
        entries.splice(index + 1, Infinity, url);
        index++;
        location.href = url;
      },
      back: () => {
        index--;
        location.href = entries[index]!;
      },
    } as unknown as History;
    const guard = new BackGuard(history, location);
    guard.arm();
    expect(entries).toEqual(["/a", "/settings", "/settings"]);
    history.back(); // the person presses Back
    expect(guard.onPopState(true)).toBe("ask");
    expect(location.href).toBe("/settings");

    guard.arm(); // "Keep editing"
    history.back();
    expect(guard.onPopState(false)).toBe("ignore"); // saved meanwhile: just keep going back
    expect(location.href).toBe("/a");

    const clean = new BackGuard(history, location);
    clean.arm();
    clean.disarm(); // edits saved while staying: the copy is dropped, its popstate ignored
    expect(clean.onPopState(false)).toBe("ignore");
    expect(clean.armed).toBe(false);
  });
});

describe("page animation", () => {
  it("fades content in and shimmers the skeleton", () => {
    render(
      <>
        <SettingsSkeleton page="company" />
        <SettingsReveal page="company">{"Loaded"}</SettingsReveal>
      </>,
    );
    expect(screen.getByTestId("settings-page-company").className).toContain("animate-settings-in");
    const skeleton = screen.getByTestId("settings-skeleton-company");
    expect(skeleton.getAttribute("data-motion")).toBe("full");
    expect(skeleton.querySelector(".skeleton-shimmer")).not.toBeNull();
  });

  it("with reduced motion: no slide, no shimmer, instant swap", () => {
    setReducedMotion(true);
    render(
      <>
        <SettingsSkeleton page="stellar" />
        <SettingsReveal page="stellar">{"Loaded"}</SettingsReveal>
      </>,
    );
    expect(screen.getByTestId("settings-page-stellar").className).not.toContain("animate-settings-in");
    const skeleton = screen.getByTestId("settings-skeleton-stellar");
    expect(skeleton.getAttribute("data-motion")).toBe("reduced");
    expect(skeleton.querySelector(".skeleton-shimmer")).toBeNull();
  });
});
