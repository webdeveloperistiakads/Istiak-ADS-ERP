import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ConfirmDialog } from "./dialog";

describe("ConfirmDialog", () => {
  it("renders title, message, cancel and confirm actions when open", () => {
    const html = renderToStaticMarkup(
      createElement(ConfirmDialog, {
        open: true,
        onOpenChange: () => {},
        title: "Delete item",
        message: "This cannot be undone.",
        confirmLabel: "Delete",
        cancelLabel: "Keep",
        onConfirm: () => {},
      }),
    );
    expect(html).toContain("Delete item");
    expect(html).toContain("This cannot be undone.");
    expect(html).toContain("Keep");
    expect(html).toContain("Delete");
  });

  it("renders destructive confirm and cancel for delete flows", () => {
    const html = renderToStaticMarkup(
      createElement(ConfirmDialog, {
        open: true,
        onOpenChange: () => {},
        title: "Remove rule",
        message: "Remove this rule?",
        confirmLabel: "Remove",
        cancelLabel: "Cancel",
        destructive: true,
        onConfirm: () => {},
      }),
    );
    expect(html).toContain("Cancel");
    expect(html).toContain("Remove");
    expect(html).toContain("data-destructive");
  });

  it("renders nothing when closed", () => {
    const html = renderToStaticMarkup(
      createElement(ConfirmDialog, {
        open: false,
        onOpenChange: () => {},
        title: "Hidden",
        message: "Hidden message",
        confirmLabel: "OK",
        onConfirm: () => {},
      }),
    );
    expect(html).not.toContain("Hidden");
  });
});
