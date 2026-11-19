// @vitest-environment jsdom
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PayslipButton } from "./payslip-button";

const mocks = vi.hoisted(() => ({ get: vi.fn(), download: vi.fn() }));
vi.mock("@/lib/api/http/fetcher", () => ({ http: { get: mocks.get } }));
vi.mock("@/lib/reports/pdf-render", () => ({ downloadPdf: mocks.download }));
const content = {
  fileName: "payslip-IA-1024-2026-11.pdf",
  company: "Company",
  title: "Payslip",
  meta: [],
  sections: [],
  footer: "Generated today",
};
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("Payslip download", () => {
  it.each([
    ["IA-1024", "/employees/IA-1024/salary/payslip?month=2026-11"],
    [undefined, "/me/salary/payslip?month=2026-11"],
  ])("fetches the correct route for %s and renders its PDF", async (employeeId, route) => {
    mocks.get.mockResolvedValue(content);
    mocks.download.mockResolvedValue(undefined);
    render(<PayslipButton employeeId={employeeId} month="2026-11" />);
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(mocks.download).toHaveBeenCalledWith(content));
    expect(mocks.get).toHaveBeenCalledWith(route);
  });

  it("shows Preparing while rendering and prevents repeat downloads", async () => {
    mocks.get.mockResolvedValue(content);
    let finish!: () => void;
    mocks.download.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    render(<PayslipButton month="2026-11" />);
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(mocks.download).toHaveBeenCalledOnce());
    const button = screen.getByRole("button");
    expect(button.textContent).toContain("Preparing…");
    expect(button.hasAttribute("disabled")).toBe(true);
    fireEvent.click(button);
    expect(mocks.get).toHaveBeenCalledOnce();
    finish();
    await waitFor(() => expect(button.hasAttribute("disabled")).toBe(false));
  });

  it.each(["request", "renderer"])("shows an error and permits retry after %s failure", async (failure) => {
    if (failure === "request") mocks.get.mockRejectedValue(new Error("Offline"));
    else {
      mocks.get.mockResolvedValue(content);
      mocks.download.mockRejectedValue(new Error("PDF failed"));
    }
    render(<PayslipButton month="2026-11" />);
    fireEvent.click(screen.getByRole("button"));
    expect((await screen.findByRole("alert")).textContent).toContain("Could not download payslip");
    expect(screen.getByRole("button").hasAttribute("disabled")).toBe(false);
    mocks.get.mockResolvedValue(content);
    mocks.download.mockResolvedValue(undefined);
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });
});
