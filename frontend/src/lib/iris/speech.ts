/**
 * Read aloud. Bangla goes to the server's Gemini voice (natural, nothing to install); if that is
 * unavailable it falls back to a real installed Bangla voice, and says so when there is none.
 */
import { API_PREFIX, CSRF_HEADER, bootstrapCsrf, csrfToken } from "@/lib/api/http/fetcher";
import { apiMode } from "@/lib/api/client";

export type SpeakResult = "ok" | "unsupported" | "no-bangla-voice";

const BANGLA = /[ঀ-৿]/;

/** Markdown, links, emoji and symbols are noise when spoken; sentences are what a voice needs. */
export function speechText(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[*_`#>|~]+/g, " ")
    .replace(/^\s*[-•]\s+/gm, "")
    .replace(/\p{Extended_Pictographic}/gu, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, ". ")
    .trim();
}

/** Short chunks: browsers stop long utterances after ~15 s and read short ones more clearly. */
export function speechChunks(text: string, max = 160): string[] {
  const sentences = text.match(/[^।.!?]+[।.!?]*/g) ?? [text];
  const chunks: string[] = [];
  let current = "";
  for (const sentence of sentences.map((s) => s.trim()).filter(Boolean)) {
    if (current && current.length + sentence.length + 1 > max) {
      chunks.push(current);
      current = "";
    }
    current = current ? `${current} ${sentence}` : sentence;
    while (current.length > max * 1.5) {
      const cut = current.lastIndexOf(" ", max);
      chunks.push(current.slice(0, cut > 0 ? cut : max));
      current = current.slice(cut > 0 ? cut + 1 : max);
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

/** The best installed voice for a language prefix: natural/online voices first, bn-BD before bn-IN. */
export function pickVoice(voices: SpeechSynthesisVoice[], prefix: string): SpeechSynthesisVoice | undefined {
  const matches = voices.filter((v) => v.lang.toLowerCase().replace("_", "-").startsWith(prefix));
  const score = (v: SpeechSynthesisVoice) =>
    (/natural|online/i.test(v.name) ? 4 : 0) + (/bn-bd/i.test(v.lang) ? 2 : 0) + (v.localService ? 0 : 1);
  return matches.sort((a, b) => score(b) - score(a))[0];
}

function loadVoices(synth: SpeechSynthesis): Promise<SpeechSynthesisVoice[]> {
  const now = synth.getVoices();
  if (now.length) return Promise.resolve(now);
  return new Promise((resolve) => {
    const done = () => resolve(synth.getVoices());
    synth.addEventListener("voiceschanged", done, { once: true });
    setTimeout(done, 1500);
  });
}

export type SpeechState = "idle" | "loading" | "playing";

let player: HTMLAudioElement | null = null;
/** Bumped by every new request and by stop, so an older one stops quietly. */
let session = 0;
/** Audio already asked for, by sentence: a second click, or a hover before the click, costs nothing. */
const audioCache = new Map<string, Promise<Blob | null>>();

async function fetchChunk(text: string): Promise<Blob | null> {
  if (apiMode !== "http") return null;
  try {
    if (!csrfToken()) await bootstrapCsrf();
    const token = csrfToken();
    const response = await fetch(`${API_PREFIX}/assistant/speak`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json", ...(token ? { [CSRF_HEADER]: token } : {}) },
      body: JSON.stringify({ text }),
    });
    return response.ok ? await response.blob() : null;
  } catch {
    return null;
  }
}

function chunkAudio(text: string): Promise<Blob | null> {
  let cached = audioCache.get(text);
  if (!cached) {
    cached = fetchChunk(text).then((blob) => {
      if (!blob) audioCache.delete(text); // a failure must not be remembered
      return blob;
    });
    audioCache.set(text, cached);
    if (audioCache.size > 60) audioCache.delete(audioCache.keys().next().value as string);
  }
  return cached;
}

/** Short first sentence: audio for it arrives sooner, so speech starts earlier. */
function serverChunks(text: string): string[] {
  return speechChunks(text, 140);
}

/** Start generating the voice before the click (pointer over the button). Bangla only. */
export function prefetchSpeech(content: string): void {
  const text = speechText(content);
  if (!text || !BANGLA.test(text) || apiMode !== "http") return;
  for (const chunk of serverChunks(text).slice(0, 2)) void chunkAudio(chunk);
}

export function stopSpeech(): void {
  session += 1;
  player?.pause();
  player = null;
  if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
}

function playBlob(blob: Blob, mine: number): Promise<void> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    player = audio;
    const done = () => {
      URL.revokeObjectURL(url);
      resolve();
    };
    audio.onended = done;
    audio.onerror = done;
    audio.onpause = () => mine !== session && done();
    void audio.play().catch(done);
  });
}

/** Speaks with the server voice. Resolves true once the FIRST sentence is playing, false if it can't. */
async function speakWithServer(text: string, mine: number, onState?: (state: SpeechState) => void): Promise<boolean> {
  if (apiMode !== "http" || typeof Audio === "undefined") return false;
  const chunks = serverChunks(text);
  const first = await chunkAudio(chunks[0]);
  if (mine !== session) return true; // stopped or replaced while loading: nothing more to do
  if (!first) return false;
  chunks.slice(1, 3).forEach((chunk) => void chunkAudio(chunk)); // the next ones load while this plays
  void (async () => {
    onState?.("playing");
    await playBlob(first, mine);
    for (let i = 1; i < chunks.length && mine === session; i++) {
      if (chunks[i + 2]) void chunkAudio(chunks[i + 2]);
      const blob = await chunkAudio(chunks[i]);
      if (!blob || mine !== session) break;
      await playBlob(blob, mine);
    }
    if (mine === session) onState?.("idle");
  })();
  return true;
}

export async function speak(content: string, onState?: (state: SpeechState) => void): Promise<SpeakResult> {
  const text = speechText(content);
  if (!text) return "ok";
  stopSpeech();
  const mine = session;
  const bangla = BANGLA.test(text);
  onState?.("loading");
  if (bangla && (await speakWithServer(text, mine, onState))) return "ok";
  if (mine !== session) return "ok";
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    onState?.("idle");
    return "unsupported";
  }
  const synth = window.speechSynthesis;
  const voices = await loadVoices(synth);
  const voice = pickVoice(voices, bangla ? "bn" : "en");
  // A wrong-language voice reads Bangla letters as nonsense: better to say what is missing.
  if (bangla && !voice) {
    onState?.("idle");
    return "no-bangla-voice";
  }
  synth.cancel();
  const chunks = speechChunks(text);
  chunks.forEach((chunk, index) => {
    const utterance = new SpeechSynthesisUtterance(chunk);
    if (index === 0) utterance.onstart = () => onState?.("playing");
    if (index === chunks.length - 1) utterance.onend = () => onState?.("idle");
    utterance.lang = voice?.lang ?? (bangla ? "bn-BD" : "en-US");
    if (voice) utterance.voice = voice;
    utterance.rate = bangla ? 0.92 : 1;
    synth.speak(utterance);
  });
  return "ok";
}
