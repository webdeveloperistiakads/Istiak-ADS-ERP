import { describe, expect, it } from "vitest";
import { pickVoice, speechChunks, speechText } from "./speech";

const voice = (name: string, lang: string, localService = true) => ({ name, lang, localService }) as SpeechSynthesisVoice;

describe("read aloud", () => {
  it("drops markdown, links and emoji but keeps the words", () => {
    expect(speechText("**Done** ✅ see [the page](https://x.io/a) now")).toBe("Done see the page now");
  });

  it("splits at the Bangla danda and keeps chunks short", () => {
    const chunks = speechChunks("আমি ভালো আছি। আপনার কাজে কীভাবে সাহায্য করতে পারি? ধন্যবাদ!", 30);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((c) => c.length <= 45)).toBe(true);
    expect(chunks.join(" ")).toContain("ধন্যবাদ!");
  });

  it("prefers a natural Bangla voice and never returns a non-Bangla one", () => {
    const voices = [
      voice("Microsoft David", "en-US"),
      voice("Microsoft Tanishaa", "bn-IN"),
      voice("Microsoft Nabanita Online (Natural)", "bn-BD", false),
    ];
    expect(pickVoice(voices, "bn")?.name).toContain("Nabanita");
    expect(pickVoice([voice("Microsoft David", "en-US")], "bn")).toBeUndefined();
  });
});
