// @vitest-environment jsdom
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SpeechToText } from "./speech-to-text";
import { SERVER_TIMEOUT_MS } from "./use-speech-to-text";

const server = vi.hoisted(() => ({ provider: vi.fn(), transcribe: vi.fn() }));
vi.mock("./transcriber", () => ({
  serverVoiceProvider: () => server.provider(),
  transcriber: { transcribe: (...args: unknown[]) => server.transcribe(...args) },
}));

const getUserMedia = vi.fn();
const stopTrack = vi.fn();
const browserRecognition = vi.fn();

class FakeMediaRecorder {
  static options: unknown;
  state = "inactive";
  mimeType = "audio/webm";
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  constructor(_stream: unknown, options?: unknown) {
    FakeMediaRecorder.options = options;
  }
  start() {
    this.state = "recording";
  }
  stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob(["audio"]) });
    this.onstop?.();
  }
}

beforeEach(() => {
  vi.resetAllMocks();
  server.provider.mockResolvedValue("gemini");
  getUserMedia.mockResolvedValue({ getTracks: () => [{ stop: stopTrack }] });
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia } });
  vi.stubGlobal("MediaRecorder", FakeMediaRecorder);
  vi.stubGlobal("webkitSpeechRecognition", browserRecognition);
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
  vi.unstubAllGlobals();
});

function renderControl(overrides: Partial<React.ComponentProps<typeof SpeechToText>> = {}) {
  const props = { onAudio: vi.fn(), onTranscript: vi.fn(), onActiveChange: vi.fn(), ...overrides };
  render(<SpeechToText {...props} />);
  return props;
}

const mic = () => screen.findByRole("button", { name: "Start voice typing" });
const finish = () => screen.findByRole("button", { name: "Stop and use the text" });

async function record() {
  fireEvent.click(await mic());
  fireEvent.click(await finish());
}

describe("SpeechToText", () => {
  it("is hidden when the server has no voice, even if the browser could transcribe", async () => {
    server.provider.mockResolvedValue(null);
    renderControl();
    await waitFor(() => expect(server.provider).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: "Start voice typing" })).toBeNull();
  });

  it("is hidden when the host switches it off", async () => {
    renderControl({ enabled: false });
    await waitFor(() => expect(server.provider).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: "Start voice typing" })).toBeNull();
  });

  it("hands the recording itself to the host, with no transcription or browser engine", async () => {
    const props = renderControl();
    await record();
    await waitFor(() => expect(props.onAudio).toHaveBeenCalledTimes(1));
    expect(vi.mocked(props.onAudio).mock.calls[0][0]).toBeInstanceOf(Blob);
    expect(FakeMediaRecorder.options).toEqual({ audioBitsPerSecond: 32_000 });
    expect(server.transcribe).not.toHaveBeenCalled();
    expect(browserRecognition).not.toHaveBeenCalled();
    expect(props.onTranscript).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /Speech language/ })).toBeNull();
    expect(stopTrack).toHaveBeenCalled();
  });

  it("keeps recording past a minute and shows only the elapsed time", async () => {
    renderControl();
    const start = await mic();
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    try {
      await act(async () => {
        fireEvent.click(start);
      });
      await act(() => vi.advanceTimersByTimeAsync(135_000));
      expect(screen.getByRole("status").textContent).toContain("Listening… 2m 15s");
      expect(screen.getByRole("status").textContent).not.toContain("/");
      expect(stopTrack).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("turns speech into text on the company server when it runs Whisper", async () => {
    server.provider.mockResolvedValue("whisper");
    server.transcribe.mockResolvedValue("আমার কাজ");
    const props = renderControl();
    await record();
    await waitFor(() => expect(props.onTranscript).toHaveBeenCalledWith("আমার কাজ"));
    expect(props.onAudio).not.toHaveBeenCalled();
    expect(browserRecognition).not.toHaveBeenCalled();
  });

  it("shows a dismissable error when Whisper fails", async () => {
    server.provider.mockResolvedValue("whisper");
    server.transcribe.mockRejectedValue(new Error("503"));
    renderControl();
    await record();
    expect((await screen.findByRole("alert")).textContent).toContain(
      "I could not understand that audio.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Dismiss error" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says it took too long when Whisper times out", async () => {
    server.provider.mockResolvedValue("whisper");
    server.transcribe.mockImplementation(
      (_audio: Blob, signal: AbortSignal) =>
        new Promise((_resolve, reject) =>
          signal.addEventListener("abort", () => reject(new Error("aborted"))),
        ),
    );
    renderControl();
    fireEvent.click(await mic());
    const stopButton = await finish();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      fireEvent.click(stopButton);
      await act(() => vi.advanceTimersByTimeAsync(SERVER_TIMEOUT_MS));
    } finally {
      vi.useRealTimers();
    }
    expect((await screen.findByRole("alert")).textContent).toContain("took too long");
  });

  it("discards everything on Cancel or Escape", async () => {
    const props = renderControl();
    fireEvent.click(await mic());
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(props.onActiveChange).toHaveBeenLastCalledWith(false));

    fireEvent.click(await mic());
    await finish();
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());

    expect(props.onAudio).not.toHaveBeenCalled();
  });

  it("asks for microphone access when permission is denied", async () => {
    getUserMedia.mockRejectedValue(new DOMException("Denied", "NotAllowedError"));
    const props = renderControl();
    fireEvent.click(await mic());
    expect((await screen.findByRole("alert")).textContent).toContain("Microphone access is needed");
    expect(props.onAudio).not.toHaveBeenCalled();
  });

  it("ignores clicks while disabled", async () => {
    renderControl({ disabled: true });
    const button = (await mic()) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(getUserMedia).not.toHaveBeenCalled();
  });
});
