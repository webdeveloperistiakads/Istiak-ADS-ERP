// @vitest-environment jsdom
import * as React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { dayLabel, MessageBubble } from "./chat-body";
import { historyTime } from "./conversation-list";
import { topicIcon } from "./ic-icons";
import { deadlineLabel, TaskCreatedCard } from "./task-created-card";

afterEach(cleanup);

const answer = (content: string) => ({
  id: "a1",
  role: "assistant" as const,
  content,
  createdAt: "2026-12-06T11:40:00",
});

describe("answers", () => {
  it("turns status words in a table into pills, in English and Bangla", () => {
    const table = "| Name | Status |\n|---|---|\n| A | Late |\n| B | উপস্থিত |\n| C | ছুটি |\n| D | Fine |";
    const { container } = render(<MessageBubble message={answer(table)} onRegenerate={() => {}} />);
    expect(container.querySelector("table.ic-tbl")).toBeTruthy();
    expect(container.querySelector(".ic-pill-warn")?.textContent).toBe("Late");
    expect(container.querySelector(".ic-pill-ok")?.textContent).toBe("উপস্থিত");
    expect(container.querySelector(".ic-pill-neutral")?.textContent).toBe("ছুটি");
    expect(container.querySelectorAll(".ic-pill")).toHaveLength(3);
  });

  it("labels the action row in the language of the answer", () => {
    render(<MessageBubble message={answer("আমি ভালো আছি")} onRegenerate={() => {}} />);
    for (const name of ["কপি", "জোরে পড়ুন", "আবার তৈরি করুন", "ভালো উত্তর", "খারাপ উত্তর"]) {
      expect(screen.getByRole("button", { name })).toBeTruthy();
    }
  });

  it("keeps a thumbs-up selected locally", () => {
    render(<MessageBubble message={answer("Hello there")} />);
    const up = screen.getByRole("button", { name: "Good answer" });
    expect(up.getAttribute("aria-pressed")).toBe("false");
    up.click();
    return Promise.resolve().then(() => expect(up.getAttribute("aria-pressed")).toBe("true"));
  });
});

describe("dates", () => {
  const now = new Date(2026, 11, 6, 12, 0);
  it("names the day", () => {
    expect(dayLabel(new Date(2026, 11, 6, 9).toISOString(), now)).toBe("Today");
    expect(dayLabel(new Date(2026, 11, 5, 9).toISOString(), now)).toBe("Yesterday");
    expect(dayLabel(new Date(2026, 10, 21, 9).toISOString(), now)).toBe("Nov 21");
  });
  it("shows a time today, a weekday this week and a date after that", () => {
    expect(historyTime(new Date(2026, 11, 6, 11, 38).toISOString(), now)).toBe("11:38");
    expect(historyTime(new Date(2026, 11, 4, 11, 38).toISOString(), now)).toBe("Fri");
    expect(historyTime(new Date(2026, 10, 21, 11, 38).toISOString(), now)).toBe("Nov 21");
  });
  it("words a deadline", () => {
    expect(deadlineLabel("2026-12-07T18:00", now)).toBe("Tomorrow, 6:00 PM");
    expect(deadlineLabel("", now)).toBe("No deadline");
  });
});

describe("history icons", () => {
  it("picks an icon from the chat's subject", () => {
    expect(topicIcon("Late arrivals this week")).toBe("clock");
    expect(topicIcon("November payroll check")).toBe("wallet");
    expect(topicIcon("kemon acho?")).toBe("chat");
    expect(topicIcon("kemon acho?", true)).toBe("task");
    expect(topicIcon("Task for Rahim")).toBe("chat");
  });
});

describe("task card", () => {
  it("shows the real assignee, deadline and duration", () => {
    render(
      <TaskCreatedCard
        role="admin"
        task={{ title: "Redesign banners", assignee: { name: "Rahim", department: "Design" }, dueLocal: "", minutes: 240 }}
      />,
    );
    expect(screen.getByText("Redesign banners")).toBeTruthy();
    expect(screen.getByText("Rahim")).toBeTruthy();
    expect(screen.getByText("4 hours")).toBeTruthy();
    expect(screen.getByText(/waiting for Rahim to start/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open task" }).getAttribute("href")).toMatch(/^\/admin\/tasks\/?$/);
  });
  it("offers Start working to the employee", () => {
    render(<TaskCreatedCard role="employee" task={{ title: "Report", dueLocal: "", minutes: 90 }} />);
    expect(screen.getByRole("link", { name: "Start working" }).getAttribute("href")).toMatch(/^\/me\/tasks\/?$/);
  });
});
