/**
 * GLUE: what a video event does to the progress note of an item ("listening", "muted", "unavailable" + why).
 * Pure: the page script (content.ts) feeds it the scraper's notices and the speech-to-text answers.
 */
import type { TranscriptChunk, VideoProgress } from "@contracts";
import { dayOf } from "./picture-budget";

export type VideoEvent =
  /** the scraper started to listen to an audible video (also: a muted video was un-muted) */
  | { type: "listening"; durationSec?: number }
  /**
   * the scraper's muted notice: an empty audio chunk with `ended: false`.
   * `limitOver`: the page's limit day is over (createLimitDay), so a limit note that is still there is yesterday's
   */
  | { type: "muted"; durationSec?: number; limitOver?: boolean }
  | { type: "unavailable"; why: "browser" | "protected" | "silent" | "embedded" | "local" }
  /** speech-to-text was not asked (Local mode) or answered "not configured" (Cloud mode: this build has no endpoint) */
  | { type: "not-configured"; cloud: boolean }
  /** a transcription failed; `inARow` counts the failures since the last success */
  | { type: "stt-failed"; inARow: number }
  /** a piece was not sent: the day's ceiling for speech-to-text is reached (`TranscriptionResult.limit`) */
  | { type: "stt-limit" }
  /** the reader switched to Cloud mode */
  | { type: "mode-cloud" };

/** Nothing can change these on this page: the browser cannot capture, or the player does not let the extension hear it. */
export const isFinalReason = (p?: VideoProgress) => p?.phase === "unavailable" && (p.reason === "browser" || p.reason === "protected" || p.reason === undefined);

/** The next progress, `undefined` = no progress note any more, "keep" = change nothing. */
export function nextProgress(current: VideoProgress | undefined, ev: VideoEvent): VideoProgress | undefined | "keep" {
  if (isFinalReason(current)) return "keep";
  const coveredSec = current?.coveredSec ?? 0;
  const unavailable = (reason: NonNullable<VideoProgress["reason"]>): VideoProgress => ({ phase: "unavailable", coveredSec, reason });
  switch (ev.type) {
    case "listening":
      if (current?.phase === "transcribing") return "keep";
      // No speech-to-text in this build (a piece was answered "not configured"): "listening" and its countdown would promise a
      // result that cannot come on this page. The note stays, as for the muted notice below.
      if (current?.phase === "unavailable" && current.reason === "setup") return "keep";
      // a known length is not thrown away when the notice comes without one (un-mute)
      return { phase: "listening", coveredSec, durationSec: ev.durationSec ?? current?.durationSec, reason: undefined };
    case "muted":
      // No speech-to-text in this build: "muted" would promise something un-muting cannot deliver.
      if (current?.phase === "unavailable" && current.reason === "setup") return "keep";
      // The day's speech ceiling is reached: un-muting cannot deliver anything today either. (A tab that stayed open
      // over midnight: "It starts again tomorrow" is not true anymore, the muted note is.)
      if (current?.phase === "unavailable" && current.reason === "limit" && !ev.limitOver) return "keep";
      // Already muted, and the notice changes nothing (the scraper repeats it for every muted piece): no re-render of the
      // post's chip every few seconds under a pointer that rests on it.
      if (current?.phase === "muted" && current.etaAt === undefined && current.reason === undefined && (ev.durationSec ?? current.durationSec) === current.durationSec) return "keep";
      return { phase: "muted", coveredSec, durationSec: ev.durationSec ?? current?.durationSec, reason: undefined };
    case "unavailable":
      // "No audio track" after something was heard is not a reason to take the result away.
      if (ev.why === "silent" && current && current.coveredSec > 0) return "keep";
      return unavailable(ev.why);
    case "not-configured":
      return unavailable(ev.cloud ? "setup" : "local");
    case "stt-failed":
      return ev.inARow >= 2 ? unavailable("failed") : "keep";
    case "stt-limit":
      // Not final: it passes with the next local day (a "listening" notice or a piece that is sent again clears it).
      return unavailable("limit");
    case "mode-cloud":
      return current?.phase === "unavailable" && current.reason === "local" ? undefined : "keep";
  }
}

/**
 * The local day on which speech-to-text answered "limit". While it is still that day the page script sends no further
 * piece (the answer would be the same) and shows the note right away; on the next local day it asks again.
 * `hit(askedAt)`: the time the refused piece was SENT at. The refusal belongs to that day: an answer that comes back after
 * midnight must not block the day that has just begun.
 * Pure: the clock is passed in.
 */
export function createLimitDay(now: () => number = Date.now): { hit(askedAt?: number): void; active(): boolean } {
  let day: string | undefined;
  return {
    hit(askedAt = now()) {
      day = dayOf(askedAt);
    },
    active() {
      if (day !== undefined && day !== dayOf(now())) day = undefined;
      return day !== undefined;
    },
  };
}

/**
 * A scraper notice on a page that had a limit answer today (`active`, see createLimitDay). What the limit makes of it:
 *  - "note": the limit note instead of "Listening" or "Unmute the video" (both would promise what today cannot
 *    deliver), and a piece with audio is not sent. The muted notice only in Cloud mode: Local mode sends nothing anyway;
 *  - "skip": the final pass over the whole audio is not sent, it would be refused as well;
 *  - `undefined`: the limit has no say, the notice is handled as on every other day.
 */
export function onLimitDay(notice: "listening" | "muted" | "piece" | "whole", o: { active: boolean; cloud: boolean }): "note" | "skip" | undefined {
  if (!o.active) return undefined;
  if (notice === "whole") return "skip";
  if (notice === "muted" && !o.cloud) return undefined;
  return "note";
}

/**
 * A piece came back with `limit: "day"`: it was not sent. In this order: the piece is settled like every other answer
 * (`pendingAudio`), the page remembers the day the piece was asked on, the note is set, a last piece ends the video, and
 * only then a whole-session text that waited for this piece may run (`settled`, whole-audio.ts pieceSettled).
 */
export function pieceRefused(
  entry: { pendingAudio: number },
  o: { askedAt: number; ended: boolean; limit: { hit(askedAt?: number): void }; note(): void; finish(): void; settled(): void },
): void {
  entry.pendingAudio--;
  o.limit.hit(o.askedAt);
  o.note();
  if (o.ended) o.finish();
  o.settled();
}

/**
 * The note after the text of a piece came back.
 *  - "local": the reader switched to Local mode while the piece was on its way;
 *  - "limit": the day's limit was reached meanwhile (`stopped`: a later piece, of this or another video, was refused)
 *    and this video is not heard to its end: nothing follows today;
 *  - "heard": as on every other day ("listening", or "done" for the last piece).
 * `over`: it was the video's last piece and none is out. `limited`: the video carries the limit note already, so one of
 * its OWN pieces was refused. A video of which every piece was sent is "done", also when another video hit the limit.
 */
export function noteAfterText(o: { cloud: boolean; stopped: boolean; over: boolean; limited: boolean }): "local" | "limit" | "heard" {
  if (!o.cloud) return "local";
  if (o.stopped && (!o.over || o.limited)) return "limit";
  return "heard";
}

/**
 * The day's limit stopped the listening: nothing follows the last spoken sentence today, so it is not left open (an open
 * sentence keeps the LIVE badge). Closes the speech-to-text lines in place. True = one was open: the text is scored once
 * more. Captions and text read from the picture are left alone: they do not come from speech-to-text and keep coming.
 */
export function closeSpeech(transcript: Pick<TranscriptChunk, "source" | "isFinal">[]): boolean {
  let wasOpen = false;
  for (const c of transcript) {
    if (c.source !== "stt" || c.isFinal !== false) continue;
    c.isFinal = true;
    wasOpen = true;
  }
  return wasOpen;
}

/**
 * When the next result of a video that is being listened to is expected (`VideoProgress.nextAt`). Pure: the page script keeps
 * one per video and tells it what happened; every time is passed in.
 *
 * A result = the analysis of a piece's text on screen. So the countdown runs to the oldest piece that was sent and whose
 * result is not on screen yet (sent + latency). While none is out, the piece that is being recorded now counts: it is
 * expected to arrive when it is as long as the piece before it (the best guess the page has; before the first piece of a
 * listening session, the scraper's first piece length).
 */
export interface NextResult {
  /** pieces that were sent and whose result is not on screen yet, oldest first; `answered`: its text is back and is being analysed */
  out: { sentAt: number; answered: boolean }[];
  /** when the piece that is being recorded now is expected to arrive */
  pieceDue?: number;
}
export const newNextResult = (): NextResult => ({ out: [] });

export type NextEvent =
  /** capture of an audible video started, or a muted video was un-muted: the scraper begins with a first (short) piece */
  | { type: "listening"; now: number; firstPieceMs: number }
  /** a piece with audio arrived and goes to speech-to-text; `pieceSec` = its length */
  | { type: "sent"; now: number; pieceSec: number }
  /** the piece sent at `sentAt` was answered. `text: false`: nothing follows from it (no words, failed, refused, not configured) */
  | { type: "answered"; sentAt: number; text: boolean }
  /** an analysis result is on screen: the text of every answered piece is in it */
  | { type: "shown" };

/** A piece length the countdown believes: a jump in the video can make one piece look minutes long. */
const PIECE_MAX_SEC = 10;

/** Changes `n` in place. */
export function nextResult(n: NextResult, ev: NextEvent): void {
  switch (ev.type) {
    case "listening":
      n.pieceDue = ev.now + ev.firstPieceMs;
      return;
    case "sent":
      n.out.push({ sentAt: ev.now, answered: false });
      n.pieceDue = ev.now + Math.min(PIECE_MAX_SEC, Math.max(0, Number.isFinite(ev.pieceSec) ? ev.pieceSec : 0)) * 1000;
      return;
    case "answered": {
      const i = n.out.findIndex((o) => o.sentAt === ev.sentAt && !o.answered);
      if (i < 0) return;
      if (ev.text) n.out[i]!.answered = true;
      else n.out.splice(i, 1);
      return;
    }
    case "shown":
      n.out = n.out.filter((o) => !o.answered);
      return;
  }
}

/** ms since epoch when the next result is expected; `undefined` = not known (nothing was sent and nothing is being recorded). */
export function nextResultAt(n: NextResult | undefined, latencyMs: number): number | undefined {
  if (!n) return undefined;
  const oldest = n.out[0];
  if (oldest) return oldest.sentAt + latencyMs;
  return n.pieceDue === undefined ? undefined : n.pieceDue + latencyMs;
}

/**
 * The progress as the ui gets it: `nextAt` only while the video is listened to ("listening", "transcribing"). A video that
 * is done, muted or unavailable has no next result, so the field is taken away there, whatever was set before.
 */
export function withNextAt(p: VideoProgress, n: NextResult | undefined, latencyMs: number): VideoProgress {
  const { nextAt: _gone, ...rest } = p;
  if (p.phase !== "listening" && p.phase !== "transcribing") return rest;
  const nextAt = nextResultAt(n, latencyMs);
  return nextAt === undefined ? rest : { ...rest, nextAt };
}
