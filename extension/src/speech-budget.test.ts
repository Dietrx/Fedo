/**
 * The speech budget (speech-budget.ts): 60 minutes of video sound a day, the count survives a restart, and the gate
 * that stands in front of the transcriber. A fake clock, a fake store and a fake transcriber: no chrome.*, no timers,
 * no network.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { AudioChunk, SpeechBudget, TranscriptionResult } from "@contracts";
import { SPEECH_SEC_PER_DAY, createSpeechBudget, createSpeechGate, secondsOf, type SpeechBudgetOptions } from "./speech-budget";

/** 8 o'clock in the morning, local time: far from midnight */
const MORNING = new Date(2026, 11, 9, 8, 0, 0, 0).getTime();
const TODAY = "2026-12-09";
const HOUR = 60 * 60;

function setup(over: Partial<SpeechBudgetOptions> = {}, start = MORNING) {
  const clock = { t: start };
  const saved: SpeechBudget[] = [];
  const later: Array<() => void> = [];
  const budget = createSpeechBudget({
    perDaySec: HOUR,
    now: () => clock.t,
    save: (b) => saved.push({ ...b }),
    defer: (fn) => later.push(fn),
    ...over,
  });
  const wait = (ms: number) => (clock.t += ms);
  /** run what was scheduled for later */
  const flush = () => {
    for (const fn of later.splice(0)) fn();
  };
  return { budget, clock, saved, later, wait, flush };
}

/** A WAV as the scraper makes it: 44 bytes of header, then 16 kHz mono 16 bit (the samples are not looked at). */
const wav = (sec: number) => Buffer.alloc(44 + Math.round(sec * 16_000) * 2).toString("base64");
const piece = (t0: number, t1: number, extra: Partial<AudioChunk> = {}): AudioChunk => ({ itemId: "x:1", audio: wav(t1 - t0), mime: "audio/wav", t0, t1, ended: false, ...extra });
const heard = (text: string): TranscriptionResult => ({ configured: true, text, segments: [{ text, t: 0 }] });

// ── the count per day ──────────────────────────────────────────────────────────────────

test("the ceiling the background uses is 60 minutes a day", () => {
  assert.equal(SPEECH_SEC_PER_DAY, 3600);
});

test("take counts seconds, also parts of a second", () => {
  const { budget } = setup();
  assert.deepEqual(budget.snapshot(), { day: TODAY, usedSec: 0, limitSec: HOUR });
  assert.equal(budget.take(8), true);
  assert.equal(budget.take(5.2), true);
  assert.equal(budget.take(0.1), true);
  assert.equal(budget.take(0.1), true);
  assert.equal(budget.take(0.1), true);
  assert.deepEqual(budget.snapshot(), { day: TODAY, usedSec: 13.5, limitSec: HOUR });
});

test("60 minutes in a day, then nothing; the next local day counts from zero", () => {
  const { budget, clock } = setup();
  for (let i = 0; i < 450; i++) assert.equal(budget.take(8), true, `piece ${i + 1}`);
  assert.deepEqual(budget.snapshot(), { day: TODAY, usedSec: HOUR, limitSec: HOUR });
  assert.equal(budget.take(8), false);
  assert.equal(budget.take(0.5), false);
  assert.equal(budget.snapshot().usedSec, HOUR, "a refused piece takes nothing");
  clock.t = new Date(2026, 11, 10, 8, 0, 0, 0).getTime();
  assert.equal(budget.take(8), true);
  assert.deepEqual(budget.snapshot(), { day: "2026-12-10", usedSec: 8, limitSec: HOUR });
});

test("all or nothing: a piece that would go over the ceiling is refused whole, so the ceiling is never exceeded", () => {
  const { budget } = setup();
  assert.equal(budget.take(HOUR - 5), true);
  assert.equal(budget.take(8), false, "five seconds left, eight asked");
  assert.equal(budget.snapshot().usedSec, HOUR - 5);
  assert.equal(budget.take(90), false, "a whole session does not fit either");
  assert.equal(budget.take(4), true, "a shorter piece still fits");
  assert.equal(budget.take(1), true, "exactly to the ceiling");
  assert.equal(budget.take(0.001), false);
  assert.equal(budget.snapshot().usedSec, HOUR);
});

test("not a positive number: refused, nothing counted", () => {
  const { budget, saved } = setup();
  for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, "2" as unknown as number, undefined as unknown as number]) {
    assert.equal(budget.take(bad), false, String(bad));
    budget.giveBack(bad);
  }
  assert.equal(budget.snapshot().usedSec, 0);
  assert.deepEqual(saved, []);
});

test("giveBack: the seconds of a piece that was not sent after all; never below zero", () => {
  const { budget } = setup();
  budget.take(8);
  budget.take(6);
  budget.giveBack(6);
  assert.equal(budget.snapshot().usedSec, 8);
  budget.giveBack(20);
  assert.equal(budget.snapshot().usedSec, 0);
  // room that was given back can be taken again
  assert.equal(budget.take(HOUR), true);
  budget.giveBack(8);
  assert.equal(budget.take(8), true);
  assert.equal(budget.take(1), false);
});

test("giveBack after midnight: the piece belonged to yesterday, today stays at zero", () => {
  const { budget, clock } = setup({}, new Date(2026, 11, 9, 23, 59, 58, 0).getTime());
  assert.equal(budget.take(8), true);
  clock.t = new Date(2026, 11, 10, 0, 0, 2, 0).getTime();
  budget.giveBack(8);
  assert.deepEqual(budget.snapshot(), { day: "2026-12-10", usedSec: 0, limitSec: HOUR });
});

test("close: the rest of the day is written off, nothing fits anymore; the next local day is open again", () => {
  const { budget, clock, saved, wait, flush } = setup();
  budget.take(HOUR - 5);
  budget.close();
  assert.deepEqual(budget.snapshot(), { day: TODAY, usedSec: HOUR, limitSec: HOUR });
  wait(1_000);
  flush();
  assert.deepEqual(saved.at(-1), { day: TODAY, usedSec: HOUR, limitSec: HOUR }, "the popup reads this record");
  assert.equal(budget.take(4), false, "also a piece that would have fitted");
  budget.close();
  assert.equal(budget.snapshot().usedSec, HOUR, "closing twice changes nothing");
  clock.t = new Date(2026, 11, 10, 8, 0, 0, 0).getTime();
  assert.equal(budget.take(4), true);
  assert.equal(budget.snapshot().usedSec, 4);
});

test("the day turns at local midnight, also between two takes", () => {
  const { budget, clock } = setup({}, new Date(2026, 11, 9, 23, 59, 59, 0).getTime());
  assert.equal(budget.take(30), true);
  assert.deepEqual(budget.snapshot(), { day: TODAY, usedSec: 30, limitSec: HOUR });
  clock.t = new Date(2026, 11, 10, 0, 0, 1, 0).getTime();
  assert.deepEqual(budget.snapshot(), { day: "2026-12-10", usedSec: 0, limitSec: HOUR });
  assert.equal(budget.take(8), true);
  assert.equal(budget.snapshot().usedSec, 8);
});

test("a local date that goes back (time zone, a corrected clock) is not a new day: the count stays", () => {
  const { budget, clock } = setup({}, new Date(2026, 11, 10, 0, 30, 0, 0).getTime());
  assert.equal(budget.take(HOUR - 8), true);
  // one hour west: it is the evening of the 9th again
  clock.t = new Date(2026, 11, 9, 23, 30, 0, 0).getTime();
  assert.equal(budget.snapshot().usedSec, HOUR - 8, "not back at zero");
  assert.equal(budget.take(9), false);
  assert.equal(budget.take(8), true);
  // midnight a second time: still the day that was counted
  clock.t = new Date(2026, 11, 10, 1, 30, 0, 0).getTime();
  assert.deepEqual(budget.snapshot(), { day: "2026-12-10", usedSec: HOUR, limitSec: HOUR });
  assert.equal(budget.take(1), false);
  clock.t = new Date(2026, 11, 11, 0, 0, 0, 0).getTime();
  assert.deepEqual(budget.snapshot(), { day: "2026-12-11", usedSec: 0, limitSec: HOUR });
});

// ── storage ────────────────────────────────────────────────────────────────────────────

test("the stored count of today is loaded once; what was taken before is added to it", async () => {
  let answer!: (b: SpeechBudget | undefined) => void;
  let loads = 0;
  const { budget, saved } = setup({
    load: () => {
      loads++;
      return new Promise((resolve) => (answer = resolve));
    },
  });
  assert.equal(budget.take(10), true);
  assert.equal(budget.snapshot().usedSec, 10);
  assert.deepEqual(saved, [], "nothing is written before the stored count is known");
  // the load starts in a microtask
  await Promise.resolve();
  answer({ day: TODAY, usedSec: HOUR - 30, limitSec: HOUR });
  await budget.ready;
  assert.equal(loads, 1);
  assert.equal(budget.snapshot().usedSec, HOUR - 20);
  assert.deepEqual(saved, [{ day: TODAY, usedSec: HOUR - 20, limitSec: HOUR }]);
  // twenty more seconds fit, then nothing
  assert.equal(budget.take(21), false);
  assert.equal(budget.take(20), true);
  assert.equal(budget.take(1), false);
});

test("a stored day that was closed stays closed after a restart", async () => {
  const { budget } = setup({ load: async () => ({ day: TODAY, usedSec: HOUR, limitSec: HOUR }) });
  await budget.ready;
  assert.equal(budget.take(4), false);
  assert.equal(budget.snapshot().usedSec, HOUR);
});

test("a stored count of another day, or a broken record, is ignored", async () => {
  for (const stored of [{ day: "2026-12-08", usedSec: 3000, limitSec: HOUR }, { day: TODAY, usedSec: "much" }, { day: TODAY, usedSec: -4 }, { day: TODAY, usedSec: Number.NaN }, { day: TODAY, used: 590 }, "nonsense", null, undefined]) {
    const { budget } = setup({ load: async () => stored as SpeechBudget | undefined });
    budget.take(8);
    await budget.ready;
    assert.equal(budget.snapshot().usedSec, 8, JSON.stringify(stored));
  }
});

test("a store that cannot be read: counting goes on from here, and nothing is written over the record that could not be read", async () => {
  let loads = 0;
  const { budget, saved, wait, flush } = setup({
    load: () => {
      loads++;
      return Promise.reject(new Error("no storage"));
    },
  });
  budget.take(8);
  await budget.ready;
  assert.equal(budget.snapshot().usedSec, 8);
  assert.deepEqual(saved, [], "today's stored count is unknown: a smaller number must not replace it");
  budget.take(4);
  wait(1_000);
  flush();
  assert.equal(budget.snapshot().usedSec, 12);
  assert.deepEqual(saved, []);
  // the first `ready` waited for the read of the start; after a failed read the next `ready` asks the store once more
  assert.equal(loads, 1);
  await budget.ready;
  assert.equal(loads, 2);
  await budget.ready;
  assert.equal(loads, 3);
  assert.deepEqual(saved, []);
});

test("a read that failed once: the next one adds the stored count to what was taken meanwhile, and only then it is written", async () => {
  let loads = 0;
  const { budget, saved } = setup({
    load: async () => {
      if (++loads === 1) throw new Error("storage busy");
      return { day: TODAY, usedSec: HOUR - 30, limitSec: HOUR };
    },
  });
  await budget.ready;
  assert.equal(budget.take(10), true);
  assert.deepEqual(saved, []);
  await budget.ready;
  assert.equal(loads, 2);
  assert.equal(budget.snapshot().usedSec, HOUR - 20);
  assert.deepEqual(saved, [{ day: TODAY, usedSec: HOUR - 20, limitSec: HOUR }]);
  // it has answered: it is not read again
  await budget.ready;
  assert.equal(loads, 2);
});

test("save gets { day, usedSec, limitSec }, at most once a second", async () => {
  const { budget, saved, later, wait, flush } = setup();
  await budget.ready;
  assert.equal(budget.take(8), true);
  assert.deepEqual(saved, [{ day: TODAY, usedSec: 8, limitSec: HOUR }], "the first take is written at once");
  budget.take(8);
  budget.giveBack(2);
  budget.take(4);
  assert.equal(saved.length, 1);
  assert.equal(later.length, 1, "one later write is scheduled, not one per change");
  wait(1_000);
  flush();
  assert.deepEqual(saved.at(-1), { day: TODAY, usedSec: 18, limitSec: HOUR });
  assert.equal(saved.length, 2);
  // nothing new: nothing is written
  flush();
  assert.equal(saved.length, 2);
  // a refused piece writes nothing
  wait(5_000);
  budget.take(HOUR);
  assert.equal(saved.length, 2);
  // closing the day is written
  budget.close();
  assert.deepEqual(saved.at(-1), { day: TODAY, usedSec: HOUR, limitSec: HOUR });
  assert.equal(saved.length, 3);
});

test("seconds that were given back are written too, also when nothing follows them", async () => {
  const { budget, saved, later, wait, flush } = setup();
  await budget.ready;
  budget.take(8);
  assert.deepEqual(saved, [{ day: TODAY, usedSec: 8, limitSec: HOUR }]);
  // within the same second: one later write
  budget.giveBack(3);
  assert.equal(saved.length, 1);
  assert.equal(later.length, 1);
  wait(1_000);
  flush();
  assert.deepEqual(saved.at(-1), { day: TODAY, usedSec: 5, limitSec: HOUR });
  // a second later: at once
  wait(1_000);
  budget.giveBack(5);
  assert.deepEqual(saved.at(-1), { day: TODAY, usedSec: 0, limitSec: HOUR });
  assert.equal(saved.length, 3);
});

test("a refused day is said in the debug log at most once a minute", () => {
  const { budget, wait } = setup();
  budget.take(HOUR);
  const lines: unknown[][] = [];
  const debug = console.debug;
  console.debug = (...args: unknown[]) => void lines.push(args);
  try {
    for (let i = 0; i < 5; i++) budget.take(8);
    assert.deepEqual(lines, [["[fedo] speech budget used up for today"]]);
    wait(59_000);
    budget.take(8);
    assert.equal(lines.length, 1);
    wait(1_000);
    budget.take(8);
    assert.equal(lines.length, 2);
  } finally {
    console.debug = debug;
  }
});

// ── how long a piece is ────────────────────────────────────────────────────────────────

test("secondsOf: from the WAV bytes (44 bytes of header, 16 kHz, mono, 16 bit)", () => {
  assert.equal(secondsOf(piece(0, 8)), 8);
  assert.equal(secondsOf(piece(8, 12)), 4);
  assert.equal(secondsOf(piece(0, 90, { whole: true, ended: true })), 90);
  // every way a base64 text can end: no "=", one, two
  for (const samples of [1, 2, 3, 16_000, 16_001, 16_002, 83_200]) {
    const audio = Buffer.alloc(44 + samples * 2).toString("base64");
    assert.equal(secondsOf({ audio, t0: 0, t1: 99 }), samples / 16_000, `${samples} samples, ends with "${audio.slice(-2)}"`);
    assert.equal(secondsOf({ audio: audio.replace(/=+$/, ""), t0: 0, t1: 99 }), samples / 16_000, `${samples} samples, without padding`);
  }
});

test("secondsOf: the sound counts, not the video time (double speed, a jump)", () => {
  // eight seconds of sound that covered sixteen seconds of video
  assert.equal(secondsOf({ audio: wav(8), t0: 10, t1: 26 }), 8);
  assert.equal(secondsOf({ audio: wav(8), t0: 10, t1: 10 }), 8);
});

test("secondsOf: bytes that give no length fall back to the span of video time; an empty piece is 0 seconds", () => {
  assert.equal(secondsOf({ audio: "UklGRg", t0: 20, t1: 28 }), 8, "four bytes: no WAV");
  assert.equal(secondsOf({ audio: Buffer.alloc(44).toString("base64"), t0: 3, t1: 5.5 }), 2.5, "a header without samples");
  assert.equal(secondsOf({ audio: "UklGRg", t0: 28, t1: 20 }), 0);
  assert.equal(secondsOf({ audio: "UklGRg", t0: 5, t1: 5 }), 0);
  assert.equal(secondsOf({ audio: "UklGRg", t0: Number.NaN, t1: 5 }), 0);
  assert.equal(secondsOf({ audio: "UklGRg", t0: 0, t1: Number.POSITIVE_INFINITY }), 0);
  assert.equal(secondsOf({ audio: "", t0: 0, t1: 8 }), 0, "the muted notice and the goodbye carry no audio");
  assert.equal(secondsOf({ audio: undefined as unknown as string, t0: 0, t1: 8 }), 0);
});

// ── the gate in front of the transcriber ───────────────────────────────────────────────

/** The gate over a real budget, and a transcriber whose answers the test gives. */
function rig(over: Partial<SpeechBudgetOptions> = {}, answer: (chunk: AudioChunk) => Promise<TranscriptionResult> = async () => heard("Wake up, people.")) {
  const s = setup(over);
  const sent: AudioChunk[] = [];
  const gate = createSpeechGate({
    budget: s.budget,
    transcribe: (chunk) => {
      sent.push(chunk);
      return answer(chunk);
    },
  });
  return { ...s, sent, gate };
}

test("gate: a piece that fits is counted, sent once, and its answer is passed on unchanged", async () => {
  const r = rig();
  const chunk = piece(0, 8);
  const res = await r.gate(chunk);
  assert.deepEqual(res, heard("Wake up, people."));
  assert.equal("limit" in res, false);
  assert.deepEqual(r.sent, [chunk]);
  assert.equal(r.budget.snapshot().usedSec, 8);
});

test("gate: the ceiling is reached → the piece is not sent, the answer says limit 'day', and the day is closed", async () => {
  const r = rig();
  r.budget.take(HOUR - 5);
  const res = await r.gate(piece(0, 8));
  assert.deepEqual(res, { configured: true, text: "", segments: [], limit: "day" });
  assert.deepEqual(r.sent, [], "nothing was sent");
  assert.equal(r.budget.snapshot().usedSec, HOUR, "the five seconds left are written off: the popup says the limit is reached");
  // a shorter piece (another tab) is refused as well
  assert.deepEqual(await r.gate(piece(8, 12)), { configured: true, text: "", segments: [], limit: "day" });
  assert.deepEqual(r.sent, []);
  // every refused piece gets its own answer object
  assert.notEqual(await r.gate(piece(12, 16)), await r.gate(piece(16, 20)));
});

test("gate: a refused final pass (whole) does not close the day; the pieces go on", async () => {
  const r = rig();
  r.budget.take(HOUR - 60);
  const whole = await r.gate(piece(0, 90, { whole: true, ended: true }));
  assert.deepEqual(whole, { configured: true, text: "", segments: [], limit: "day" });
  assert.deepEqual(r.sent, []);
  assert.equal(r.budget.snapshot().usedSec, HOUR - 60, "nothing taken, nothing written off");
  assert.deepEqual(await r.gate(piece(90, 98)), heard("Wake up, people."));
  assert.equal(r.budget.snapshot().usedSec, HOUR - 52);
  // a whole session that fits is counted like every other audio
  assert.deepEqual(await r.gate(piece(0, 40, { whole: true, ended: true })), heard("Wake up, people."));
  assert.equal(r.budget.snapshot().usedSec, HOUR - 12);
});

test("gate: an hour of pieces passes, not a second more; the next local day it goes on", async () => {
  const r = rig();
  let passed = 0;
  for (let i = 0; i < 500; i++) {
    const res = await r.gate(piece(0, 7.7));
    if (res.limit) break;
    passed++;
  }
  assert.equal(passed, 467, "467 × 7.7 s = 3595.9 s; the next one would be over");
  assert.equal(r.sent.length, 467);
  assert.deepEqual(r.budget.snapshot(), { day: TODAY, usedSec: HOUR, limitSec: HOUR });
  r.clock.t = new Date(2026, 11, 10, 8, 0, 0, 0).getTime();
  assert.deepEqual(await r.gate(piece(0, 7.7)), heard("Wake up, people."));
  assert.equal(r.budget.snapshot().usedSec, 7.7);
});

test("gate: no speech-to-text endpoint (configured false) → nothing was sent, the seconds go back", async () => {
  const r = rig({}, async () => ({ configured: false, text: "", segments: [] }));
  const res = await r.gate(piece(0, 8));
  assert.deepEqual(res, { configured: false, text: "", segments: [] });
  assert.equal(r.sent.length, 1, "the transcriber was asked; it is the one that knows");
  assert.equal(r.budget.snapshot().usedSec, 0);
});

test("gate: a piece that was sent and came back without words stays counted (music, noise: it was billed)", async () => {
  const r = rig({}, async () => ({ configured: true, text: "", segments: [] }));
  assert.deepEqual(await r.gate(piece(0, 8)), { configured: true, text: "", segments: [] });
  assert.equal(r.sent.length, 1);
  assert.equal(r.budget.snapshot().usedSec, 8);
  // an hour of sound without a word reaches the ceiling like every other hour
  let passed = 1;
  for (let i = 0; i < 500; i++) {
    if ((await r.gate(piece(0, 8))).limit) break;
    passed++;
  }
  assert.equal(passed, 450);
  assert.equal(r.sent.length, 450);
  assert.equal(r.budget.snapshot().usedSec, HOUR);
});

test("gate: a piece refused in the last moment of the day does not close the next day", async () => {
  // The clock passes midnight right after the reading that refused the piece.
  const late = new Date(2026, 11, 9, 23, 59, 59, 997).getTime();
  const nextDay = new Date(2026, 11, 10, 0, 0, 0, 1).getTime();
  let reads = 0;
  let lastOfTheDay = Number.POSITIVE_INFINITY;
  const r = rig({ now: () => (++reads > lastOfTheDay ? nextDay : late) });
  assert.equal(r.budget.take(HOUR - 5), true);
  lastOfTheDay = reads + 1;
  assert.deepEqual(await r.gate(piece(0, 8)), { configured: true, text: "", segments: [], limit: "day" });
  assert.deepEqual(r.sent, []);
  assert.deepEqual(r.budget.snapshot(), { day: "2026-12-10", usedSec: 0, limitSec: HOUR }, "nothing was sent on the new day: it is not written off");
  assert.deepEqual(await r.gate(piece(8, 16)), heard("Wake up, people."));
  assert.equal(r.sent.length, 1);
  assert.equal(r.budget.snapshot().usedSec, 8);
});

test("gate: a stored count that could not be read is asked again before the next piece; a closed day stays closed and its record stays", async () => {
  let loads = 0;
  const r = rig({
    load: async () => {
      if (++loads === 1) throw new Error("storage busy");
      return { day: TODAY, usedSec: HOUR, limitSec: HOUR };
    },
  });
  // the read at the start has failed
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(loads, 1);
  assert.deepEqual(await r.gate(piece(0, 8)), { configured: true, text: "", segments: [], limit: "day" });
  assert.deepEqual(r.sent, [], "not sent: the day was used up before the restart");
  assert.equal(loads, 2);
  assert.deepEqual(r.saved, [], "the stored 60 minutes are not replaced by a smaller number");
  assert.equal(r.budget.snapshot().usedSec, HOUR);
});

test("gate: a request that fails (ai/stt.ts throws) stays counted and the error goes on", async () => {
  const r = rig({}, async () => {
    throw new Error("STT 500: upstream");
  });
  await assert.rejects(r.gate(piece(0, 8)), /STT 500: upstream/);
  assert.equal(r.budget.snapshot().usedSec, 8, "it may have been billed");
  await assert.rejects(r.gate(piece(8, 14)), /STT 500/);
  assert.equal(r.budget.snapshot().usedSec, 14);
});

test("gate: the seconds are taken before the request leaves, so pieces in flight cannot pass the ceiling together", async () => {
  const answers: Array<(res: TranscriptionResult) => void> = [];
  const r = rig({}, () => new Promise((resolve) => answers.push(resolve)));
  r.budget.take(HOUR - 10);
  const first = r.gate(piece(0, 8));
  const second = r.gate(piece(8, 16));
  assert.deepEqual(await second, { configured: true, text: "", segments: [], limit: "day" });
  assert.equal(r.sent.length, 1);
  answers[0]!(heard("First."));
  assert.deepEqual(await first, heard("First."));
  assert.equal(r.budget.snapshot().usedSec, HOUR);
});

test("gate: waits for the stored count before it decides", async () => {
  let answer!: (b: SpeechBudget | undefined) => void;
  const r = rig({ load: () => new Promise((resolve) => (answer = resolve)) });
  const pending = r.gate(piece(0, 8));
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.deepEqual(r.sent, [], "not sent while today's count is unknown");
  answer({ day: TODAY, usedSec: HOUR - 4, limitSec: HOUR });
  assert.deepEqual(await pending, { configured: true, text: "", segments: [], limit: "day" });
  assert.deepEqual(r.sent, []);
});

test("gate: an empty piece counts nothing and is handed on (the transcriber sends nothing for it)", async () => {
  const r = rig({}, async () => ({ configured: true, text: "", segments: [] }));
  r.budget.take(HOUR);
  const res = await r.gate({ itemId: "x:1", audio: "", mime: "audio/wav", t0: 8, t1: 8, ended: true });
  assert.deepEqual(res, { configured: true, text: "", segments: [] });
  assert.equal(r.sent.length, 1);
  assert.equal(r.budget.snapshot().usedSec, HOUR);
});
