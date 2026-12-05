// @vitest-environment jsdom
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SpeechToText } from "./speech-to-text";
import { joinResults } from "./live-recognition";
import { SERVER_TIMEOUT_MS } from "./use-speech-to-text";

const server = vi.hoisted(() => ({ available: vi.fn(), transcribe: vi.fn() }));
vi.mock("./transcriber", () => ({
  serverTranscriptionAvailable: () => server.available(),
  transcriber: { transcribe: (...args: unknown[]) => server.transcribe(...args) },
}));

const getUserMedia = vi.fn();
const stopTrack = vi.fn();

class FakeMediaRecorder {
  state = "inactive";
  mimeType = "audio/webm";
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  start() {
    this.state = "recording";
  }
  stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob(["audio"]) });
    this.onstop?.();
  }
}

class FakeRecognition {
  static instances: FakeRecognition[] = [];
  lang = "";
  continuous = false;
  interimResults = false;
  onresult: ((event: unknown) => void) | null = null;
  onerror: ((event: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;
  constructor() {
    FakeRecognition.instances.push(this);
  }
  start() {}
  stop() {
    queueMicrotask(() => this.onend?.());
  }
  abort() {
    this.onend?.();
  }
  say(...phrases: string[]) {
    const results = phrases.map((transcript) => Object.assign([{ transcript }], { isFinal: true }));
    act(() => this.onresult?.({ results }));
  }
}

function useLive(enabled: boolean) {
  if (enabled) vi.stubGlobal("webkitSpeechRecognition", FakeRecognition);
}

beforeEach(() => {
  vi.resetAllMocks();
  window.localStorage.clear();
  FakeRecognition.instances = [];
  server.available.mockResolvedValue(true);
  getUserMedia.mockResolvedValue({ getTracks: () => [{ stop: stopTrack }] });
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia } });
  vi.stubGlobal("MediaRecorder", FakeMediaRecorder);
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
  vi.unstubAllGlobals();
});

function renderControl(overrides: Partial<React.ComponentProps<typeof SpeechToText>> = {}) {
  const props = { onTranscript: vi.fn(), onActiveChange: vi.fn(), ...overrides };
  render(<SpeechToText {...props} />);
  return props;
}

const mic = () => screen.findByRole("button", { name: "Start voice typing" });
const finish = () => screen.findByRole("button", { name: "Stop and use the text" });

describe("SpeechToText", () => {
  it("is hidden when neither the server nor the browser can transcribe", async () => {
    server.available.mockResolvedValue(false);
    renderControl();
    await waitFor(() => expect(server.available).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: "Start voice typing" })).toBeNull();
  });

  it("is hidden when the host switches it off", async () => {
    renderControl({ enabled: false });
    await waitFor(() => expect(server.available).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: "Start voice typing" })).toBeNull();
  });

  it("streams a live preview, then replaces it with the server's final text", async () => {
    useLive(true);
    server.transcribe.mockResolvedValue("Hello from Whisper.");
    const onPreview = vi.fn();
    const props = renderControl({ onPreview });

    fireEvent.click(await mic());
    await waitFor(() => expect(props.onActiveChange).toHaveBeenCalledWith(true));
    expect(FakeRecognition.instances[0].lang).toBe(navigator.language);
    FakeRecognition.instances[0].say("hello", "from browser");
    expect(onPreview).toHaveBeenLastCalledWith("hello from browser");

    fireEvent.click(await finish());
    await waitFor(() => expect(props.onTranscript).toHaveBeenCalledWith("Hello from Whisper."));
    expect(server.transcribe.mock.calls[0][0]).toBeInstanceOf(Blob);
    expect(onPreview).toHaveBeenLastCalledWith("");
    expect(stopTrack).toHaveBeenCalled();
    await waitFor(() => expect(props.onActiveChange).toHaveBeenLastCalledWith(false));
  });

  it("uses the live text when the server is off", async () => {
    useLive(true);
    server.available.mockResolvedValue(false);
    const props = renderControl();

    fireEvent.click(await mic());
    await finish();
    FakeRecognition.instances[0].say("live only text");
    fireEvent.click(await finish());

    await waitFor(() => expect(props.onTranscript).toHaveBeenCalledWith("live only text"));
    expect(server.transcribe).not.toHaveBeenCalled();
  });

  it("falls back to the live text when the server fails", async () => {
    useLive(true);
    server.transcribe.mockRejectedValue(new Error("503"));
    const props = renderControl();

    fireEvent.click(await mic());
    await finish();
    FakeRecognition.instances[0].say("kept from preview");
    fireEvent.click(await finish());

    await waitFor(() => expect(props.onTranscript).toHaveBeenCalledWith("kept from preview"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows a dismissable error when the server fails and there is no live text", async () => {
    server.transcribe.mockRejectedValue(new Error("503"));
    const props = renderControl();

    fireEvent.click(await mic());
    fireEvent.click(await finish());

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("I could not understand that audio.");
    expect(props.onTranscript).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss error" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("stops waiting for a slow server and uses the live text", async () => {
    useLive(true);
    server.transcribe.mockImplementation(
      (_audio: Blob, signal: AbortSignal) =>
        new Promise((_resolve, reject) =>
          signal.addEventListener("abort", () => reject(new Error("aborted"))),
        ),
    );
    const props = renderControl();

    fireEvent.click(await mic());
    await finish();
    FakeRecognition.instances[0].say("live text wins");
    const stopButton = await finish();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      fireEvent.click(stopButton);
      await act(() => vi.advanceTimersByTimeAsync(SERVER_TIMEOUT_MS));
    } finally {
      vi.useRealTimers();
    }

    await waitFor(() => expect(props.onTranscript).toHaveBeenCalledWith("live text wins"));
    expect((server.transcribe.mock.calls[0][1] as AbortSignal).aborted).toBe(true);
  });

  it("says it took too long when the server times out and there is no live text", async () => {
    server.transcribe.mockImplementation(
      (_audio: Blob, signal: AbortSignal) =>
        new Promise((_resolve, reject) =>
          signal.addEventListener("abort", () => reject(new Error("aborted"))),
        ),
    );
    renderControl();

    fireEvent.click(await mic());
    await finish();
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

  it("reports silence when nothing was heard", async () => {
    server.transcribe.mockResolvedValue("");
    renderControl();
    fireEvent.click(await mic());
    fireEvent.click(await finish());
    expect((await screen.findByRole("alert")).textContent).toContain("didn't catch any speech");
  });

  it("has no language button and leaves detection to the server", async () => {
    server.transcribe.mockResolvedValue("আমার কাজ");
    const props = renderControl();
    fireEvent.click(await mic());
    expect(screen.queryByRole("button", { name: /Speech language/ })).toBeNull();
    fireEvent.click(await finish());
    await waitFor(() => expect(props.onTranscript).toHaveBeenCalledWith("আমার কাজ"));
    expect(server.transcribe.mock.calls[0]).toHaveLength(2); // audio and signal only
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

  it("discards everything on Cancel or Escape", async () => {
    useLive(true);
    const props = renderControl();

    fireEvent.click(await mic());
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(props.onActiveChange).toHaveBeenLastCalledWith(false));

    fireEvent.click(await mic());
    await finish();
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());

    expect(server.transcribe).not.toHaveBeenCalled();
    expect(props.onTranscript).not.toHaveBeenCalled();
  });

  it("asks for microphone access when permission is denied", async () => {
    getUserMedia.mockRejectedValue(new DOMException("Denied", "NotAllowedError"));
    const props = renderControl();

    fireEvent.click(await mic());
    expect((await screen.findByRole("alert")).textContent).toContain("Microphone access is needed");
    expect(props.onTranscript).not.toHaveBeenCalled();
  });

  it("ignores clicks while disabled", async () => {
    renderControl({ disabled: true });
    const button = (await mic()) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(getUserMedia).not.toHaveBeenCalled();
  });
});

describe("joinResults", () => {
  it("joins final and interim pieces into one transcript", () => {
    const results = [[{ transcript: " good " }], [{ transcript: "morning" }], [{ transcript: "" }]];
    expect(joinResults({ results } as never)).toBe("good morning");
  });
});
