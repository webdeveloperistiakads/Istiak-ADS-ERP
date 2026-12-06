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

let player: HTMLAudioElement | null = null;

/** The server's natural voice. Returns false when it is not available so a local voice can try. */
async function speakWithServer(text: string): Promise<boolean> {
  if (apiMode !== "http" || typeof Audio === "undefined") return false;
  try {
    if (!csrfToken()) await bootstrapCsrf();
    const token = csrfToken();
    const response = await fetch(`${API_PREFIX}/assistant/speak`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json", ...(token ? { [CSRF_HEADER]: token } : {}) },
      body: JSON.stringify({ text: text.slice(0, 1200) }),
    });
    if (!response.ok) return false;
    const url = URL.createObjectURL(await response.blob());
    player?.pause();
    player = new Audio(url);
    player.onended = () => URL.revokeObjectURL(url);
    await player.play();
    return true;
  } catch {
    return false;
  }
}

export async function speak(content: string): Promise<SpeakResult> {
  const text = speechText(content);
  if (!text) return "ok";
  const bangla = BANGLA.test(text);
  if (bangla && (await speakWithServer(text))) return "ok";
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return "unsupported";
  const synth = window.speechSynthesis;
  const voices = await loadVoices(synth);
  const voice = pickVoice(voices, bangla ? "bn" : "en");
  // A wrong-language voice reads Bangla letters as nonsense: better to say what is missing.
  if (bangla && !voice) return "no-bangla-voice";
  synth.cancel();
  for (const chunk of speechChunks(text)) {
    const utterance = new SpeechSynthesisUtterance(chunk);
    utterance.lang = voice?.lang ?? (bangla ? "bn-BD" : "en-US");
    if (voice) utterance.voice = voice;
    utterance.rate = bangla ? 0.92 : 1;
    synth.speak(utterance);
  }
  return "ok";
}
