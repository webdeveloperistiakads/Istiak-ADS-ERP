import { describe, expect, it } from "vitest";
import { flushIrisSse, parseIrisSseChunk } from "./sse";

describe("Iris SSE parsing", () => {
  it("parses a complete frame", () => {
    const { events, rest } = parseIrisSseChunk('data: {"delta":"Iris "}\n\n');
    expect(events).toEqual([{ delta: "Iris " }]);
    expect(rest).toBe("");
  });

  it("keeps a partial frame until the next chunk", () => {
    const first = parseIrisSseChunk('data: {"delta":"Iris "}\n\ndata: {"delta":"helps"}\n\ndata: {"del');
    expect(first.events.map((event) => event.delta)).toEqual(["Iris ", "helps"]);
    expect(first.rest).toBe('data: {"del');

    const second = parseIrisSseChunk('ta":"you."}\n\n', first.rest);
    expect(second.events).toEqual([{ delta: "you." }]);
  });

  it("handles CRLF, ignores broken frames and flushes a final unterminated frame", () => {
    const { events } = parseIrisSseChunk('data: not-json\r\n\r\ndata: {"done":true}\r\n\r\n');
    expect(events).toEqual([{ done: true }]);
    expect(flushIrisSse('data: {"delta":"done."}')).toEqual([{ delta: "done." }]);
  });
});
