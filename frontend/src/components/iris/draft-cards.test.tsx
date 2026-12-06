// @vitest-environment jsdom
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DraftCards } from "./draft-cards";
import type { IrisTaskDraftBatchPayload } from "@/lib/iris/types";

const client = vi.hoisted(() => ({
  confirmTaskDrafts: vi.fn(),
  discardTaskDrafts: vi.fn(),
}));
vi.mock("@/lib/iris/client", () => ({ irisClient: client }));
const employeesList = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api/client", () => ({ api: { employees: { list: employeesList } } }));

const rafi = { id: 1, code: "IA-2001", name: "Rafi Ahmed" };
const nabila = { id: 2, code: "IA-2002", name: "Nabila Khan" };

function payload(): IrisTaskDraftBatchPayload {
  return {
    type: "task_drafts",
    message: "I prepared 2 tasks. Review and confirm.",
    draftBatchId: "batch-1",
    refused: [],
    drafts: [
      {
        index: 0,
        improvedTitle: "Fix checkout error",
        improvedDescription: "Sales are blocked.",
        estimatedMinutes: 180,
        priority: "high",
        priorityReason: "Sales are blocked.",
        dueAt: "2026-12-03T15:00:00+06:00",
        deadlineSource: "stated",
        assignees: [rafi],
        unresolvedMentions: [],
        status: "open",
      },
      {
        index: 1,
        improvedTitle: "Update internal banner",
        improvedDescription: "",
        estimatedMinutes: 60,
        priority: "low",
        dueAt: "2026-12-10T18:00:00+06:00",
        deadlineSource: "suggested",
        assignees: [nabila],
        unresolvedMentions: [],
        status: "open",
      },
    ],
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  employeesList.mockResolvedValue([]);
  client.confirmTaskDrafts.mockResolvedValue({ createdTasks: [{ id: "tk-1" }] });
});
afterEach(cleanup);

describe("DraftCards", () => {
  it("shows priority reason and labels stated vs suggested deadlines", () => {
    render(<DraftCards payload={payload()} role="admin" />);
    expect(screen.getByText(/Why: Sales are blocked/)).toBeTruthy();
    expect(screen.getByText("From your message")).toBeTruthy();
    expect(screen.getByText(/Suggested by Istiak AI/)).toBeTruthy();
    expect(screen.getAllByText(/Deadline \(Dhaka time\)/)).toHaveLength(2);
  });

  it("approves one draft with edited fields and leaves the other pending", async () => {
    render(<DraftCards payload={payload()} role="admin" />);
    fireEvent.change(screen.getAllByPlaceholderText("Task title")[0], {
      target: { value: "Fix checkout now" },
    });
    fireEvent.click(screen.getAllByRole("button", { name: /Approve/ })[0]);
    await waitFor(() => expect(client.confirmTaskDrafts).toHaveBeenCalledTimes(1));
    expect(client.confirmTaskDrafts.mock.calls[0][0]).toEqual({
      batchId: "batch-1",
      drafts: [
        {
          index: 0,
          title: "Fix checkout now",
          description: "Sales are blocked.",
          estimatedMinutes: 180,
          priority: "high",
          assigneeIds: [1],
          dueAt: "2026-12-03T15:00",
        },
      ],
    });
    await screen.findByText("Task created");
    expect(screen.getByDisplayValue("Update internal banner")).toBeTruthy();
  });

  it("does not send a second request on a double-click", async () => {
    let release: (v: unknown) => void = () => {};
    client.confirmTaskDrafts.mockReturnValue(new Promise((r) => (release = r)));
    render(<DraftCards payload={payload()} role="admin" />);
    const button = screen.getAllByRole("button", { name: /Approve/ })[0];
    fireEvent.click(button);
    fireEvent.click(button);
    expect(client.confirmTaskDrafts).toHaveBeenCalledTimes(1);
    release({ createdTasks: [{ id: "tk-1" }] });
    await screen.findByText("Task created");
  });

  it("bulk approval sends only the ticked drafts", async () => {
    render(<DraftCards payload={payload()} role="admin" />);
    const bulk = screen.getByRole("button", { name: /Approve selected \(0\)/ }) as HTMLButtonElement;
    expect(bulk.disabled).toBe(true);
    fireEvent.click(screen.getAllByLabelText("Select")[1]);
    fireEvent.click(screen.getByRole("button", { name: /Approve selected \(1\)/ }));
    await waitFor(() => expect(client.confirmTaskDrafts).toHaveBeenCalledTimes(1));
    const sent = client.confirmTaskDrafts.mock.calls[0][0].drafts;
    expect(sent.map((d: { index: number }) => d.index)).toEqual([1]);
    expect(screen.getByDisplayValue("Fix checkout error")).toBeTruthy(); // still open
  });

  it("blocks approval until an assignee is chosen", () => {
    const p = payload();
    p.drafts[0].assignees = [];
    render(<DraftCards payload={p} role="admin" />);
    expect(screen.getByText("Please select an assignee for this task.")).toBeTruthy();
    expect((screen.getAllByRole("button", { name: /Approve/ })[0] as HTMLButtonElement).disabled).toBe(
      true,
    );
  });
});
