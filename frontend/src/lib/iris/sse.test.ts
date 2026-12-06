import { describe, expect, it } from "vitest";
import { flushIrisSse, parseIrisSseChunk } from "./sse";

describe("Istiak AI SSE parsing", () => {
  it("parses a complete frame", () => {
    const { events, rest } = parseIrisSseChunk('data: {"delta":"Istiak AI "}\n\n');
    expect(events).toEqual([{ delta: "Istiak AI " }]);
    expect(rest).toBe("");
  });

  it("keeps a partial frame until the next chunk", () => {
    const first = parseIrisSseChunk('data: {"delta":"Istiak AI "}\n\ndata: {"delta":"helps"}\n\ndata: {"del');
    expect(first.events.map((event) => event.delta)).toEqual(["Istiak AI ", "helps"]);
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
