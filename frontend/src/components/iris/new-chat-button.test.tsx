// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NewChatButton } from "./conversation-list";

afterEach(cleanup);

describe("NewChatButton", () => {
  it("calls onNew and restarts the bounce + ripple on every click", () => {
    const onNew = vi.fn();
    render(<NewChatButton onNew={onNew} />);
    const button = screen.getByRole("button", { name: "New chat" });
    fireEvent.click(button, { clientX: 10, clientY: 5, detail: 1 });
    expect(button.classList.contains("ic-bounce")).toBe(true);
    expect(button.querySelectorAll(".ic-ripple")).toHaveLength(1);
    fireEvent.click(button, { clientX: 20, clientY: 5, detail: 1 });
    expect(button.classList.contains("ic-bounce")).toBe(true);
    expect(button.querySelectorAll(".ic-ripple")).toHaveLength(2);
    expect(onNew).toHaveBeenCalledTimes(2);
  });

  it("does nothing while disabled", () => {
    const onNew = vi.fn();
    render(<NewChatButton onNew={onNew} disabled />);
    fireEvent.click(screen.getByRole("button", { name: "New chat" }));
    expect(onNew).not.toHaveBeenCalled();
  });
});
