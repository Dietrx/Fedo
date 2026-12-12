/**
 * v0.4 TEXT SHOWN IN A VIDEO. The page hands over single still frames of the playing video (every few seconds);
 * this reads what is written in them, so hook lines, headlines and burned-in captions are scored like spoken words.
 *
 *   frame(s) ──► vision model (vision.ts `readFrames`) ──► ScreenText[] {t, text}
 *
 * The glue turns each ScreenText into a TranscriptChunk with source "screen"; transcript.ts keeps those apart from
 * speech and drops the ones that only repeat what was said (burned-in subtitles).
 *
 * Per video this remembers what it already returned: an overlay that stays on screen for 20 s is in four frames but
 * is one line of text. Never rejects; no answer = [] (the video is simply scored without that frame).
 * Contra round 2: reading a frame batch is a paid picture request. The Vision object built here from the config asks the
 * config's picture budget (`AnalyzerConfig.pictureBudget`) before it sends; a refusal is "no answer" = [].
 * Rule of this folder: no `chrome.*`, no `document`.
 */
import type { AnalyzerConfig, ScreenText, VideoFrames } from "@contracts";
import { createVision, type Vision } from "./vision";

export interface ScreenReader {
  read(frames: VideoFrames): Promise<ScreenText[]>;
}

const MAX_TRACKED_VIDEOS = 50;
/** Longer than any caption line; a screenshot of an article is cut here. */
const MAX_TEXT = 300;

/** For comparing only: case, punctuation and spacing do not make a new line of text. */
export const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export function createScreenReader(config: AnalyzerConfig, opts: { vision?: Vision } = {}): ScreenReader {
  // Never in offline mode: the local engine must not touch the network.
  // `createVision(config)` carries `config.pictureBudget` with it: `readFrames` takes 1 per batch.
  const vision = opts.vision ?? (config.mode === "mock" ? undefined : createVision(config));
  const seenByVideo = new Map<string, Set<string>>();

  function seenFor(key: string): Set<string> {
    const seen = seenByVideo.get(key) ?? new Set<string>();
    seenByVideo.delete(key); // re-insert → Map order = least recently used first
    seenByVideo.set(key, seen);
    if (seenByVideo.size > MAX_TRACKED_VIDEOS) seenByVideo.delete(seenByVideo.keys().next().value!);
    return seen;
  }

  return {
    async read(frames) {
      try {
        if (!vision?.readFrames || !Array.isArray(frames?.frames) || !frames.frames.length) return [];
        const texts = await vision.readFrames(frames.frames);
        if (!texts) return [];
        const seen = seenFor(`${frames.itemId}#${frames.mediaIndex}`);
        const out: ScreenText[] = [];
        texts.forEach((raw, i) => {
          const text = raw.length > MAX_TEXT ? raw.slice(0, MAX_TEXT - 1).trimEnd() + "…" : raw;
          const id = plain(text);
          // at least one real word; a lone number or symbol is not a message
          if (!/\p{L}{2,}/u.test(id) || seen.has(id)) return;
          seen.add(id);
          out.push({ t: Number.isFinite(frames.t?.[i]) ? frames.t[i]! : 0, text });
        });
        return out;
      } catch (e) {
        console.warn("[fedo:ai] screen text failed:", e instanceof Error ? e.message : e);
        return [];
      }
    },
  };
}
