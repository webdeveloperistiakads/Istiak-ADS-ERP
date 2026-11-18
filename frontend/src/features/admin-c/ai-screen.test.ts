import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AiReport } from "@/lib/api/admin-c-types";
import { StoredTeamReport } from "./ai-screen";

describe("stored AI team reports", () => {
  it("renders the latest matching period summary and highlights from AdminData", () => {
    const report = (period: "weekly" | "monthly", from: string, summary: string) =>
      ({
        period,
        from,
        summary,
        label: from,
        highlights: [{ title: "Delivery", body: "Rahim delivered client work." }],
        attention: [],
      }) as unknown as AiReport;
    const html = renderToStaticMarkup(
      createElement(StoredTeamReport, {
        period: "weekly",
        reports: [
          report("weekly", "2026-11-02", "Older weekly"),
          report("monthly", "2026-11-01", "Monthly only"),
          report("weekly", "2026-11-09", "Latest persisted AI summary"),
        ],
      }),
    );
    expect(html).toContain("Latest persisted AI summary");
    expect(html).toContain("Rahim delivered client work.");
    expect(html).not.toContain("Older weekly");
    expect(html).not.toContain("Monthly only");
  });
  it("renders an empty state when the selected period has no stored report", () => {
    expect(
      renderToStaticMarkup(
        createElement(StoredTeamReport, {
          period: "monthly",
          reports: [],
        }),
      ),
    ).toContain("No team report is available yet.");
  });
});
