import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { DailyReport } from "@/lib/api/admin-c-types";
import { StoredDailySummary } from "./reports-screen";

it("shows the selected daily report's stored AI summary, with an unavailable fallback", () => {
  const reports = [
    { id: "own", summary: "Delivered the client work." },
    { id: "other", summary: "Another employee's summary." },
  ] as DailyReport[];
  const html = renderToStaticMarkup(createElement(StoredDailySummary, { reportId: "own", reports }));
  expect(html).toContain("AI summary");
  expect(html).toContain("Delivered the client work.");
  expect(html).not.toContain("Another employee");
  expect(
    renderToStaticMarkup(
      createElement(StoredDailySummary, {
        reportId: "missing",
        reports,
      }),
    ),
  ).toContain("summary not available");
});
