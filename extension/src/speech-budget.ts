/**
 * GLUE: the ceiling for paid speech-to-text. A video has its own ceiling (180 s, scraper/video.ts); this one is per
 * local calendar day, so hours of videos in Cloud mode cannot cost money without the reader noticing.
 *  - `createSpeechBudget`: seconds of audio per local day, kept in storage so a service-worker restart never forgets them;
 *  - `secondsOf`: how long the audio of a piece is (what would be billed);
 *  - `createSpeechGate`: what the background does with a `fedo/transcribe` request: count, send or refuse.
 * Pure: the clock, the storage and the transcriber are passed in. Same storage rules as picture-budget.ts, except for a
 * stored count that cannot be read (see `read`) and a local date that goes back (see `roll`).
 */
import type { AudioChunk, SpeechBudget, TranscriptionResult } from "@contracts";
import { dayOf } from "./picture-budget";

export interface SpeechBudgetOptions {
  /** the ceiling: seconds of audio per local day */
  perDaySec: number;
  /** ms, for tests */
  now?: () => number;
  /** the stored record (chrome.storage.local[SPEECH_BUDGET_KEY]); read once */
  load?: () => Promise<SpeechBudget | undefined>;
  /** write the record; called at most once per second, and never before `load` has answered */
  save?: (b: SpeechBudget) => void;
  /** for tests: how a later write is scheduled (default `setTimeout`) */
  defer?: (fn: () => void, ms: number) => void;
}

const SAVE_EVERY_MS = 1_000;
const DAY_NOTE_EVERY_MS = 60_000;
/** sums of seconds are compared and stored to the millisecond: 3 × 0.1 must not be more than 0.3 */
const round = (sec: number) => Math.round(sec * 1000) / 1000;

/** A later write. In Node (tests) the timer must not keep the process alive; in the browser it is a plain timeout. */
function later(fn: () => void, ms: number): void {
  const timer: unknown = setTimeout(fn, ms);
  (timer as { unref?: () => void } | null)?.unref?.();
}

const positive = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n > 0;

/** The ceiling the background uses: 60 minutes of video sound per local day. */
export const SPEECH_SEC_PER_DAY = 60 * 60;

export interface SpeechBudgetCounter {
  /**
   * All or nothing: a piece that would go over the ceiling is refused and takes nothing, so the ceiling is never exceeded.
   * `closeIfRefused`: a refusal also closes the day (see `close`), decided with the same clock reading. A piece refused
   * in the last moment of a day must not close the day that begins right after it.
   */
  take(sec: number, o?: { closeIfRefused?: boolean }): boolean;
  /** seconds that were taken for a piece that was not sent after all */
  giveBack(sec: number): void;
  /**
   * The day is over: what is left is too short for the piece that was just refused, so it is written off
   * (`usedSec` = `limitSec`). The popup then says that the limit is reached, and a shorter piece from another tab
   * is refused as well. A new local day starts at zero.
   */
  close(): void;
  snapshot(): SpeechBudget;
  /**
   * The stored count is known. A read that failed is not final: reading `ready` again asks the store once more, so the
   * gate, which waits for it before every piece, does not go on deciding on a count that started at zero.
   */
  ready: Promise<void>;
}

export function createSpeechBudget(o: SpeechBudgetOptions): SpeechBudgetCounter {
  const now = o.now ?? Date.now;
  const defer = o.defer ?? later;

  let day = dayOf(now());
  let used = 0;

  let loaded = !o.load;
  let dirty = false;
  let savedAt = -Infinity;
  let saveWaiting = false;
  let dayNoteAt = -Infinity;

  /**
   * A new local day starts at zero. Only a LATER day is new ("2026-12-09" sorts by date): a local date that goes back
   * (time zone, a corrected clock) keeps the count, or the same evening could be paid for twice.
   */
  const roll = () => {
    const today = dayOf(now());
    if (today > day) {
      day = today;
      used = 0;
    }
  };
  const snapshot = (): SpeechBudget => {
    roll();
    return { day, usedSec: used, limitSec: o.perDaySec };
  };

  const write = () => {
    saveWaiting = false;
    if (!dirty || !loaded) return;
    dirty = false;
    savedAt = now();
    try {
      o.save?.(snapshot());
    } catch (e) {
      console.debug("[fedo] speech budget not saved", e);
    }
  };
  const scheduleSave = () => {
    dirty = true;
    // before the stored count is known nothing is written: a smaller number must never overwrite today's count
    if (!loaded || saveWaiting) return;
    const wait = savedAt + SAVE_EVERY_MS - now();
    if (wait <= 0) return write();
    saveWaiting = true;
    defer(write, wait);
  };

  /**
   * Reads the stored count. Unlike the picture budget, a read that fails does not count as an answer: nothing is
   * written until one read has succeeded (a count that starts at zero must not replace the stored count of today,
   * which may be a used-up day), and the next `ready` reads again.
   */
  let reading: Promise<void> | undefined;
  const read = (): Promise<void> =>
    (reading ??= Promise.resolve()
      .then(o.load)
      .then((stored) => {
        roll();
        // what was taken before this answer is ADDED to the stored count of the same day; another day is ignored
        if (stored && typeof stored === "object" && stored.day === day && positive(stored.usedSec)) used = round(used + stored.usedSec);
        loaded = true;
        if (dirty) scheduleSave();
      })
      .catch((e) => {
        reading = undefined;
        console.debug("[fedo] speech budget not readable, counting from here and writing nothing", e);
      }));
  if (o.load) void read();

  /** the rest of the day is written off; the caller has rolled the day */
  const closeDay = () => {
    if (used >= o.perDaySec) return;
    used = o.perDaySec;
    scheduleSave();
  };

  return {
    take(sec, opt) {
      if (!positive(sec)) return false;
      roll();
      if (round(used + sec) > o.perDaySec) {
        if (opt?.closeIfRefused) closeDay();
        const t = now();
        if (t - dayNoteAt >= DAY_NOTE_EVERY_MS) {
          dayNoteAt = t;
          console.debug("[fedo] speech budget used up for today");
        }
        return false;
      }
      used = round(used + sec);
      scheduleSave();
      return true;
    },
    giveBack(sec) {
      if (!positive(sec)) return;
      roll();
      // after midnight the piece belongs to yesterday's count, which is gone: never below zero
      const next = Math.max(0, round(used - sec));
      if (next === used) return;
      used = next;
      scheduleSave();
    },
    close() {
      roll();
      closeDay();
    },
    snapshot,
    get ready() {
      return loaded ? Promise.resolve() : read();
    },
  };
}

// ── how long a piece is ────────────────────────────────────────────────────────────────

/** The scraper's encoder (scraper/video.ts → toWav): a 44-byte header, then 16 kHz, one channel, 16 bits per sample. */
const WAV_HEADER_BYTES = 44;
const WAV_BYTES_PER_SEC = 16_000 * 1 * 2;

/**
 * Seconds of audio in a piece = what speech-to-text would bill. Counted from the WAV bytes, not from t0..t1: at double
 * speed eight seconds of sound cover sixteen seconds of video. Bytes that give no length (not a WAV of the scraper):
 * the span of video time instead. An empty piece (the muted notice, the goodbye) is 0 seconds.
 */
export function secondsOf(chunk: Pick<AudioChunk, "audio" | "t0" | "t1">): number {
  if (typeof chunk.audio !== "string" || !chunk.audio) return 0;
  // base64: four characters carry three bytes; "=" at the end fills the last group up
  const b64 = chunk.audio;
  const padding = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
  const bytes = Math.floor((b64.length * 3) / 4) - padding;
  const sec = (bytes - WAV_HEADER_BYTES) / WAV_BYTES_PER_SEC;
  if (positive(sec)) return sec;
  const span = chunk.t1 - chunk.t0;
  return positive(span) ? span : 0;
}

// ── the gate in front of the transcriber ───────────────────────────────────────────────

/**
 * `fedo/transcribe` behind the day's ceiling. The seconds are taken BEFORE the request leaves:
 *  - refused: the piece is not sent and the answer says `limit: "day"`. A refused piece of a playing video closes the
 *    day (see `close`; in the same step as the refusal, so it is the day of the refusal that is closed); a refused
 *    final pass (`whole`, up to 90 s) does not, shorter pieces may still fit;
 *  - the transcriber answers "not configured": nothing was sent, the seconds go back;
 *  - the transcriber throws (ai/stt.ts throws on a timeout, a network error and every HTTP error): the seconds stay
 *    counted, the request may have been billed. The error goes on to the caller as before.
 */
export function createSpeechGate(o: {
  budget: Pick<SpeechBudgetCounter, "take" | "giveBack" | "ready">;
  transcribe: (chunk: AudioChunk) => Promise<TranscriptionResult>;
}): (chunk: AudioChunk) => Promise<TranscriptionResult> {
  return async (chunk) => {
    await o.budget.ready;
    const sec = secondsOf(chunk);
    // nothing to count: an empty piece is not sent by the transcriber either
    if (!sec) return o.transcribe(chunk);
    if (!o.budget.take(sec, { closeIfRefused: !chunk.whole })) {
      // an older page script reads this as a piece without speech
      return { configured: true, text: "", segments: [], limit: "day" };
    }
    const res = await o.transcribe(chunk);
    if (res.configured === false) o.budget.giveBack(sec);
    return res;
  };
}
