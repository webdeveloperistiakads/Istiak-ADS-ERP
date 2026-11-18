import type { IrisStreamEvent } from "./types";

export interface IrisSseChunk {
  events: IrisStreamEvent[];
  rest: string;
}

/** Parse complete `data:` frames from a partial SSE chunk; keep the trailing fragment. */
export function parseIrisSseChunk(chunk: string, previousRest = ""): IrisSseChunk {
  const normalized = `${previousRest}${chunk}`.replace(/\r\n/g, "\n");
  const frames = normalized.split("\n\n");
  const rest = frames.pop() ?? "";
  const events: IrisStreamEvent[] = [];
  for (const frame of frames) {
    const payload = frame
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trimStart())
      .join("\n");
    if (!payload) continue;
    try {
      events.push(JSON.parse(payload) as IrisStreamEvent);
    } catch {
      // A broken frame must not abort the whole answer.
    }
  }
  return { events, rest };
}

/** Flush a final frame that arrived without its blank line. */
export function flushIrisSse(rest: string): IrisStreamEvent[] {
  return parseIrisSseChunk(rest ? `${rest}\n\n` : "").events;
}
