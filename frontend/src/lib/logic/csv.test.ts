import { describe, expect, it } from "vitest";
import { csvText, dateInRange } from "./csv";

describe("safe filtered exports", () => {
  it("quotes commas, quotes and embedded newlines", () => {
    expect(
      csvText([
        ["Name", "Note"],
        ["A, B", 'Said "yes"\nnext'],
      ]),
    ).toBe('"Name","Note"\r\n"A, B","Said ""yes""\nnext"');
  });
  it("neutralizes formulas including leading whitespace and control prefixes", () => {
    for (const value of ["=SUM(A1)", "+1", "-1", "@call", "  =HYPERLINK(x)", "\tvalue", "\rvalue"]) {
      expect(csvText([[value]])).toMatch(/^"'/);
    }
    expect(csvText([["Bangla বাংলা", undefined, 12]])).toBe('"Bangla বাংলা","","12"');
  });
  it("uses inclusive bounds and returns no rows for reversed or incomplete ranges", () => {
    expect(dateInRange("2026-11-02", "2026-11-02", "2026-11-09")).toBe(true);
    expect(dateInRange("2026-11-09", "2026-11-02", "2026-11-09")).toBe(true);
    expect(dateInRange("2026-11-10", "2026-11-02", "2026-11-09")).toBe(false);
    expect(dateInRange("2026-11-05", "2026-11-09", "2026-11-02")).toBe(false);
    expect(dateInRange("2026-11-05", "", "2026-11-09")).toBe(false);
  });
});
