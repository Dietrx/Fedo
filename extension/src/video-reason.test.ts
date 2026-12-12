/**
 * The video note (video-reason.ts): which event leads to which progress. Pure, no chrome.*, no network.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { TranscriptChunk, VideoProgress, VideoUnavailableReason } from "@contracts";
import { closeSpeech, createLimitDay, isFinalReason, newNextResult, nextProgress, nextResult, nextResultAt, noteAfterText, onLimitDay, pieceRefused, withNextAt, type VideoEvent } from "./video-reason";

const unavailable = (reason?: VideoUnavailableReason, coveredSec = 0): VideoProgress => ({ phase: "unavailable", coveredSec, ...(reason ? { reason } : {}) });
const ALL_EVENTS: VideoEvent[] = [
  { type: "listening", durationSec: 30 },
  { type: "muted", durationSec: 30 },
  { type: "unavailable", why: "local" },
  { type: "unavailable", why: "silent" },
  { type: "unavailable", why: "embedded" },
  { type: "unavailable", why: "browser" },
  { type: "unavailable", why: "protected" },
  { type: "not-configured", cloud: true },
  { type: "not-configured", cloud: false },
  { type: "stt-failed", inARow: 5 },
  { type: "stt-limit" },
  { type: "mode-cloud" },
];
/** runs the events one after another, as content.ts does ("keep" = unchanged) */
function play(start: VideoProgress | undefined, ...events: VideoEvent[]): VideoProgress | undefined {
  let p = start;
  for (const ev of events) {
    const next = nextProgress(p, ev);
    if (next !== "keep") p = next;
  }
  return p;
}

test("isFinalReason: browser, protected and an unavailable without a reason", () => {
  assert.equal(isFinalReason(unavailable("browser")), true);
  assert.equal(isFinalReason(unavailable("protected")), true);
  assert.equal(isFinalReason(unavailable()), true);
  for (const reason of ["local", "silent", "setup", "failed", "embedded", "limit"] as const) assert.equal(isFinalReason(unavailable(reason)), false, reason);
  assert.equal(isFinalReason({ phase: "listening", coveredSec: 0 }), false);
  assert.equal(isFinalReason({ phase: "done", coveredSec: 9, reason: "silent" }), false);
  assert.equal(isFinalReason(undefined), false);
});

test("final reasons are never replaced, by any event", () => {
  for (const current of [unavailable("browser"), unavailable("protected"), unavailable()]) {
    for (const ev of ALL_EVENTS) assert.equal(nextProgress(current, ev), "keep", `${current.reason} + ${ev.type}`);
  }
});

test("listening: from second 0, with the duration, and without a reason", () => {
  assert.deepEqual(nextProgress(undefined, { type: "listening", durationSec: 42 }), { phase: "listening", coveredSec: 0, durationSec: 42, reason: undefined });
  assert.deepEqual(nextProgress({ phase: "done", coveredSec: 18, durationSec: 42 }, { type: "listening", durationSec: 42 }), { phase: "listening", coveredSec: 18, durationSec: 42, reason: undefined });
});

test("listening: a piece that is being transcribed is not taken back", () => {
  assert.equal(nextProgress({ phase: "transcribing", coveredSec: 6, etaAt: 99 }, { type: "listening" }), "keep");
});

test("listening clears a non-final reason (local, silent, failed, embedded, limit)", () => {
  for (const reason of ["local", "silent", "failed", "embedded", "limit"] as const) {
    const next = nextProgress(unavailable(reason, 4), { type: "listening", durationSec: 20 });
    assert.deepEqual(next, { phase: "listening", coveredSec: 4, durationSec: 20, reason: undefined }, reason);
  }
});

test("listening: kept away on a build without speech-to-text, so no countdown to a result that cannot come", () => {
  // the first piece was answered "not configured"; the reader mutes and un-mutes, the scraper says "listening" again
  const setup = play(undefined, { type: "listening", durationSec: 30 }, { type: "not-configured", cloud: true });
  assert.deepEqual(setup, unavailable("setup"));
  assert.equal(nextProgress(setup, { type: "listening", durationSec: 30 }), "keep");
  const after = play(setup, { type: "muted" }, { type: "listening", durationSec: 30 });
  assert.deepEqual(after, unavailable("setup"), "the note stays “not set up”");
  // content.ts tells the countdown about every listening notice; the note that travels to the ui carries no time
  const n = newNextResult();
  nextResult(n, { type: "listening", now: 100_000, firstPieceMs: 4000 });
  assert.equal("nextAt" in withNextAt(after!, n, 6000), false);
  // Local mode is different: the reader can switch to Cloud, and a new listening notice asks again
  assert.equal((nextProgress(unavailable("local"), { type: "listening" }) as VideoProgress).phase, "listening");
});

test("muted: whatever the phase was, with what was heard kept", () => {
  assert.deepEqual(nextProgress(undefined, { type: "muted", durationSec: 30 }), { phase: "muted", coveredSec: 0, durationSec: 30, reason: undefined });
  for (const phase of ["listening", "transcribing", "done", "muted"] as const) {
    const next = nextProgress({ phase, coveredSec: 12, durationSec: 30, etaAt: 5 }, { type: "muted" });
    assert.deepEqual(next, { phase: "muted", coveredSec: 12, durationSec: 30, reason: undefined }, phase);
  }
  for (const reason of ["local", "silent", "failed", "embedded"] as const) {
    const next = nextProgress(unavailable(reason), { type: "muted", durationSec: 9 });
    assert.deepEqual(next, { phase: "muted", coveredSec: 0, durationSec: 9, reason: undefined }, reason);
  }
});

test("muted: a repeated notice that changes nothing keeps the note as it is (no re-render every few seconds)", () => {
  const muted: VideoProgress = { phase: "muted", coveredSec: 12, durationSec: 30 };
  assert.equal(nextProgress(muted, { type: "muted" }), "keep", "no duration in the notice: the known one stands");
  assert.equal(nextProgress(muted, { type: "muted", durationSec: 30 }), "keep");
  assert.equal(nextProgress(muted, { type: "muted", durationSec: 30, limitOver: true }), "keep");
  assert.equal(nextProgress({ ...muted, reason: undefined }, { type: "muted" }), "keep");
  // something changes: a new object, as before
  assert.deepEqual(nextProgress(muted, { type: "muted", durationSec: 31 }), { phase: "muted", coveredSec: 12, durationSec: 31, reason: undefined }, "another duration");
  assert.deepEqual(nextProgress({ ...muted, etaAt: 5 }, { type: "muted" }), { phase: "muted", coveredSec: 12, durationSec: 30, reason: undefined }, "a countdown goes");
  assert.deepEqual(nextProgress({ phase: "muted", coveredSec: 12 }, { type: "muted", durationSec: 30 }), { phase: "muted", coveredSec: 12, durationSec: 30, reason: undefined }, "the length becomes known");
  // a muted video keeps its note through a run of notices; un-muting still turns it into "listening"
  assert.deepEqual(play(muted, { type: "muted" }, { type: "muted" }, { type: "muted", durationSec: 30 }), muted);
  assert.equal(play(muted, { type: "muted" }, { type: "listening", durationSec: 30 })?.phase, "listening");
});

test("muted: kept away on a final reason, on a build without speech-to-text and on a day whose speech limit is reached", () => {
  assert.equal(nextProgress(unavailable("browser"), { type: "muted" }), "keep");
  assert.equal(nextProgress(unavailable("protected"), { type: "muted" }), "keep");
  assert.equal(nextProgress(unavailable(), { type: "muted" }), "keep");
  assert.equal(nextProgress(unavailable("setup"), { type: "muted", durationSec: 30 }), "keep");
  assert.equal(nextProgress(unavailable("limit"), { type: "muted", durationSec: 30 }), "keep");
  assert.equal(nextProgress(unavailable("limit", 14), { type: "muted" }), "keep");
});

test("listening → muted → listening: the phases follow, the seconds heard stay", () => {
  const a = play(undefined, { type: "listening", durationSec: 60 });
  assert.equal(a?.phase, "listening");
  const heard: VideoProgress = { ...a!, coveredSec: 14 }; // a transcription came back in between
  const b = play(heard, { type: "muted" });
  assert.deepEqual([b?.phase, b?.coveredSec, b?.durationSec], ["muted", 14, 60]);
  const c = play(b, { type: "listening", durationSec: 60 });
  assert.deepEqual([c?.phase, c?.coveredSec, c?.durationSec], ["listening", 14, 60]);
  const d = play(c, { type: "muted" });
  assert.deepEqual([d?.phase, d?.coveredSec], ["muted", 14]);
});

test("unavailable: local, embedded, protected and browser set their reason", () => {
  for (const why of ["local", "embedded", "protected", "browser"] as const) {
    assert.deepEqual(nextProgress(undefined, { type: "unavailable", why }), { phase: "unavailable", coveredSec: 0, reason: why }, why);
    assert.deepEqual(nextProgress({ phase: "listening", coveredSec: 7, durationSec: 30 }, { type: "unavailable", why }), { phase: "unavailable", coveredSec: 7, reason: why }, why);
  }
});

test("unavailable silent: only when nothing was heard yet", () => {
  assert.deepEqual(nextProgress(undefined, { type: "unavailable", why: "silent" }), { phase: "unavailable", coveredSec: 0, reason: "silent" });
  assert.deepEqual(nextProgress({ phase: "listening", coveredSec: 0 }, { type: "unavailable", why: "silent" }), { phase: "unavailable", coveredSec: 0, reason: "silent" });
  assert.equal(nextProgress({ phase: "listening", coveredSec: 12 }, { type: "unavailable", why: "silent" }), "keep");
});

test("not-configured: Cloud mode means this build has no speech-to-text, Local mode means Local mode", () => {
  assert.deepEqual(nextProgress({ phase: "transcribing", coveredSec: 0 }, { type: "not-configured", cloud: true }), { phase: "unavailable", coveredSec: 0, reason: "setup" });
  assert.deepEqual(nextProgress({ phase: "listening", coveredSec: 3 }, { type: "not-configured", cloud: false }), { phase: "unavailable", coveredSec: 3, reason: "local" });
});

test("stt-failed: one failure keeps, the second in a row gives 'failed'", () => {
  const current: VideoProgress = { phase: "listening", coveredSec: 6 };
  assert.equal(nextProgress(current, { type: "stt-failed", inARow: 1 }), "keep");
  assert.deepEqual(nextProgress(current, { type: "stt-failed", inARow: 2 }), { phase: "unavailable", coveredSec: 6, reason: "failed" });
  assert.deepEqual(nextProgress(current, { type: "stt-failed", inARow: 3 }), { phase: "unavailable", coveredSec: 6, reason: "failed" });
});

test("mode-cloud: clears 'local' and nothing else", () => {
  assert.equal(nextProgress(unavailable("local"), { type: "mode-cloud" }), undefined);
  assert.equal(play(undefined, { type: "unavailable", why: "local" }, { type: "mode-cloud" }), undefined);
  for (const reason of ["silent", "setup", "failed", "embedded", "limit", "browser", "protected"] as const) assert.equal(nextProgress(unavailable(reason), { type: "mode-cloud" }), "keep", reason);
  assert.equal(nextProgress({ phase: "listening", coveredSec: 2 }, { type: "mode-cloud" }), "keep");
  assert.equal(nextProgress({ phase: "muted", coveredSec: 0 }, { type: "mode-cloud" }), "keep");
  assert.equal(nextProgress(undefined, { type: "mode-cloud" }), "keep");
});

// ── the day's ceiling for speech-to-text ─────────────────────────────────────────────────

test("stt-limit: 'unavailable' with the reason 'limit', whatever the phase was; what was heard stays counted", () => {
  assert.deepEqual(nextProgress(undefined, { type: "stt-limit" }), { phase: "unavailable", coveredSec: 0, reason: "limit" });
  for (const phase of ["listening", "transcribing", "done", "muted"] as const) {
    const next = nextProgress({ phase, coveredSec: 12, durationSec: 60, etaAt: 5 }, { type: "stt-limit" });
    assert.deepEqual(next, { phase: "unavailable", coveredSec: 12, reason: "limit" }, phase);
  }
  for (const reason of ["local", "silent", "setup", "failed", "embedded", "limit"] as const) {
    assert.deepEqual(nextProgress(unavailable(reason, 7), { type: "stt-limit" }), { phase: "unavailable", coveredSec: 7, reason: "limit" }, reason);
  }
});

test("stt-limit is not final: it passes with the next 'listening', and other reasons can replace it", () => {
  const limited = play({ phase: "transcribing", coveredSec: 9, durationSec: 40 }, { type: "stt-limit" });
  assert.deepEqual(limited, { phase: "unavailable", coveredSec: 9, reason: "limit" });
  assert.equal(isFinalReason(limited), false);
  // the next local day: the scraper listens again
  assert.deepEqual(play(limited, { type: "listening", durationSec: 40 }), { phase: "listening", coveredSec: 9, durationSec: 40, reason: undefined });
  // the reader switched to Local mode meanwhile
  assert.deepEqual(play(limited, { type: "not-configured", cloud: false }), { phase: "unavailable", coveredSec: 9, reason: "local" });
  // one failed piece changes nothing, as everywhere
  assert.equal(nextProgress(limited, { type: "stt-failed", inARow: 1 }), "keep");
});

test("stt-limit → muted → stt-limit: the note stays through a muted stretch", () => {
  const p = play({ phase: "listening", coveredSec: 20, durationSec: 60 }, { type: "stt-limit" }, { type: "muted", durationSec: 60 }, { type: "stt-limit" });
  assert.deepEqual(p, { phase: "unavailable", coveredSec: 20, reason: "limit" });
});

test("limit day: active from the limit answer until local midnight, then pieces are sent again", () => {
  const clock = { t: new Date(2026, 11, 9, 22, 0, 0, 0).getTime() };
  const limit = createLimitDay(() => clock.t);
  assert.equal(limit.active(), false, "nothing was refused yet");
  limit.hit();
  assert.equal(limit.active(), true);
  clock.t = new Date(2026, 11, 9, 23, 59, 59, 999).getTime();
  assert.equal(limit.active(), true, "still the same local day");
  clock.t = new Date(2026, 11, 10, 0, 0, 0, 0).getTime();
  assert.equal(limit.active(), false, "the next local day");
  clock.t = new Date(2026, 11, 10, 9, 0, 0, 0).getTime();
  assert.equal(limit.active(), false);
  // reached again on the new day
  limit.hit();
  limit.hit();
  assert.equal(limit.active(), true);
  clock.t = new Date(2026, 11, 11, 9, 0, 0, 0).getTime();
  assert.equal(limit.active(), false);
});

test("limit day: a clock that went back to the day of the limit does not bring it back", () => {
  const clock = { t: new Date(2026, 11, 9, 23, 0, 0, 0).getTime() };
  const limit = createLimitDay(() => clock.t);
  limit.hit();
  clock.t = new Date(2026, 11, 10, 0, 30, 0, 0).getTime();
  assert.equal(limit.active(), false);
  clock.t = new Date(2026, 11, 9, 23, 30, 0, 0).getTime();
  assert.equal(limit.active(), false, "the background decides anyway: the next piece is simply asked");
});

test("limit day: the day the piece was ASKED on counts; an answer that comes back after midnight does not block the new day", () => {
  const askedAt = new Date(2026, 11, 9, 23, 59, 59, 980).getTime();
  const clock = { t: new Date(2026, 11, 10, 0, 0, 0, 20).getTime() };
  const limit = createLimitDay(() => clock.t);
  limit.hit(askedAt);
  assert.equal(limit.active(), false, "the refusal was yesterday's");
  clock.t = new Date(2026, 11, 10, 15, 0, 0, 0).getTime();
  assert.equal(limit.active(), false);
  // asked and answered on the same day: as before
  limit.hit(clock.t - 300);
  assert.equal(limit.active(), true);
  clock.t = new Date(2026, 11, 11, 0, 0, 1, 0).getTime();
  assert.equal(limit.active(), false);
});

test("on a limit day: no 'Listening', no 'Unmute the video', no piece and no final pass is sent", () => {
  const today = { active: true, cloud: true };
  assert.equal(onLimitDay("listening", today), "note", "a new video says that the limit is reached");
  assert.equal(onLimitDay("piece", today), "note", "the piece is not sent");
  assert.equal(onLimitDay("whole", today), "skip", "the second upload would be refused as well");
  assert.equal(onLimitDay("muted", today), "note", "a new video that starts muted: un-muting cannot deliver anything today");
  // Local mode sends nothing anyway: the muted note is as on every other day
  assert.equal(onLimitDay("muted", { active: true, cloud: false }), undefined);
  // no limit answer today (or the day is over): everything as usual
  for (const notice of ["listening", "muted", "piece", "whole"] as const) {
    for (const cloud of [true, false]) assert.equal(onLimitDay(notice, { active: false, cloud }), undefined, `${notice}, cloud ${cloud}`);
  }
});

test("a new muted video on a limit day gets the limit note; the next day the muted note replaces it", () => {
  // content.ts applies stt-limit for onLimitDay("muted") === "note"
  const limited = play(undefined, { type: "stt-limit" });
  assert.deepEqual(limited, { phase: "unavailable", coveredSec: 0, reason: "limit" });
  // still the limit day (Local mode: the notice comes through as "muted"): the note stays
  assert.deepEqual(play(limited, { type: "muted", durationSec: 30 }), limited);
  assert.deepEqual(play(limited, { type: "muted", durationSec: 30, limitOver: false }), limited);
  // the tab stayed open over midnight: "It starts again tomorrow" is not true anymore
  assert.deepEqual(play(limited, { type: "muted", durationSec: 30, limitOver: true }), { phase: "muted", coveredSec: 0, durationSec: 30, reason: undefined });
  // `limitOver` touches nothing else
  assert.equal(nextProgress(unavailable("setup"), { type: "muted", limitOver: true }), "keep");
  assert.equal(nextProgress(unavailable("browser"), { type: "muted", limitOver: true }), "keep");
});

test("a refused piece: settled, the day it was asked on remembered, the note set, then a waiting whole text may run", () => {
  const steps: string[] = [];
  const entry = { pendingAudio: 2 };
  const o = (ended: boolean) => ({
    askedAt: 1234,
    ended,
    limit: { hit: (askedAt?: number) => void steps.push(`hit ${askedAt}`) },
    note: () => void steps.push(`note, ${entry.pendingAudio} out`),
    finish: () => void steps.push("finish"),
    settled: () => void steps.push(`settled, ${entry.pendingAudio} out`),
  });
  pieceRefused(entry, o(false));
  assert.equal(entry.pendingAudio, 1, "the piece is not 'in transcription' anymore");
  assert.deepEqual(steps, ["hit 1234", "note, 1 out", "settled, 1 out"]);
  steps.length = 0;
  // the video's last piece: the video is closed before the whole text may run
  pieceRefused(entry, o(true));
  assert.equal(entry.pendingAudio, 0);
  assert.deepEqual(steps, ["hit 1234", "note, 0 out", "finish", "settled, 0 out"]);
});

test("the note after a piece's text: the limit note only for a video that is not heard to its end", () => {
  const usual = { cloud: true, stopped: false, over: false, limited: false };
  assert.equal(noteAfterText(usual), "heard");
  assert.equal(noteAfterText({ ...usual, over: true }), "heard");
  // the limit was reached while the piece was on its way and the video goes on: nothing follows today
  assert.equal(noteAfterText({ ...usual, stopped: true }), "limit");
  assert.equal(noteAfterText({ ...usual, stopped: true, limited: true }), "limit");
  // the video's last piece, and it was ANOTHER video whose piece was refused: every piece of this one was sent
  assert.equal(noteAfterText({ ...usual, stopped: true, over: true }), "heard");
  // an earlier piece that comes back after the video's own last piece was refused: not heard to its end
  assert.equal(noteAfterText({ ...usual, stopped: true, over: true, limited: true }), "limit");
  // Local mode wins, as before
  for (const stopped of [true, false]) for (const over of [true, false]) assert.equal(noteAfterText({ cloud: false, stopped, over, limited: stopped }), "local");
});

const line = (text: string, isFinal: boolean, source: TranscriptChunk["source"] = "stt"): TranscriptChunk => ({ itemId: "x:1", text, isFinal, t: 0, source });

test("closeSpeech: the open spoken sentence gets final and asks for one more scoring; nothing open, nothing asked", () => {
  const heard = [line("They are destroying our country.", true), line("Wake up,", false)];
  assert.equal(closeSpeech(heard), true);
  assert.deepEqual(heard.map((c) => [c.text, c.isFinal]), [["They are destroying our country.", true], ["Wake up,", true]], "the text itself is untouched");
  assert.equal(closeSpeech(heard), false, "the second time nothing is open: no second request");
  assert.equal(closeSpeech([]), false, "a video of which nothing was heard");
  assert.equal(closeSpeech([line("All said.", true), line("BREAKING", true, "screen")]), false);
});

test("closeSpeech: captions and text read from the picture are not closed", () => {
  const transcript = [line("a caption cue that still grows", false, "captions"), line("ON SCREEN", false, "screen"), line("spoken", false)];
  assert.equal(closeSpeech(transcript), true);
  assert.deepEqual(transcript.map((c) => c.isFinal), [false, false, true]);
  assert.equal(closeSpeech([line("a caption cue that still grows", false, "captions")]), false);
});

// ── the countdown to the next result (VideoProgress.nextAt) ──────────────────────────────
const LATENCY = 6_000;
const FIRST = 4_000;

test("next result: nothing known before listening starts; then the first piece's length plus the latency", () => {
  const n = newNextResult();
  assert.equal(nextResultAt(undefined, LATENCY), undefined);
  assert.equal(nextResultAt(n, LATENCY), undefined, "nothing sent, nothing being recorded");
  nextResult(n, { type: "listening", now: 100_000, firstPieceMs: FIRST });
  assert.equal(nextResultAt(n, LATENCY), 100_000 + FIRST + LATENCY);
});

test("next result: a sent piece is the next result until its analysis is on screen; then the piece being recorded, as long as the last one", () => {
  const n = newNextResult();
  nextResult(n, { type: "listening", now: 100_000, firstPieceMs: FIRST });
  // the first piece arrives after 3.2 s (it ended in a pause)
  nextResult(n, { type: "sent", now: 103_200, pieceSec: 3.2 });
  assert.equal(nextResultAt(n, LATENCY), 103_200 + LATENCY, "its own result");
  // its text is back and is being analysed: still the next result (the countdown must not jump ahead of a result that is about to show)
  nextResult(n, { type: "answered", sentAt: 103_200, text: true });
  assert.equal(nextResultAt(n, LATENCY), 103_200 + LATENCY);
  // on screen: now the piece that is being recorded counts, expected to be as long as the one before
  nextResult(n, { type: "shown" });
  assert.equal(nextResultAt(n, LATENCY), 103_200 + 3_200 + LATENCY);
});

test("next result: pieces that overlap keep the OLDEST one as the next result; a piece without words, a failed or a refused one drops out at once", () => {
  const n = newNextResult();
  nextResult(n, { type: "sent", now: 10_000, pieceSec: 4 });
  nextResult(n, { type: "sent", now: 14_000, pieceSec: 4 });
  assert.equal(nextResultAt(n, LATENCY), 10_000 + LATENCY, "the second piece does not push the countdown back");
  nextResult(n, { type: "answered", sentAt: 10_000, text: false });
  assert.equal(nextResultAt(n, LATENCY), 14_000 + LATENCY, "nothing follows from a piece without words");
  nextResult(n, { type: "answered", sentAt: 14_000, text: true });
  nextResult(n, { type: "sent", now: 18_000, pieceSec: 4 });
  nextResult(n, { type: "shown" });
  assert.equal(nextResultAt(n, LATENCY), 18_000 + LATENCY, "only answered pieces are in the shown result");
  nextResult(n, { type: "answered", sentAt: 18_000, text: false });
  assert.equal(nextResultAt(n, LATENCY), 18_000 + 4_000 + LATENCY);
  // an answer for a piece that is not out (a session that was reset meanwhile) changes nothing
  nextResult(n, { type: "answered", sentAt: 999, text: true });
  nextResult(n, { type: "shown" });
  assert.equal(nextResultAt(n, LATENCY), 22_000 + LATENCY);
});

test("next result: a piece length the video's clock cannot be trusted with (a jump, NaN, negative) is capped or counts as 0", () => {
  const at = (pieceSec: number) => { const n = newNextResult(); nextResult(n, { type: "sent", now: 50_000, pieceSec }); nextResult(n, { type: "answered", sentAt: 50_000, text: false }); return nextResultAt(n, LATENCY)! - 50_000 - LATENCY; };
  assert.equal(at(7.5), 7_500);
  assert.equal(at(600), 10_000, "a jump ahead in the video is not ten minutes of waiting");
  assert.equal(at(-3), 0);
  assert.equal(at(Number.NaN), 0);
});

test("next result: un-muting starts with a short first piece again", () => {
  const n = newNextResult();
  nextResult(n, { type: "sent", now: 10_000, pieceSec: 8 });
  nextResult(n, { type: "answered", sentAt: 10_000, text: false });
  nextResult(n, { type: "listening", now: 30_000, firstPieceMs: FIRST });
  assert.equal(nextResultAt(n, LATENCY), 30_000 + FIRST + LATENCY);
});

test("nextAt travels only with 'listening' and 'transcribing'; done, muted and unavailable clear it, whatever was set before", () => {
  const n = newNextResult();
  nextResult(n, { type: "listening", now: 100_000, firstPieceMs: FIRST });
  const want = 100_000 + FIRST + LATENCY;
  assert.equal(withNextAt({ phase: "listening", coveredSec: 0 }, n, LATENCY).nextAt, want);
  assert.equal(withNextAt({ phase: "transcribing", coveredSec: 4, etaAt: 5 }, n, LATENCY).nextAt, want);
  assert.equal(withNextAt({ phase: "transcribing", coveredSec: 4, etaAt: 5 }, n, LATENCY).etaAt, 5, "etaAt stays as it is");
  for (const phase of ["done", "muted", "unavailable"] as const) {
    const p = withNextAt({ phase, coveredSec: 3, durationSec: 20, nextAt: 123, reason: phase === "unavailable" ? "limit" : undefined }, n, LATENCY);
    assert.equal("nextAt" in p, false, phase);
    assert.deepEqual([p.phase, p.coveredSec, p.durationSec], [phase, 3, 20], "nothing else changes");
  }
  // listening, but nothing known (an entry that never got the listening notice): no invented time, and a stale one goes
  assert.equal("nextAt" in withNextAt({ phase: "listening", coveredSec: 0, nextAt: 123 }, undefined, LATENCY), false);
  assert.equal("nextAt" in withNextAt({ phase: "listening", coveredSec: 0 }, newNextResult(), LATENCY), false);
});

test("nextAt follows the events the page script sees: listening → piece → text → result → last piece → done", () => {
  const n = newNextResult();
  let p = play(undefined, { type: "listening", durationSec: 30 })!;
  nextResult(n, { type: "listening", now: 0, firstPieceMs: FIRST });
  assert.equal(withNextAt(p, n, LATENCY).nextAt, 10_000);
  nextResult(n, { type: "sent", now: 4_000, pieceSec: 4 });
  p = { ...p, phase: "transcribing" };
  assert.equal(withNextAt(p, n, LATENCY).nextAt, 10_000);
  nextResult(n, { type: "answered", sentAt: 4_000, text: true });
  nextResult(n, { type: "shown" });
  p = { ...p, phase: "listening", coveredSec: 4 };
  assert.equal(withNextAt(p, n, LATENCY).nextAt, 14_000);
  // muted in between: no countdown; the limit note: none either
  assert.equal(withNextAt(play(p, { type: "muted" })!, n, LATENCY).nextAt, undefined);
  assert.equal(withNextAt(play(p, { type: "stt-limit" })!, n, LATENCY).nextAt, undefined);
  assert.equal(withNextAt(play(p, { type: "unavailable", why: "local" })!, n, LATENCY).nextAt, undefined);
  assert.equal(withNextAt({ ...p, phase: "done" }, n, LATENCY).nextAt, undefined);
});
