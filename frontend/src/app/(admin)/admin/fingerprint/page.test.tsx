// @vitest-environment jsdom
import * as React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import FingerprintPage from "./page";

const mocks = vi.hoisted(() => ({
  status: vi.fn(),
  employees: vi.fn(),
  unmatched: vi.fn(),
  machineUsers: vi.fn(),
  today: vi.fn(),
  syncNow: vi.fn(),
  toast: vi.fn(),
}));

vi.mock("@/lib/api/client", () => ({
  api: {
    fingerprint: {
      status: mocks.status,
      employees: mocks.employees,
      unmatched: mocks.unmatched,
      machineUsers: mocks.machineUsers,
      today: mocks.today,
      syncNow: mocks.syncNow,
      importHistory: vi.fn(),
      link: vi.fn(),
      addToMachine: vi.fn(),
      removeFromMachine: vi.fn(),
    },
  },
}));
vi.mock("@/components/surface/toast", () => ({
  useToast: () => mocks.toast,
}));
vi.mock("@/components/shell/app-shell", () => ({
  PageHeader: ({ title, actions }: { title: string; actions?: React.ReactNode }) => (
    <div>
      <h1>{title}</h1>
      {actions}
    </div>
  ),
}));

function renderPage() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <FingerprintPage />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.employees.mockResolvedValue([]);
  mocks.unmatched.mockResolvedValue([]);
  mocks.machineUsers.mockResolvedValue([]);
  mocks.today.mockResolvedValue({
    as_of: null,
    summary: { present: 0, not_punched: 0, on_leave: 0, off_day: 0, total: 0 },
    punched_in: [],
    not_punched: [],
    on_leave: [],
    off_day: [],
  });
});
afterEach(cleanup);

describe("FingerprintPage Sync Now & status label", () => {
  it("says Stellar is disabled and blocks both sync buttons", async () => {
    mocks.status.mockResolvedValue({
      enabled: false,
      configured: false,
      last_sync: null,
      last_error: "",
      devices: [],
      device_ids: [],
    });
    renderPage();

    await screen.findByText("Stellar is disabled");
    for (const name of [/Sync Now/i, /Import Past 30 Days/i]) {
      expect(screen.getByRole("button", { name }).hasAttribute("disabled")).toBe(true);
    }
  });

  it("shows real auto-sync off + stale state and recovers Sync Now after success/error/already_running", async () => {
    mocks.status.mockResolvedValue({
      configured: true,
      last_sync: new Date(Date.now() - 25 * 60 * 1000).toISOString(),
      last_error: "",
      devices: [],
      device_ids: ["DS206855386"],
      scheduler_active: false,
      sync_interval_minutes: 5,
      next_sync_at: null,
      stale: true,
    });
    renderPage();

    await screen.findByText(/Sync Stale/i);
    expect(screen.getByText(/Auto-sync is off\. Use Sync Now/i)).toBeTruthy();

    const user = userEvent.setup();
    mocks.syncNow.mockResolvedValueOnce({ status: "succeeded", inserted_count: 12 });
    await user.click(screen.getByRole("button", { name: /Sync Now/i }));
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({ title: "12 new punches", tone: "success" }),
      ),
    );
    expect(screen.getByRole("button", { name: /Sync Now/i }).hasAttribute("disabled")).toBe(false);

    mocks.syncNow.mockResolvedValueOnce({
      status: "already_running",
      message: "Sync already running.",
    });
    await user.click(screen.getByRole("button", { name: /Sync Now/i }));
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Sync already running", tone: "info" }),
      ),
    );
    expect(screen.getByRole("button", { name: /Sync Now/i }).hasAttribute("disabled")).toBe(false);

    mocks.syncNow.mockRejectedValueOnce(new Error("Request timed out. Please try again."));
    await user.click(screen.getByRole("button", { name: /Sync Now/i }));
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Sync failed",
          description: "Request timed out. Please try again.",
          tone: "danger",
        }),
      ),
    );
    expect(screen.getByRole("button", { name: /Sync Now/i }).hasAttribute("disabled")).toBe(false);
  });

  it("shows active 5-minute auto-sync label when scheduler_active is true", async () => {
    mocks.status.mockResolvedValue({
      configured: true,
      last_sync: new Date().toISOString(),
      last_error: "",
      devices: [],
      device_ids: ["DS206855386"],
      scheduler_active: true,
      sync_interval_minutes: 5,
      next_sync_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
      stale: false,
    });
    renderPage();

    await screen.findByText(/Auto-sync every 5 minutes · Next sync ~/i);
  });
});
