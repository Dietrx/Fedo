/**
 * The page-side state machine of live speech-to-text against a fake port: who owns a piece of audio (stream or upload),
 * how the transcript chunks are kept, and every way a session can end. No chrome.*, no network, mock timers.
 * One test at the end runs the witness against the real upload transcriber of ai/stt.ts, with a fake fetch.
 */
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import type { AudioChunk, AudioFrame, StreamDown, StreamUp, VideoProgress } from "@contracts";
import { createTranscriber } from "../../ai/stt";
import { installFetch, json } from "../../ai/test/fake-fetch";
import {
  AFTER_CHARS,
  COOLDOWN_MS,
  createStreamClient,
  END_WAIT_MS,
  MAX_RECORDS,
  NO_TEXT_FRAMES,
  PING_MS,
  READY_TIMEOUT_MS,
  SETTLE_WAIT_MS,
  WITNESS_ID_SUFFIX,
  type PortLike,
  type StreamEntry,
  type UploadOpts,
} from "./stream-client";

type Entry = StreamEntry;

class FakePort implements PortLike {
  sent: StreamUp[] = [];
  /** postMessage throws, as a real port does once the other side is gone */
  broken = false;
  disconnects = 0;
  private readonly listeners: ((m: StreamDown) => void)[] = [];
  private readonly gone: (() => void)[] = [];
  onMessage = { addListener: (cb: (m: StreamDown) => void) => void this.listeners.push(cb) };
  onDisconnect = { addListener: (cb: () => void) => void this.gone.push(cb) };
  /** log: what was posted on ALL ports of a rig, in order, as "<port number>:<type>" */
  constructor(
    private readonly log: string[] = [],
    private readonly id = 0,
  ) {}
  postMessage(m: StreamUp) {
    if (this.broken) throw new Error("Attempting to use a disconnected port object");
    this.sent.push(m);
    this.log.push(`${this.id}:${m.type}`);
  }
  disconnect() {
    this.disconnects++;
  }
  /** a message from the worker */
  emit(m: StreamDown) {
    for (const cb of this.listeners) cb(m);
  }
  /** the worker side went away */
  lose() {
    for (const cb of this.gone) cb();
  }
  types() {
    return this.sent.map((m) => m.type);
  }
}

function rig(t: TestContext) {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const ports: FakePort[] = [];
  const log: string[] = [];
  const uploads: { entry: Entry; chunk: AudioChunk; opts?: UploadOpts; done: () => void; fail: () => void }[] = [];
  const heard: { chunk: AudioChunk; answer: (text: string) => void; refuse: () => void }[] = [];
  const calls = { finish: [] as number[], reopen: 0, analyze: 0, progress: [] as Partial<VideoProgress>[] };
  const env = { allowed: true, visible: true, connectThrows: false, portBroken: false };
  const client = createStreamClient<Entry>({
    connect: () => {
      if (env.connectThrows) throw new Error("Extension context invalidated.");
      const port = new FakePort(log, ports.length);
      port.broken = env.portBroken;
      ports.push(port);
      return port;
    },
    upload: (entry, chunk, opts) => new Promise<void>((done, fail) => uploads.push({ entry, chunk, opts, done, fail: () => fail(new Error("STT 500")) })),
    hears: (chunk) => new Promise<string>((answer, refuse) => heard.push({ chunk, answer, refuse })),
    // what content.ts does: close the entry, everything final
    finish: (entry, atSec) => {
      entry.closed = true;
      for (const c of entry.transcript) c.isFinal = true;
      calls.finish.push(atSec);
    },
    reopen: (entry) => {
      entry.closed = false;
      calls.reopen++;
    },
    analyze: () => void calls.analyze++,
    progress: (_entry, patch) => void calls.progress.push(patch),
    allowed: () => env.allowed,
    visible: () => env.visible,
  });
  return { client, ports, log, uploads, heard, calls, env };
}

const entry = (id = "x:1"): Entry => ({ item: { id }, transcript: [], pendingAudio: 0 });
const first = (t = 0.3, fromStart = true, itemId = "x:1"): AudioFrame => ({ itemId, seq: 0, pcm: "AAAA", t, start: { t: Math.round(t * 10 - 1) / 10, fromStart } });
const fr = (seq: number, t: number, itemId = "x:1"): AudioFrame => ({ itemId, seq, pcm: "BBBB", t });
const stop = (t: number, end: NonNullable<AudioFrame["end"]>, itemId = "x:1"): AudioFrame => ({ itemId, seq: 999, pcm: "", t, end });
const piece = (t0: number, t1: number, extra: Partial<AudioChunk> = {}): AudioChunk => ({ itemId: "x:1", audio: "UklGRg", mime: "audio/wav", t0, t1, ended: false, ...extra });
/** lets promise callbacks run; setImmediate is not mocked */
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

/** A session that is open and ready. */
function live(t: TestContext) {
  const r = rig(t);
  const e = entry();
  assert.equal(r.client.frame(e, first()), true);
  const port = r.ports[0]!;
  port.emit({ type: "ready" });
  return { ...r, e, port };
}

const TAIL = "They are destroying our country. And nobody talks about it";

/** 25 s into a video: text up to second 20, five pieces held. */
function midVideo(t: TestContext) {
  const s = live(t);
  s.port.emit({ type: "text", seg: 0, text: "They are destroying our country.", t: 0.3, upTo: 10 });
  s.port.emit({ type: "text", seg: 1, text: "And nobody talks about it", t: 12, upTo: 20 });
  assert.equal(s.client.frame(s.e, fr(1, 25)), true);
  for (const [t0, t1] of [[0, 6], [6, 12], [12, 18], [18, 21], [21, 25]] as const) assert.equal(s.client.take(s.e, piece(t0, t1)), true);
  assert.equal(s.uploads.length, 0);
  return s;
}

/** Resolves the uploads one by one and returns them; proves along the way that only one is in flight at a time. */
async function drained(uploads: ReturnType<typeof rig>["uploads"], expected: number) {
  for (let i = 0; i < expected; i++) {
    await settle();
    assert.equal(uploads.length, i + 1, `upload ${i + 1} starts only after upload ${i} is done`);
    uploads[i]!.done();
  }
  await settle();
  assert.equal(uploads.length, expected, "nothing else is uploaded");
  return uploads.map((u) => ({ t0: u.chunk.t0, opts: u.opts }));
}

// ── who may stream ─────────────────────────────────────────────────────────────────────────────

test("an eligible video opens one port: open, then the first frame as audio", (t) => {
  const r = rig(t);
  const e = entry();
  assert.equal(r.client.frame(e, first(0.3)), true);
  assert.equal(r.client.frame(e, fr(1, 0.4)), true);
  assert.equal(r.ports.length, 1);
  assert.deepEqual(r.ports[0]!.sent, [
    { type: "open", itemId: "x:1", t: 0.2, spentSec: 0 },
    { type: "audio", pcm: "AAAA", t: 0.3 },
    { type: "audio", pcm: "BBBB", t: 0.4 },
  ]);
});

test("not eligible: frame() is false, no port is opened and take() leaves the piece to today's path", (t) => {
  const cases: [string, (r: ReturnType<typeof rig>, e: Entry) => AudioFrame][] = [
    ["not heard from the start", () => first(5, false)],
    ["no start mark", () => fr(0, 0.3)],
    ["not the first frame", () => fr(4, 0.7)],
    ["spoken text already there", (_r, e) => (e.transcript.push({ itemId: "x:1", text: "Hi.", isFinal: true, t: 0, source: "stt" }), first())],
    ["captions already there", (_r, e) => (e.transcript.push({ itemId: "x:1", text: "Hi.", isFinal: true, t: 0, source: "captions" }), first())],
    ["an upload in flight", (_r, e) => ((e.pendingAudio = 1), first())],
    ["hidden tab", (r) => ((r.env.visible = false), first())],
    ["Local mode", (r) => ((r.env.allowed = false), first())],
  ];
  for (const [name, prepare] of cases) {
    const r = rig(t);
    const e = entry();
    assert.equal(r.client.frame(e, prepare(r, e)), false, name);
    assert.equal(r.ports.length, 0, name);
    assert.equal(r.client.take(e, piece(0, 5)), undefined, name);
    t.mock.timers.reset();
  }
  const r = rig(t);
  assert.equal(r.client.frame(undefined, first()), false, "no entry for the item");
  assert.equal(r.ports.length, 0);
});

test("screen text in the transcript does not keep a video from streaming", (t) => {
  const r = rig(t);
  const e = entry();
  e.transcript.push({ itemId: "x:1", text: "BREAKING", isFinal: true, t: 0, source: "screen" });
  assert.equal(r.client.frame(e, first()), true);
});

test("an item gets one session per page: a recycled post with the same id is the upload path", (t) => {
  const r = rig(t);
  assert.equal(r.client.frame(entry(), first()), true);
  r.client.drop("x:1");
  const again = entry();
  assert.equal(r.client.frame(again, first()), false);
  assert.equal(r.ports.length, 1);
  assert.deepEqual(r.client.take(again, piece(0, 5)), {}, "known item: uploaded, nothing known to attach");
});

test("connect() throwing is a failed open: no session, the piece goes today's way", (t) => {
  const r = rig(t);
  r.env.connectThrows = true;
  const e = entry();
  assert.equal(r.client.frame(e, first()), false);
  assert.deepEqual(r.client.take(e, piece(0, 5)), {});
});

// ── a healthy session ──────────────────────────────────────────────────────────────────────────

test("while the session is on, pieces are held: take() is true and nothing is uploaded", (t) => {
  const s = live(t);
  assert.equal(s.client.take(s.e, piece(0, 4, { durationSec: 40 })), true);
  assert.equal(s.client.take(s.e, piece(4, 9)), true);
  assert.equal(s.uploads.length, 0);
  assert.deepEqual(s.calls.progress, [{ phase: "listening", durationSec: 40 }, { phase: "listening" }]);
});

test("a muted notice is never held: the existing path tells the user", (t) => {
  const s = live(t);
  assert.equal(s.client.take(s.e, piece(0, 0, { audio: "" })), undefined);
});

test("held pieces older than 30 s are dropped", async (t) => {
  const s = live(t);
  for (let t0 = 0; t0 < 40; t0 += 5) s.client.take(s.e, piece(t0, t0 + 5));
  s.port.lose(); // no text ever came: everything that is still held is uploaded
  const sent = await drained(s.uploads, 7);
  assert.deepEqual(sent.map((u) => u.t0), [5, 10, 15, 20, 25, 30, 35]);
});

test("at most 12 pieces are held", async (t) => {
  const s = live(t);
  for (let t0 = 0; t0 < 28; t0 += 2) s.client.take(s.e, piece(t0, t0 + 2));
  s.port.lose();
  const sent = await drained(s.uploads, 12);
  assert.equal(sent[0]!.t0, 4);
});

test("text: one chunk per sentence, the same object grows, the newest stays open, scored once per new sentence", (t) => {
  const s = live(t);
  s.port.emit({ type: "text", seg: 0, text: "Hi", t: 0.2, upTo: 1 });
  const one = s.e.transcript[0]!;
  assert.deepEqual(one, { itemId: "x:1", text: "Hi", t: 0.2, isFinal: false, source: "stt" });
  assert.equal(s.calls.analyze, 1);

  s.port.emit({ type: "text", seg: 0, text: "Hi everyone, welcome back.", t: 0.2, upTo: 2.5 });
  assert.equal(s.e.transcript.length, 1);
  assert.equal(s.e.transcript[0], one, "the SAME chunk object");
  assert.equal(one.text, "Hi everyone, welcome back.");
  assert.equal(one.isFinal, false);
  assert.equal(s.calls.analyze, 1, "growth of the open sentence is not scored");

  s.port.emit({ type: "text", seg: 1, text: "Today", t: 3.1, upTo: 3.4 });
  assert.equal(s.e.transcript.length, 2);
  assert.equal(one.isFinal, true, "the next sentence makes the one before final");
  assert.deepEqual(s.e.transcript[1], { itemId: "x:1", text: "Today", t: 3.1, isFinal: false, source: "stt" });
  assert.equal(s.calls.analyze, 2);
  assert.deepEqual(s.calls.progress.at(-1), { phase: "listening", coveredSec: 3.4 });
});

test("a sentence never sorts before the one it follows", (t) => {
  const s = live(t);
  s.port.emit({ type: "text", seg: 0, text: "One.", t: 4, upTo: 5 });
  s.port.emit({ type: "text", seg: 1, text: "Two", t: 4, upTo: 5 });
  assert.equal(s.e.transcript[1]!.t, 4.1);
});

test('text "" empties the chunk (a withdrawn stock line)', (t) => {
  const s = live(t);
  s.port.emit({ type: "text", seg: 0, text: "Thanks for watching.", t: 0.2, upTo: 2 });
  s.port.emit({ type: "text", seg: 0, text: "", t: 0.2, upTo: 2 });
  assert.equal(s.e.transcript.length, 1);
  assert.equal(s.e.transcript[0]!.text, "");
});

// ── pause, settle, resume ──────────────────────────────────────────────────────────────────────

/** Two sentences, paused at second 5, last piece held. */
function paused(t: TestContext) {
  const s = live(t);
  s.port.emit({ type: "text", seg: 0, text: "Hello there.", t: 0.2, upTo: 2 });
  s.port.emit({ type: "text", seg: 1, text: "This is", t: 2.4, upTo: 4 });
  s.client.frame(s.e, fr(1, 5));
  assert.equal(s.client.frame(s.e, stop(5, "paused")), true);
  assert.deepEqual(s.port.sent.at(-1), { type: "pause", t: 5 });
  return s;
}

test("settled: the entry is finished once, the held pieces are dropped and never uploaded again", (t) => {
  const s = paused(t);
  assert.equal(s.client.take(s.e, piece(0, 5, { ended: true })), true);
  assert.deepEqual(s.calls.finish, [], "finish is owed, not done, until the stream confirmed the text");
  s.port.emit({ type: "settled", t: 5, spentSec: 6.5 });
  assert.deepEqual(s.calls.finish, [5]);
  assert.equal(s.e.transcript.every((c) => c.isFinal), true);
  t.mock.timers.tick(SETTLE_WAIT_MS + END_WAIT_MS);
  assert.equal(s.uploads.length, 0, "the settle timer is gone, nothing fails over");
  // a replay: what the stream covered is not uploaded again
  assert.equal(s.client.take(s.e, piece(0, 4)), true);
  assert.equal(s.client.take(s.e, piece(0, 5.9)), true);
  assert.equal(s.uploads.length, 0);
  assert.equal(s.port.disconnects, 0, "the session and its socket stay open");
});

test("a late last piece after settled is dropped and does not finish twice", (t) => {
  const s = paused(t);
  s.port.emit({ type: "settled", t: 5, spentSec: 6.5 });
  assert.deepEqual(s.calls.finish, [5]);
  assert.equal(s.client.take(s.e, piece(1, 5.1, { ended: true })), true);
  assert.deepEqual(s.calls.finish, [5]);
  assert.equal(s.uploads.length, 0);
});

test("late words for a finished video: the chunk is updated, stays final, is scored once, and 'done' is not undone", (t) => {
  const s = paused(t);
  s.port.emit({ type: "settled", t: 5, spentSec: 6.5 });
  const scored = s.calls.analyze;
  const patches = s.calls.progress.length;
  s.port.emit({ type: "text", seg: 1, text: "This is it.", t: 2.4, upTo: 5 });
  assert.equal(s.e.transcript[1]!.text, "This is it.");
  assert.equal(s.e.transcript[1]!.isFinal, true);
  assert.equal(s.calls.analyze, scored + 1);
  s.port.emit({ type: "text", seg: 2, text: "Bye.", t: 4.5, upTo: 5 });
  assert.equal(s.e.transcript[2]!.isFinal, true, "a new sentence of a closed entry is final at once");
  assert.equal(s.calls.analyze, scored + 2);
  assert.equal(s.calls.progress.length, patches, "no 'listening' for a finished video");
  assert.deepEqual(s.calls.finish, [5]);
});

test("resume inside the window: same port and turn, the entry and its newest sentence are open again", (t) => {
  const s = paused(t);
  s.client.take(s.e, piece(0, 5, { ended: true }));
  s.port.emit({ type: "settled", t: 5, spentSec: 6.5 });
  assert.equal(s.e.closed, true);

  assert.equal(s.client.frame(s.e, first(5.6, false)), true);
  assert.equal(s.ports.length, 1, "no second port");
  assert.deepEqual(s.port.sent.at(-1), { type: "audio", pcm: "AAAA", t: 5.6 });
  assert.equal(s.calls.reopen, 1);
  assert.equal(s.e.closed, false);
  assert.equal(s.e.transcript[0]!.isFinal, true);
  assert.equal(s.e.transcript[1]!.isFinal, false, "the newest sentence goes on");
  assert.equal(s.client.frame(s.e, fr(1, 5.7)), true);
  assert.equal(s.client.take(s.e, piece(5.5, 9)), true, "held again");

  s.port.emit({ type: "text", seg: 1, text: "This is the plan.", t: 2.4, upTo: 7 });
  s.port.emit({ type: "text", seg: 2, text: "Next", t: 7.2, upTo: 8 });
  assert.equal(s.e.transcript[1]!.isFinal, true);
  assert.equal(s.e.transcript[2]!.isFinal, false);
});

test("resume before settled: the late answer to the pause is ignored, and the pause's last piece ends nothing", async (t) => {
  const s = paused(t);
  assert.equal(s.client.frame(s.e, first(4.4, false)), true, "one second back is still the same place");
  // the last piece of the capture before the resume arrives only now
  assert.equal(s.client.take(s.e, piece(0, 5, { ended: true })), true);
  s.port.emit({ type: "settled", t: 5, spentSec: 6.5 });
  assert.deepEqual(s.calls.finish, []);
  t.mock.timers.tick(SETTLE_WAIT_MS);
  assert.equal(s.uploads.length, 0, "the settle timer was cleared by the resume");

  s.port.lose();
  await drained(s.uploads, 1);
  assert.equal(s.uploads[0]!.chunk.ended, false, "uploaded as plain audio: the video is still playing");
  assert.deepEqual(s.calls.finish, []);
});

test("resume outside the window: close is posted, the capture is the upload path limited by what the stream covered", async (t) => {
  const s = paused(t);
  s.port.emit({ type: "settled", t: 5, spentSec: 6.5 });
  assert.equal(s.client.frame(s.e, first(12, false)), false);
  assert.deepEqual(s.port.sent.at(-1), { type: "close", t: 5 });
  assert.equal(s.ports.length, 1);
  assert.equal(s.client.frame(s.e, fr(1, 12.1)), false, "no frames for a closing session");

  s.port.emit({ type: "end", why: "closed", spentSec: 6.5, complete: true });
  assert.equal(s.port.disconnects, 1);
  assert.equal(s.client.take(s.e, piece(1, 5.5)), true, "below coveredTo: dropped");
  assert.deepEqual(s.client.take(s.e, piece(3, 9)), { after: "Hello there. This is", minT: 2.4 }, "across it: with the known text");
  assert.deepEqual(s.client.take(s.e, piece(9, 14)), { minT: 2.4 });
  await settle();
  assert.equal(s.uploads.length, 0, "take() answered; the uploading is content.ts' job");
  assert.deepEqual(s.calls.finish, [5], "the entry is not finished a second time while the new capture plays");
});

test("a replay of a finished, fully streamed stretch leaves the entry done", async (t) => {
  const s = paused(t);
  s.client.take(s.e, piece(0, 5, { ended: true }));
  s.port.emit({ type: "settled", t: 5, spentSec: 6.5 });
  const patches = s.calls.progress.length;
  assert.equal(s.client.frame(s.e, first(0.3)), false);
  assert.equal(s.client.take(s.e, piece(0, 3)), true, "held while the worker confirms");
  s.port.emit({ type: "end", why: "closed", spentSec: 6.5, complete: true });
  assert.equal(s.client.take(s.e, piece(3, 4.5, { ended: true })), true);
  await settle();
  assert.equal(s.uploads.length, 0);
  assert.equal(s.calls.progress.length, patches, "no 'listening' that nothing would ever take back");
  assert.deepEqual(s.calls.finish, [5]);
  assert.equal(s.e.closed, true);
});

test("resume outside the window, pieces that arrive before `end` wait for it and are then routed in order", async (t) => {
  const s = paused(t);
  assert.equal(s.client.frame(s.e, first(0.3)), false, "a replay from the start is no second session");
  assert.deepEqual(s.port.sent.at(-1), { type: "close", t: 5 });
  assert.equal(s.client.take(s.e, piece(0, 4)), true);
  assert.equal(s.client.take(s.e, piece(4, 9)), true);
  assert.equal(s.uploads.length, 0);
  s.port.emit({ type: "end", why: "closed", spentSec: 6.5, complete: true });
  const sent = await drained(s.uploads, 1);
  assert.deepEqual(sent, [{ t0: 4, opts: { after: "Hello there. This is", minT: 2.4 } }]);
});

// ── the end of a video ─────────────────────────────────────────────────────────────────────────

test("ended: close is posted, a complete end finishes the entry and uploads nothing", (t) => {
  const s = live(t);
  s.port.emit({ type: "text", seg: 0, text: "That is all.", t: 0.2, upTo: 3 });
  s.client.frame(s.e, fr(1, 9));
  assert.equal(s.client.frame(s.e, stop(9, "ended")), true);
  assert.deepEqual(s.port.sent.at(-1), { type: "close", t: 9 });
  assert.equal(s.client.take(s.e, piece(3, 9.1, { ended: true })), true);
  assert.deepEqual(s.calls.finish, []);
  s.port.emit({ type: "end", why: "closed", spentSec: 10.5, complete: true });
  assert.deepEqual(s.calls.finish, [9.1]);
  assert.equal(s.port.disconnects, 1);
  t.mock.timers.tick(END_WAIT_MS);
  assert.equal(s.uploads.length, 0);
});

test("end budget: the item is done, the entry is finished, later pieces are dropped", async (t) => {
  const s = live(t);
  s.port.emit({ type: "text", seg: 0, text: "On and on.", t: 0.2, upTo: 160 });
  s.client.frame(s.e, fr(1, 170));
  s.client.take(s.e, piece(160, 168));
  s.port.emit({ type: "end", why: "budget", spentSec: 170, complete: true });
  assert.deepEqual(s.calls.finish, [170]);
  assert.equal(s.client.frame(s.e, fr(2, 170.1)), false);
  assert.equal(s.client.take(s.e, piece(168, 176)), true);
  assert.equal(s.client.take(s.e, piece(176, 181, { ended: true })), true);
  await settle();
  assert.equal(s.uploads.length, 0, "after the cap nothing more is uploaded for the item");
  assert.deepEqual(s.calls.finish, [170]);
});

test("end replaced while on: only what the worker's own text confirms counts as heard, not the frames posted behind its cut", async (t) => {
  const s = live(t);
  s.port.emit({ type: "text", seg: 0, text: "Listen to this.", t: 0.2, upTo: 8 });
  s.client.frame(s.e, fr(1, 10)); // here a video in another tab opens: the worker retires this session …
  for (let i = 1; i <= 15; i++) assert.equal(s.client.frame(s.e, fr(1 + i, 10 + i / 10)), true); // … and ignores these
  s.client.take(s.e, piece(0, 6));
  s.client.take(s.e, piece(6, 11.8));
  s.port.emit({ type: "end", why: "replaced", spentSec: 10, complete: true });
  const sent = await drained(s.uploads, 1);
  assert.deepEqual(sent, [{ t0: 6, opts: { after: "Listen to this.", minT: 0.2 } }], "seconds 10 to 11.8 were not streamed: the piece that holds them is uploaded");
  assert.deepEqual(s.calls.finish, [], "the video still plays");
  assert.equal(s.client.frame(s.e, fr(20, 11.6)), false, "the tap is told to stop");
  assert.deepEqual(s.client.take(s.e, piece(11.8, 17)), { minT: 0.2 }, "behind everything that was posted: cannot repeat streamed words");
  assert.deepEqual(s.client.take(s.e, piece(8, 13)), { after: "Listen to this.", minT: 0.2 });
  assert.equal(s.client.take(s.e, piece(3, 8.9)), true, "a later play: what ends before the confirmed text is not uploaded again");
});

test("end replaced before any text: nothing is known to be heard, every held piece is uploaded", async (t) => {
  const s = live(t);
  s.client.frame(s.e, fr(1, 10));
  s.client.take(s.e, piece(0, 6));
  s.client.take(s.e, piece(6, 10.2));
  s.port.emit({ type: "end", why: "replaced", spentSec: 10, complete: true });
  const sent = await drained(s.uploads, 2);
  assert.deepEqual(sent, [{ t0: 0, opts: {} }, { t0: 6, opts: {} }]);
});

test("end replaced while paused and not settled: the pause's last piece is routed, not thrown away", async (t) => {
  const s = paused(t); // text upTo 4, paused at 5
  s.client.take(s.e, piece(0, 5.2, { ended: true }));
  s.port.emit({ type: "end", why: "replaced", spentSec: 6.5, complete: true });
  const sent = await drained(s.uploads, 1);
  assert.deepEqual(sent, [{ t0: 0, opts: { after: "Hello there. This is", minT: 2.4 } }]);
  assert.equal(s.uploads[0]!.chunk.ended, true, "the last piece finishes the entry the old way, in upload()");
  assert.deepEqual(s.calls.finish, []);
});

test("end idle after settled: the pause was confirmed up to its last frame, nothing is uploaded or finished twice", async (t) => {
  const s = paused(t);
  s.client.take(s.e, piece(0, 5, { ended: true }));
  s.port.emit({ type: "settled", t: 5, spentSec: 6.5 });
  s.port.emit({ type: "end", why: "idle", spentSec: 6.5, complete: true });
  await settle();
  assert.equal(s.uploads.length, 0);
  assert.deepEqual(s.calls.finish, [5]);
  assert.equal(s.client.take(s.e, piece(1, 5.9)), true, "still covered");
});

test("another video on this page: the paused session is closed by this side BEFORE the new one opens, so its end says exactly how far it heard", async (t) => {
  const s = paused(t); // x:1: text upTo 4, paused at 5, not settled yet
  s.client.take(s.e, piece(0, 5.1, { ended: true }));
  const b = entry("x:2");
  assert.equal(s.client.frame(b, first(0.3, true, "x:2")), true);
  assert.deepEqual(s.log.slice(-3), ["0:close", "1:open", "1:audio"]);
  assert.deepEqual(s.port.sent.at(-1), { type: "close", t: 5 });
  s.port.emit({ type: "end", why: "closed", spentSec: 6.5, complete: true });
  await settle();
  assert.equal(s.uploads.length, 0, "closed = the worker took every frame before the close: the last piece is not uploaded again");
  assert.deepEqual(s.calls.finish, [5.1]);
  assert.equal(s.client.take(s.e, piece(1, 5.9)), true);
  assert.equal(s.client.frame(b, fr(1, 0.4, "x:2")), true, "the new session is not touched");
});

test("another video on this page: a paused session is closed like a video that ended, its silent tail is not uploaded", async (t) => {
  const s = paused(t); // the last frame came at second 5 …
  s.client.take(s.e, piece(0, 7.5, { ended: true })); // … the capture ran on in (gated) silence until 7.5
  assert.equal(s.client.frame(entry("x:2"), first(0.3, true, "x:2")), true);
  s.port.emit({ type: "end", why: "closed", spentSec: 6.5, complete: true });
  await settle();
  assert.equal(s.uploads.length, 0, "the stream heard everything there was up to the pause");
  assert.deepEqual(s.calls.finish, [7.5]);
});

test("another video on this page while the older one still plays: its capture goes on as the upload path from where the stream stopped", async (t) => {
  const s = live(t);
  s.port.emit({ type: "text", seg: 0, text: "Listen to this.", t: 0.2, upTo: 8 });
  s.client.frame(s.e, fr(1, 10));
  assert.equal(s.client.frame(entry("x:2"), first(0.3, true, "x:2")), true);
  assert.deepEqual(s.port.sent.at(-1), { type: "close", t: 10 });
  assert.equal(s.client.frame(s.e, fr(2, 10.1)), false, "no frame is posted behind the close");
  assert.equal(s.client.take(s.e, piece(6, 10.2)), true, "held until the worker confirmed the text");
  s.port.emit({ type: "end", why: "closed", spentSec: 11.5, complete: true });
  await settle();
  assert.equal(s.uploads.length, 0, "heard up to second 10");
  assert.deepEqual(s.calls.finish, [], "the video still plays");
  assert.deepEqual(s.client.take(s.e, piece(8, 13)), { after: "Listen to this.", minT: 0.2 });
  assert.equal(s.ports.length, 2);
});

test("a session that is already closing is not closed a second time by a new video", (t) => {
  const s = live(t);
  s.client.frame(s.e, stop(0.3, "ended"));
  assert.equal(s.client.frame(entry("x:2"), first(0.3, true, "x:2")), true);
  assert.deepEqual(s.port.sent.filter((m) => m.type === "close").length, 1);
});

test("tap failed: close is posted, pieces are held until `end`, then the uploads start", async (t) => {
  const s = live(t);
  s.port.emit({ type: "text", seg: 0, text: "Listen to this.", t: 0.2, upTo: 8 });
  s.client.frame(s.e, fr(1, 10));
  assert.equal(s.client.frame(s.e, stop(10, "failed")), true);
  assert.deepEqual(s.port.sent.at(-1), { type: "close", t: 10 });
  assert.equal(s.client.take(s.e, piece(4, 9)), true);
  assert.equal(s.client.take(s.e, piece(9, 14)), true);
  await settle();
  assert.equal(s.uploads.length, 0, "the flushed words come from the stream first");
  s.port.emit({ type: "end", why: "closed", spentSec: 11.5, complete: true });
  const sent = await drained(s.uploads, 1);
  assert.deepEqual(sent, [{ t0: 9, opts: { after: "Listen to this.", minT: 0.2 } }]);
  assert.deepEqual(s.calls.finish, [], "the capture goes on");
  assert.deepEqual(s.client.take(s.e, piece(14, 19)), { minT: 0.2 });
});

// ── failover ───────────────────────────────────────────────────────────────────────────────────

const triggers: [string, (s: ReturnType<typeof midVideo>, t: TestContext) => void][] = [
  ["down failed", (s) => s.port.emit({ type: "down", reason: "failed", spentSec: 25 })],
  ["port disconnect", (s) => s.port.lose()],
  ["postMessage throwing", (s) => ((s.port.broken = true), assert.equal(s.client.frame(s.e, fr(2, 25.1)), false))],
  [
    "30 frames and 6000 ms without any worker message",
    (s, t) => {
      for (let i = 0; i < 30; i++) assert.equal(s.client.frame(s.e, fr(2 + i, 25.1 + i / 10)), true);
      t.mock.timers.tick(6001);
      assert.equal(s.client.frame(s.e, fr(40, 28.2)), false);
    },
  ],
  ["no settled in 6000 ms", (s, t) => (s.client.frame(s.e, stop(25, "paused")), t.mock.timers.tick(SETTLE_WAIT_MS - 1), assert.equal(s.uploads.length, 0), t.mock.timers.tick(1))],
  ["no end in 8000 ms", (s, t) => (s.client.frame(s.e, stop(25, "ended")), t.mock.timers.tick(END_WAIT_MS - 1), assert.equal(s.uploads.length, 0), t.mock.timers.tick(1))],
  ["end without complete", (s) => (s.client.frame(s.e, stop(25, "ended")), s.port.emit({ type: "end", why: "closed", spentSec: 26, complete: false }))],
];

for (const [name, trigger] of triggers) {
  test(`failover on ${name}: the pieces of the last 8 s before the text are uploaded in order, one at a time`, async (t) => {
    const s = midVideo(t);
    trigger(s, t);
    assert.ok(s.port.disconnects >= 1, "the port is closed");
    const sent = await drained(s.uploads, 3);
    assert.deepEqual(sent, [
      { t0: 12, opts: { after: TAIL, minT: 12 } },
      { t0: 18, opts: { after: TAIL, minT: 12 } },
      { t0: 21, opts: { minT: 12 } }, // starts behind the streamed text: cannot repeat it
    ]);
    // text after a failover is ignored
    s.port.emit({ type: "text", seg: 2, text: "Too late.", t: 21, upTo: 24 });
    assert.equal(s.e.transcript.length, 2);
    assert.equal(s.e.transcript[1]!.text, "And nobody talks about it …", "the open sentence stays and is marked as cut off");
    assert.deepEqual(s.calls.finish, []);
    assert.equal(s.client.frame(s.e, fr(50, 30)), false, "no way back to the stream");
    assert.equal(s.ports.length, 1);
  });
}

test("failover on no ready in 5000 ms: no text ever came, so every held piece is uploaded", async (t) => {
  const r = rig(t);
  const e = entry();
  r.client.frame(e, first());
  assert.equal(r.client.take(e, piece(0, 3)), true, "the first piece waits for the verdict");
  t.mock.timers.tick(READY_TIMEOUT_MS - 1);
  assert.equal(r.uploads.length, 0);
  t.mock.timers.tick(1);
  const sent = await drained(r.uploads, 1);
  assert.deepEqual(sent, [{ t0: 0, opts: {} }]);
  assert.equal(r.ports[0]!.disconnects, 1);
  assert.deepEqual(r.client.take(e, piece(3, 8)), {}, "from then on pieces are uploaded as today");
});

test("a session that went 5 s of sound without text was lagging: the resend window is 30 s", async (t) => {
  const s = live(t);
  s.port.emit({ type: "text", seg: 0, text: "They are destroying our country.", t: 0.3, upTo: 10 });
  for (let i = 1; i <= 50; i++) s.client.frame(s.e, fr(i, 10 + i / 10)); // 5 s of sound, no word
  s.port.emit({ type: "text", seg: 1, text: "And nobody talks about it", t: 12, upTo: 35 });
  s.client.frame(s.e, fr(60, 36));
  for (const [t0, t1] of [[2, 5], [5, 12], [12, 18], [18, 26], [26, 31], [31, 36]] as const) s.client.take(s.e, piece(t0, t1)); // (2, 5) is too old to be held
  s.port.lose();
  const sent = await drained(s.uploads, 5);
  assert.deepEqual(sent.map((u) => u.t0), [5, 12, 18, 26, 31], "everything behind second 5 = 35 - 30");
});

test("a goodbye piece is always in the queue, and a piece that arrives during the drain goes behind it", async (t) => {
  const s = midVideo(t);
  s.client.frame(s.e, stop(25, "paused"));
  assert.equal(s.client.take(s.e, piece(3, 3, { audio: "", ended: true })), true);
  t.mock.timers.tick(SETTLE_WAIT_MS);
  await settle();
  assert.equal(s.uploads.length, 1);
  assert.equal(s.client.take(s.e, piece(25, 30)), true, "queued, not overtaking");
  assert.equal(s.client.take(s.e, piece(2, 9)), true, "queued, and dropped there because the stream covered it");
  const sent = await drained(s.uploads, 5);
  assert.deepEqual(sent, [
    { t0: 12, opts: { after: TAIL, minT: 12 } },
    { t0: 18, opts: { after: TAIL, minT: 12 } },
    { t0: 21, opts: { minT: 12 } },
    { t0: 3, opts: { minT: 12 } },
    { t0: 25, opts: { minT: 12 } },
  ]);
  assert.equal(s.uploads[3]!.chunk.ended, true, "the last piece finishes the entry the old way, in upload()");
});

test("the piece that was still being recorded at a failover gets `after` when it starts before the streamed text ends", async (t) => {
  const s = midVideo(t);
  s.port.lose();
  await drained(s.uploads, 3);
  // not during the drain: the queue is empty, take() answers itself
  assert.deepEqual(s.client.take(s.e, piece(19, 27)), { after: TAIL + " …", minT: 12 });
  assert.deepEqual(s.client.take(s.e, piece(27, 33)), { minT: 12 });
  assert.equal(s.client.take(s.e, piece(6, 12.5)), true, "a later play: what lies before the resend window is not uploaded again");
  assert.equal(s.uploads.length, 3);
});

test("an open sentence of 2 words is removed at a failover: its audio comes back with the held pieces", async (t) => {
  const s = live(t);
  s.port.emit({ type: "text", seg: 0, text: "Welcome back.", t: 0.2, upTo: 2 });
  s.port.emit({ type: "text", seg: 1, text: "They are", t: 2.2, upTo: 3 });
  s.client.take(s.e, piece(0, 4));
  s.port.lose();
  assert.deepEqual(s.e.transcript.map((c) => c.text), ["Welcome back."]);
  const sent = await drained(s.uploads, 1);
  assert.deepEqual(sent, [{ t0: 0, opts: { after: "Welcome back.", minT: 2.2 } }]);
});

test("an open sentence that already ends in a mark stays as it is, however short", async (t) => {
  const s = live(t);
  s.port.emit({ type: "text", seg: 0, text: "No!", t: 0.2, upTo: 1 });
  s.port.lose();
  await settle();
  assert.deepEqual(s.e.transcript.map((c) => c.text), ["No!"]);
});

test("the open sentence gets no ' …' when uploaded text was appended behind it", async (t) => {
  const s = midVideo(t);
  s.port.lose();
  await settle();
  // what content.ts' transcribe() does with the answer
  s.e.transcript.push({ itemId: "x:1", text: "at all.", isFinal: false, t: 12.1, source: "stt" });
  await drained(s.uploads, 3);
  assert.equal(s.e.transcript[1]!.text, "And nobody talks about it");
});

test("6 s of gated silence without frames does NOT fail over", (t) => {
  const s = live(t);
  for (let i = 1; i <= 25; i++) s.client.frame(s.e, fr(i, 0.3 + i / 10));
  s.client.take(s.e, piece(0, 2.8));
  t.mock.timers.tick(7000); // silence: the tap sends nothing
  for (let i = 26; i <= 29; i++) assert.equal(s.client.frame(s.e, fr(i, 10 + i / 10)), true);
  s.port.emit({ type: "ack", spentSec: 4 });
  t.mock.timers.tick(7000);
  for (let i = 30; i <= 55; i++) assert.equal(s.client.frame(s.e, fr(i, 20 + i / 10)), true);
  assert.equal(s.uploads.length, 0);
  assert.equal(s.port.disconnects, 0);
});

test("down consent: nothing is uploaded, the held pieces are dropped, an owed finish is paid", async (t) => {
  const s = midVideo(t);
  s.client.frame(s.e, stop(25, "paused"));
  s.client.take(s.e, piece(21, 25.2, { ended: true }));
  s.port.emit({ type: "down", reason: "consent", spentSec: 25 });
  await settle();
  assert.equal(s.uploads.length, 0);
  assert.deepEqual(s.calls.finish, [25.2]);
  assert.equal(s.port.disconnects, 1);
  t.mock.timers.tick(SETTLE_WAIT_MS + PING_MS);
  await settle();
  assert.equal(s.uploads.length, 0);
});

test("closeAll(): port closed, timers gone, held pieces dropped, nothing uploaded, also not what was queued", async (t) => {
  const s = midVideo(t);
  s.client.closeAll();
  assert.equal(s.port.disconnects, 1);
  t.mock.timers.tick(60_000);
  await settle();
  assert.equal(s.uploads.length, 0);
  assert.deepEqual(s.port.sent.filter((m) => m.type === "ping"), []);
  assert.equal(s.client.frame(s.e, fr(2, 25.1)), false);
  assert.equal(s.client.frame(s.e, first()), false, "the record stays: no second session");
});

test("closeAll() while pieces are being uploaded: the ones behind the piece in flight stay in the page", async (t) => {
  const q = midVideo(t);
  q.port.lose();
  await settle();
  assert.equal(q.uploads.length, 1);
  q.client.closeAll();
  q.uploads[0]!.done();
  await settle();
  assert.equal(q.uploads.length, 1);
  assert.equal(q.e.transcript[1]!.text, "And nobody talks about it");
});

test("drop(itemId): only that item's session ends, without uploads", async (t) => {
  const r = rig(t);
  const a = entry("x:1");
  const b = entry("x:2");
  r.client.frame(a, first());
  r.ports[0]!.emit({ type: "ready" });
  r.client.take(a, piece(0, 4));
  r.client.drop("x:2");
  assert.equal(r.ports[0]!.disconnects, 0);
  r.client.drop("x:1");
  assert.equal(r.ports[0]!.disconnects, 1);
  await settle();
  assert.equal(r.uploads.length, 0);
  assert.equal(r.client.frame(a, fr(1, 4.1)), false);
  assert.equal(r.client.frame(b, first(0.3, true, "x:2")), true, "other items are not affected");
});

test("down unconfigured: this build cannot stream, no port is ever opened again", async (t) => {
  const r = rig(t);
  const a = entry();
  r.client.frame(a, first());
  r.client.take(a, piece(0, 3));
  r.ports[0]!.emit({ type: "down", reason: "unconfigured", spentSec: 0 });
  await drained(r.uploads, 1);
  t.mock.timers.tick(COOLDOWN_MS * 2);
  assert.equal(r.client.frame(entry("x:2"), first(0.3, true, "x:2")), false);
  assert.equal(r.ports.length, 1);
});

test("down budget at open: the item is done, nothing is uploaded for it", async (t) => {
  const r = rig(t);
  const e = entry();
  r.client.frame(e, first());
  r.client.take(e, piece(0, 3));
  r.ports[0]!.emit({ type: "down", reason: "budget", spentSec: 168 });
  assert.equal(r.client.take(e, piece(3, 8)), true);
  assert.equal(r.client.take(e, piece(8, 9, { ended: true })), true);
  await settle();
  assert.equal(r.uploads.length, 0);
  assert.deepEqual(r.calls.finish, [9]);
  // not a failed open: the next video may stream at once
  r.client.frame(entry("x:2"), first(0.3, true, "x:2"));
  r.ports[1]!.emit({ type: "down", reason: "budget", spentSec: 168 });
  assert.equal(r.client.frame(entry("x:3"), first(0.3, true, "x:3")), true);
});

test("two failures before ready: no port for 5 minutes, then again", (t) => {
  const r = rig(t);
  r.client.frame(entry("x:1"), first(0.3, true, "x:1"));
  t.mock.timers.tick(READY_TIMEOUT_MS);
  assert.equal(r.client.frame(entry("x:2"), first(0.3, true, "x:2")), true, "one failure is not enough");
  r.ports[1]!.lose();
  assert.equal(r.client.frame(entry("x:3"), first(0.3, true, "x:3")), false);
  assert.equal(r.ports.length, 2);
  t.mock.timers.tick(COOLDOWN_MS - 1);
  assert.equal(r.client.frame(entry("x:4"), first(0.3, true, "x:4")), false);
  t.mock.timers.tick(1);
  assert.equal(r.client.frame(entry("x:5"), first(0.3, true, "x:5")), true);
  assert.equal(r.ports.length, 3);
});

test("a failure after ready, and a ready between two failed opens, do not start the cooldown", (t) => {
  const r = rig(t);
  r.client.frame(entry("x:1"), first(0.3, true, "x:1"));
  r.ports[0]!.lose(); // failed open 1
  r.client.frame(entry("x:2"), first(0.3, true, "x:2"));
  r.ports[1]!.emit({ type: "ready" });
  r.ports[1]!.lose(); // after ready: not a failed open
  r.client.frame(entry("x:3"), first(0.3, true, "x:3"));
  r.ports[2]!.lose(); // failed open, but not two in a row
  assert.equal(r.client.frame(entry("x:4"), first(0.3, true, "x:4")), true);
});

test("an open whose post throws is a failed open: no session, no timers left", (t) => {
  const r = rig(t);
  const e = entry();
  r.env.portBroken = true; // the port dies between connect() and the first postMessage
  assert.equal(r.client.frame(e, first()), false);
  assert.equal(r.ports[0]!.disconnects, 1);
  assert.deepEqual(r.ports[0]!.sent, []);
  t.mock.timers.tick(READY_TIMEOUT_MS + PING_MS);
  assert.equal(r.uploads.length, 0);
  assert.deepEqual(r.client.take(e, piece(0, 4)), {});
});

test("a post that throws is a disconnect: nothing more is posted, also no ping", (t) => {
  const r = rig(t);
  const e = entry();
  r.client.frame(e, first());
  const port = r.ports[0]!;
  port.emit({ type: "ready" });
  port.broken = true;
  assert.equal(r.client.frame(e, stop(1, "paused")), false);
  assert.equal(port.disconnects, 1);
  t.mock.timers.tick(SETTLE_WAIT_MS + PING_MS);
  assert.equal(port.sent.length, 2, "nothing is posted to a dead port, also no ping");
});

// ── witness ────────────────────────────────────────────────────────────────────────────────────

/** 8 s of sound after ready without a word; the worker stays alive (acks). */
function quiet(s: ReturnType<typeof live>, from = 1, frames = NO_TEXT_FRAMES) {
  for (let i = from; i < from + frames; i++) {
    assert.equal(s.client.frame(s.e, fr(i, 0.3 + i / 10)), true);
    if (i % 20 === 0) s.port.emit({ type: "ack", spentSec: i / 10 });
  }
}

test("80 frames without text: the upload path is asked once, with a held piece from the quiet stretch", (t) => {
  const s = live(t);
  s.client.take(s.e, piece(0, 4));
  s.client.take(s.e, piece(4, 7.5));
  quiet(s, 1, NO_TEXT_FRAMES - 1);
  assert.equal(s.heard.length, 0);
  quiet(s, NO_TEXT_FRAMES, 1);
  assert.equal(s.heard.length, 1);
  assert.equal(s.heard[0]!.chunk.t0, 4, "the newest one");
  quiet(s, NO_TEXT_FRAMES + 1, 15);
  assert.equal(s.heard.length, 1, "not asked again while the answer is on its way");
  assert.equal(s.uploads.length, 0);
});

test("witness: no piece yet means waiting for the next one", (t) => {
  const s = live(t);
  quiet(s);
  assert.equal(s.heard.length, 0);
  s.client.take(s.e, piece(0, 8));
  assert.equal(s.heard.length, 1);
});

test("witness hears 1 word: no speech in that stretch, the stream stays and the count starts again", async (t) => {
  const s = live(t);
  s.client.take(s.e, piece(0, 7));
  quiet(s);
  s.heard[0]!.answer("Yeah");
  await settle();
  assert.equal(s.uploads.length, 0);
  assert.equal(s.port.disconnects, 0);
  s.client.take(s.e, piece(7.5, 15)); // the verdict came at second 8.3
  quiet(s, NO_TEXT_FRAMES + 1, NO_TEXT_FRAMES - 1);
  assert.equal(s.heard.length, 1);
  quiet(s, 2 * NO_TEXT_FRAMES, 1);
  assert.equal(s.heard.length, 2, "asked again after the next 8 s of sound");
  assert.equal(s.heard[1]!.chunk.t0, 7.5, "with a piece of the new stretch, not the one that was already judged");
});

test("witness hears 6 words: the stream misses speech → failover", async (t) => {
  const s = live(t);
  s.client.take(s.e, piece(0, 7));
  quiet(s);
  s.heard[0]!.answer("They are destroying our country, people.");
  await settle();
  assert.equal(s.port.disconnects, 1);
  const sent = await drained(s.uploads, 1);
  assert.deepEqual(sent, [{ t0: 0, opts: {} }]);
  assert.equal(s.client.frame(s.e, fr(200, 9)), false);
});

test("a text message during the witness call cancels the verdict", async (t) => {
  const s = live(t);
  s.client.take(s.e, piece(0, 7));
  quiet(s);
  s.port.emit({ type: "text", seg: 0, text: "They are", t: 0.2, upTo: 7 });
  s.heard[0]!.answer("They are destroying our country, people.");
  await settle();
  assert.equal(s.port.disconnects, 0);
  assert.equal(s.uploads.length, 0);
  assert.equal(s.client.frame(s.e, fr(200, 9)), true);
});

test("a witness call that fails is no verdict", async (t) => {
  const s = live(t);
  s.client.take(s.e, piece(0, 7));
  quiet(s);
  s.heard[0]!.refuse();
  await settle();
  assert.equal(s.port.disconnects, 0);
  assert.equal(s.client.frame(s.e, fr(200, 9)), true);
  assert.equal(s.heard.length, 1);
});

// ── ping ───────────────────────────────────────────────────────────────────────────────────────

test("a ping is posted only after 20 s without any post while a session exists", (t) => {
  const s = paused(t);
  s.port.emit({ type: "settled", t: 5, spentSec: 6.5 });
  const pings = () => s.port.sent.filter((m) => m.type === "ping").length;
  t.mock.timers.tick(PING_MS - 1);
  assert.equal(pings(), 0);
  t.mock.timers.tick(1);
  assert.equal(pings(), 1);
  t.mock.timers.tick(PING_MS);
  assert.equal(pings(), 2, "and again every 20 s");
  // a post moves the next ping
  t.mock.timers.tick(PING_MS - 5000);
  assert.equal(s.client.frame(s.e, first(5.2, false)), true);
  t.mock.timers.tick(PING_MS - 1);
  assert.equal(pings(), 2);
  t.mock.timers.tick(1);
  assert.equal(pings(), 3, "also while the video plays in silence");
  // no session, no ping
  s.port.emit({ type: "end", why: "idle", spentSec: 7, complete: true });
  t.mock.timers.tick(PING_MS * 3);
  assert.equal(pings(), 3);
});

// ── an entry that was closed before the session ─────────────────────────────────────────────────

test("a video whose first play ended without a word is listened to again: the entry is reopened, sentences stay open and are scored once", (t) => {
  const r = rig(t);
  const e = entry();
  // The first capture was silent or too short for a piece: its goodbye takes today's path, where content.ts finishes the entry.
  assert.equal(r.client.take(e, piece(0.4, 0.4, { audio: "", ended: true })), undefined);
  e.closed = true;
  assert.equal(r.client.frame(e, first()), true);
  assert.equal(r.calls.reopen, 1);
  assert.equal(e.closed, false);
  const port = r.ports[0]!;
  port.emit({ type: "ready" });
  for (const text of ["They", "They are", "They are destroying", "They are destroying our country."]) port.emit({ type: "text", seg: 0, text, t: 0.2, upTo: 3 });
  for (const text of ["And", "And nobody", "And nobody talks"]) port.emit({ type: "text", seg: 1, text, t: 3.4, upTo: 5 });
  assert.equal(r.calls.analyze, 2, "once per sentence, not once per word");
  assert.deepEqual(e.transcript.map((c) => c.isFinal), [true, false], "the newest sentence is open: LIVE stays");
  assert.deepEqual(r.calls.progress.at(-1), { phase: "listening", coveredSec: 5 });
  assert.equal(r.client.take(e, piece(0, 4)), true);
  assert.deepEqual(r.calls.progress.at(-1), { phase: "listening" });
});

test("an entry that is not closed is not reopened by a new session", (t) => {
  const r = rig(t);
  assert.equal(r.client.frame(entry(), first()), true);
  assert.equal(r.calls.reopen, 0);
});

test("a closed entry is only reopened when the session really stands", (t) => {
  const dead = rig(t);
  dead.env.portBroken = true;
  const e = entry();
  e.closed = true;
  assert.equal(dead.client.frame(e, first()), false);
  assert.equal(dead.calls.reopen, 0);
  assert.equal(e.closed, true);
});

// ── a post that comes back as a new Entry ────────────────────────────────────────────────────────

/** x:1 was streamed and paused at second 5; the stream confirmed its text ("settled"). */
function streamed(t: TestContext) {
  const s = paused(t);
  s.client.take(s.e, piece(0, 5, { ended: true }));
  s.port.emit({ type: "settled", t: 5, spentSec: 6.5 });
  assert.equal(s.client.take(s.e, piece(0, 4)), true, "the Entry that holds the text: covered");
  return s;
}

test("a recycled post (item removed, then back): the new Entry has none of the streamed text, so its pieces are uploaded in full", async (t) => {
  const s = streamed(t);
  s.client.drop("x:1"); // TikTok: onItemRemoved
  const again = entry();
  assert.equal(s.client.frame(again, first()), false, "still one session per item");
  assert.equal(s.ports.length, 1);
  assert.deepEqual(s.client.take(again, piece(0, 2.5)), {}, "not dropped as covered, no `after`, no minT");
  assert.deepEqual(s.client.take(again, piece(2.5, 4.8)), {});
  assert.deepEqual(s.client.take(again, piece(4.8, 5.6, { ended: true })), {}, "the last piece closes the new Entry the old way, in upload()");
  assert.deepEqual(s.calls.finish, [5]);
  assert.equal(again.closed, undefined);
});

test("a post re-mounted without a word to the glue (X): the old Entry's session is ended silently, the new Entry is uploaded in full", async (t) => {
  const s = streamed(t);
  const again = entry(); // content.ts replaced the Entry; nothing was dropped
  assert.equal(s.client.frame(again, first()), false);
  assert.equal(s.port.disconnects, 1, "nobody reads the old Entry any more");
  assert.deepEqual(s.client.take(again, piece(0, 2.5)), {});
  const scored = s.calls.analyze;
  s.port.emit({ type: "text", seg: 1, text: "This is late.", t: 2.4, upTo: 5 });
  assert.equal(s.calls.analyze, scored, "late words for the old Entry are not scored");
  t.mock.timers.tick(PING_MS * 2);
  assert.deepEqual(s.port.sent.filter((m) => m.type === "ping"), []);
  assert.equal(s.uploads.length, 0);
  assert.deepEqual(s.calls.finish, [5]);
});

test("a re-mounted post while the old Entry's failover is being uploaded: the rest of that queue is not uploaded into a dead transcript", async (t) => {
  const s = midVideo(t);
  s.port.lose();
  await settle();
  assert.equal(s.uploads.length, 1);
  const again = entry();
  assert.deepEqual(s.client.take(again, piece(25, 30)), {});
  s.uploads[0]!.done();
  await settle();
  assert.equal(s.uploads.length, 1);
  assert.equal(s.e.transcript[1]!.text, "And nobody talks about it", "and the old transcript is left as it was");
  assert.deepEqual(s.calls.finish, []);
});

test("the budget is per item, also for a new Entry: after the cap nothing is uploaded, the last piece still closes it", (t) => {
  const s = live(t);
  s.client.frame(s.e, fr(1, 170));
  s.port.emit({ type: "end", why: "budget", spentSec: 170, complete: true });
  const again = entry();
  assert.equal(s.client.take(again, piece(0, 5)), true);
  assert.equal(s.client.take(again, piece(5, 9, { ended: true })), true);
  assert.equal(again.closed, true);
  assert.equal(s.uploads.length, 0);
});

// ── settled: what it drops and what comes after ──────────────────────────────────────────────────

test("after settled nothing is held any more: a session that dies later uploads nothing and finishes nothing twice", async (t) => {
  const s = paused(t);
  s.client.take(s.e, piece(0, 5, { ended: true }));
  s.port.emit({ type: "settled", t: 5, spentSec: 6.5 });
  s.port.lose();
  await settle();
  assert.equal(s.uploads.length, 0, "the pause's last piece was thrown away at settled");
  assert.deepEqual(s.calls.finish, [5]);
});

test("after settled a piece is routed, not held: what the stream did not hear is uploaded with what is known", async (t) => {
  const s = paused(t);
  s.port.emit({ type: "settled", t: 5, spentSec: 6.5 });
  // A capture that went on without tap frames (no resume): the settled session must not swallow its pieces.
  assert.deepEqual(s.client.take(s.e, piece(5.2, 9)), { minT: 2.4 });
  assert.deepEqual(s.client.take(s.e, piece(3, 9)), { after: "Hello there. This is", minT: 2.4 }, "across the settled second: with the known text");
  assert.equal(s.client.take(s.e, piece(1, 6)), true, "covered: dropped");
  s.port.lose();
  await settle();
  assert.equal(s.uploads.length, 0, "none of them was held");
});

test("paused before ready: `ready` does not make the session take frames again, and settled still finishes it", (t) => {
  const r = rig(t);
  const e = entry();
  r.client.frame(e, first());
  const port = r.ports[0]!;
  assert.equal(r.client.frame(e, stop(0.3, "paused")), true);
  port.emit({ type: "ready" });
  assert.equal(r.client.frame(e, fr(1, 0.4)), false, "still paused: only a new capture resumes");
  assert.equal(port.sent.filter((m) => m.type === "audio").length, 1);
  port.emit({ type: "settled", t: 0.3, spentSec: 0.1 });
  assert.deepEqual(r.calls.finish, [0.3]);
});

test("closed before ready: `ready` does not bring the session back", (t) => {
  const r = rig(t);
  const e = entry();
  r.client.frame(e, first());
  const port = r.ports[0]!;
  assert.equal(r.client.frame(e, stop(0.3, "ended")), true);
  port.emit({ type: "ready" });
  assert.equal(r.client.frame(e, fr(1, 0.4)), false);
  assert.equal(port.sent.filter((m) => m.type === "audio").length, 1);
});

// ── resume: the window and what it clears ────────────────────────────────────────────────────────

test("the resume window is 1.0 s back and 2.0 s ahead of where the capture stopped", (t) => {
  // paused() stops at second 5
  for (const [startT, resumes] of [[4, true], [3.9, false], [7, true], [7.1, false]] as const) {
    const s = paused(t);
    const frame: AudioFrame = { itemId: "x:1", seq: 0, pcm: "AAAA", t: startT + 0.1, start: { t: startT, fromStart: false } };
    assert.equal(s.client.frame(s.e, frame), resumes, `start at ${startT}`);
    assert.equal(s.port.sent.at(-1)!.type, resumes ? "audio" : "close", `start at ${startT}`);
    t.mock.timers.reset();
  }
});

test("resume: the pause's last piece that was already held is plain audio again", async (t) => {
  const s = paused(t);
  assert.equal(s.client.take(s.e, piece(0, 5, { ended: true })), true);
  assert.equal(s.client.frame(s.e, first(5.3, false)), true);
  s.port.lose();
  await drained(s.uploads, 1);
  assert.equal(s.uploads[0]!.chunk.ended, false, "uploaded with ended it would finish a video that is playing");
  assert.deepEqual(s.calls.finish, []);
});

test("resume: the finish that was owed for the pause is no longer owed", (t) => {
  const s = paused(t);
  s.client.take(s.e, piece(0, 5, { ended: true }));
  assert.equal(s.client.frame(s.e, first(5.3, false)), true);
  s.client.closeAll();
  assert.deepEqual(s.calls.finish, []);
});

test("resume: a held goodbye of the pause is dropped, it is not audio", async (t) => {
  const s = paused(t);
  assert.equal(s.client.take(s.e, piece(5, 5, { audio: "", ended: true })), true);
  assert.equal(s.client.frame(s.e, first(5.3, false)), true);
  s.port.lose();
  await settle();
  assert.equal(s.uploads.length, 0);
  assert.deepEqual(s.calls.finish, []);
});

test("resume outside the window before settled: the pause's settle timer is gone, only the end timer runs", async (t) => {
  const s = paused(t);
  t.mock.timers.tick(1000);
  assert.equal(s.client.frame(s.e, first(12, false)), false);
  assert.equal(s.client.take(s.e, piece(11.9, 15)), true);
  t.mock.timers.tick(SETTLE_WAIT_MS - 1000);
  await settle();
  assert.equal(s.uploads.length, 0, "6 s after the pause: no failover, the close is still being answered");
  t.mock.timers.tick(END_WAIT_MS - (SETTLE_WAIT_MS - 1000));
  await drained(s.uploads, 1);
});

// ── drop / closeAll: what is still owed ──────────────────────────────────────────────────────────

for (const [name, leave] of [
  ["drop(itemId)", (s: ReturnType<typeof paused>) => s.client.drop("x:1")],
  ["closeAll()", (s: ReturnType<typeof paused>) => s.client.closeAll()],
] as const) {
  test(`${name} while a last piece is held: its "video over" is still paid, nothing is uploaded`, async (t) => {
    const s = paused(t);
    s.client.take(s.e, piece(0, 5.2, { ended: true }));
    leave(s);
    await settle();
    assert.deepEqual(s.calls.finish, [5.2]);
    assert.equal(s.uploads.length, 0);
    assert.equal(s.port.disconnects, 1);
  });

  test(`${name} while pieces are being uploaded: the rest stays in the page, a waiting last piece still closes the entry`, async (t) => {
    const s = midVideo(t);
    s.client.frame(s.e, stop(25, "paused"));
    s.client.take(s.e, piece(25, 25.6, { ended: true }));
    s.port.lose();
    await settle();
    assert.equal(s.uploads.length, 1);
    leave(s);
    assert.deepEqual(s.calls.finish, [25.6]);
    s.uploads[0]!.done();
    await settle();
    assert.equal(s.uploads.length, 1, "nothing behind the piece in flight is uploaded");
  });
}

// ── failover: details ────────────────────────────────────────────────────────────────────────────

test("an upload that fails does not stop the queue: the pieces behind it still go", async (t) => {
  const s = midVideo(t);
  s.port.lose();
  await settle();
  assert.equal(s.uploads.length, 1);
  s.uploads[0]!.fail();
  await settle();
  assert.equal(s.uploads.length, 2);
  s.uploads[1]!.fail();
  await settle();
  assert.equal(s.uploads.length, 3);
  assert.deepEqual(s.uploads.map((u) => u.chunk.t0), [12, 18, 21]);
});

test("an open sentence of 3 words stays at a failover (and is marked as cut off)", async (t) => {
  const s = live(t);
  s.port.emit({ type: "text", seg: 0, text: "Welcome back.", t: 0.2, upTo: 2 });
  s.port.emit({ type: "text", seg: 1, text: "They are destroying", t: 2.2, upTo: 3 });
  s.port.lose();
  await settle();
  assert.deepEqual(s.e.transcript.map((c) => c.text), ["Welcome back.", "They are destroying …"]);
});

test("`after` is the last 400 characters of the spoken text", async (t) => {
  const s = live(t);
  const long = `${"word ".repeat(120)}end`;
  assert.ok(long.length > AFTER_CHARS);
  s.port.emit({ type: "text", seg: 0, text: long, t: 0.2, upTo: 10 });
  s.client.take(s.e, piece(4, 9));
  s.port.lose();
  const sent = await drained(s.uploads, 1);
  assert.equal(sent[0]!.opts?.after, long.slice(-AFTER_CHARS));
  assert.equal(sent[0]!.opts?.after?.length, AFTER_CHARS);
});

test("frames posted before ready do not make a session 'lagging': the resend window stays 8 s", async (t) => {
  const r = rig(t);
  const e = entry();
  r.client.frame(e, first());
  for (let i = 1; i <= 60; i++) r.client.frame(e, fr(i, 0.3 + i / 10)); // the socket is still opening
  const port = r.ports[0]!;
  port.emit({ type: "ready" });
  port.emit({ type: "text", seg: 0, text: "They are destroying our country.", t: 0.3, upTo: 20 });
  r.client.frame(e, fr(61, 21));
  for (const [t0, t1] of [[0, 6], [6, 12], [12, 18], [18, 21]] as const) r.client.take(e, piece(t0, t1));
  port.lose();
  const sent = await drained(r.uploads, 2);
  assert.deepEqual(sent.map((u) => u.t0), [12, 18], "behind second 12 = 20 - 8");
});

// ── cooldown and records ─────────────────────────────────────────────────────────────────────────

test("connect() throwing twice in a row starts the cooldown; after it one failure is not enough again", (t) => {
  const r = rig(t);
  r.env.connectThrows = true;
  assert.equal(r.client.frame(entry("x:1"), first(0.3, true, "x:1")), false);
  assert.equal(r.client.frame(entry("x:2"), first(0.3, true, "x:2")), false);
  r.env.connectThrows = false;
  assert.equal(r.client.frame(entry("x:3"), first(0.3, true, "x:3")), false, "two failed opens: 5 minutes off");
  assert.equal(r.ports.length, 0);
  t.mock.timers.tick(COOLDOWN_MS);
  assert.equal(r.client.frame(entry("x:4"), first(0.3, true, "x:4")), true);
  r.ports[0]!.lose(); // one failed open after the cooldown
  assert.equal(r.client.frame(entry("x:5"), first(0.3, true, "x:5")), true, "the count started again");
});

test("records are kept for the last 200 items: the one that was not used for the longest time is forgotten", (t) => {
  const r = rig(t);
  const entries = Array.from({ length: MAX_RECORDS + 1 }, (_, i) => entry(`x:${i}`));
  for (const [i, e] of entries.entries()) {
    // x:0 is used once more before the 201st item arrives: it is no longer the oldest
    if (i === MAX_RECORDS) assert.deepEqual(r.client.take(entries[0]!, piece(0, 5, { itemId: "x:0" })), {});
    assert.equal(r.client.frame(e, first(0.3, true, e.item.id)), true);
    r.client.drop(e.item.id);
  }
  assert.deepEqual(r.client.take(entries[0]!, piece(0, 5, { itemId: "x:0" })), {}, "still known");
  assert.equal(r.client.take(entries[1]!, piece(0, 5, { itemId: "x:1" })), undefined, "forgotten: today's path");
  assert.deepEqual(r.client.take(entries[2]!, piece(0, 5, { itemId: "x:2" })), {});
});

// ── witness: which piece, from when, and what it may decide ──────────────────────────────────────

test("witness: a held piece from before the last text is not asked about; one from the quiet stretch is", (t) => {
  const s = live(t);
  s.client.take(s.e, piece(0, 4));
  for (let i = 1; i <= 47; i++) s.client.frame(s.e, fr(i, 0.3 + i / 10)); // up to second 5
  s.port.emit({ type: "text", seg: 0, text: "Hello there.", t: 0.2, upTo: 4 }); // the quiet stretch starts at second 5
  quiet(s, 48);
  assert.equal(s.heard.length, 0, "(0, 4) was said before the last text: it proves nothing about the silence since");
  s.client.take(s.e, piece(3.5, 4.4));
  assert.equal(s.heard.length, 0, "starts more than 1 s before the quiet stretch");
  s.client.take(s.e, piece(4.5, 9));
  assert.equal(s.heard.length, 1);
  assert.equal(s.heard[0]!.chunk.t0, 4.5);
});

test("witness: frames posted before ready do not count toward the 80", (t) => {
  const r = rig(t);
  const e = entry();
  r.client.frame(e, first());
  for (let i = 1; i <= 79; i++) r.client.frame(e, fr(i, 0.3 + i / 10));
  r.client.take(e, piece(0, 4));
  const s = { ...r, e, port: r.ports[0]! };
  s.port.emit({ type: "ready" });
  quiet(s, 80, NO_TEXT_FRAMES - 1);
  assert.equal(r.heard.length, 0);
  quiet(s, 80 + NO_TEXT_FRAMES - 1, 1);
  assert.equal(r.heard.length, 1);
});

test("witness: only while frames flow. A piece that arrives after the pause asks nobody", (t) => {
  const s = live(t);
  quiet(s); // 8 s of sound, no word, and no piece yet to ask about
  assert.equal(s.heard.length, 0);
  s.client.frame(s.e, stop(8.3, "paused"));
  assert.equal(s.client.take(s.e, piece(0, 8.3, { ended: true })), true);
  assert.equal(s.heard.length, 0);
  s.port.emit({ type: "settled", t: 8.3, spentSec: 9.8 });
  assert.deepEqual(s.calls.finish, [8.3]);
});

test("witness: the piece is asked about under its own id, so the call leaves nothing in the video's upload context", (t) => {
  const s = live(t);
  const held = piece(0, 7);
  s.client.take(s.e, held);
  quiet(s);
  assert.deepEqual(s.heard[0]!.chunk, { ...held, itemId: `x:1${WITNESS_ID_SUFFIX}` });
  assert.equal(held.itemId, "x:1", "the held piece itself is untouched: it may still be uploaded");
});

test("witness: 2 words are no speech", async (t) => {
  const two = live(t);
  two.client.take(two.e, piece(0, 7));
  quiet(two);
  two.heard[0]!.answer("Oh yeah.");
  await settle();
  assert.equal(two.port.disconnects, 0);
  assert.equal(two.uploads.length, 0);
});

test("witness: 3 words are speech", async (t) => {
  const three = live(t);
  three.client.take(three.e, piece(0, 7));
  quiet(three);
  three.heard[0]!.answer("Oh yeah, baby.");
  await settle();
  assert.equal(three.port.disconnects, 1);
  await drained(three.uploads, 1);
});

// ── witness still out when the stream says "all text is there" ───────────────────────────────────

/** 8 s of sound without a word, two pieces held, the witness asked and not answered yet. */
function doubted(t: TestContext) {
  const s = live(t);
  s.client.take(s.e, piece(0, 4));
  s.client.take(s.e, piece(4, 8));
  quiet(s); // up to second 8.3
  assert.equal(s.heard.length, 1);
  return s;
}

test("settled while the witness is still out: the held pieces are uploaded instead of thrown away", async (t) => {
  const s = doubted(t);
  s.client.frame(s.e, stop(8.3, "paused"));
  s.client.take(s.e, piece(8, 8.6, { ended: true }));
  s.port.emit({ type: "settled", t: 8.3, spentSec: 9.8 }); // the worker needs no text to say this
  assert.deepEqual(s.calls.finish, [], "not finished on the word of a stream that may be deaf");
  const sent = await drained(s.uploads, 3);
  assert.deepEqual(sent.map((u) => u.t0), [0, 4, 8]);
  assert.equal(s.uploads[2]!.chunk.ended, true, "the last piece finishes the entry the old way");
  s.heard[0]!.answer("They are destroying our country, people.");
  await settle();
  assert.equal(s.uploads.length, 3, "the late verdict has nothing left to decide");
  assert.equal(s.port.disconnects, 1);
});

test("a complete end while the witness is still out: the held pieces are uploaded instead of thrown away", async (t) => {
  const s = doubted(t);
  s.client.frame(s.e, stop(8.3, "ended"));
  s.client.take(s.e, piece(8, 8.6, { ended: true }));
  s.port.emit({ type: "end", why: "closed", spentSec: 9.8, complete: true });
  assert.deepEqual(s.calls.finish, []);
  const sent = await drained(s.uploads, 3);
  assert.deepEqual(sent.map((u) => u.t0), [0, 4, 8]);
});

test("end budget while the witness is still out: the cap stands, nothing is uploaded", async (t) => {
  const s = doubted(t);
  s.port.emit({ type: "end", why: "budget", spentSec: 170, complete: true });
  await settle();
  assert.equal(s.uploads.length, 0);
  assert.deepEqual(s.calls.finish, [8.3]);
});

test("settled after the witness heard no speech: believed as usual", async (t) => {
  const music = doubted(t);
  music.heard[0]!.answer("");
  await settle();
  music.client.frame(music.e, stop(8.3, "paused"));
  music.port.emit({ type: "settled", t: 8.3, spentSec: 9.8 });
  assert.deepEqual(music.calls.finish, [8.3]);
  await settle();
  assert.equal(music.uploads.length, 0);
});

test("settled after the stream spoke for itself while the witness was out: believed as usual, the verdict is cancelled", async (t) => {
  const late = doubted(t);
  late.port.emit({ type: "text", seg: 0, text: "They are destroying our country.", t: 0.2, upTo: 8 });
  late.client.frame(late.e, stop(8.3, "paused"));
  late.port.emit({ type: "settled", t: 8.3, spentSec: 9.8 });
  assert.deepEqual(late.calls.finish, [8.3]);
  late.heard[0]!.answer("They are destroying our country, people.");
  await settle();
  assert.equal(late.port.disconnects, 0, "the verdict was cancelled by the text");
  assert.equal(late.uploads.length, 0);
});

// ── witness and failover against the real upload transcriber ─────────────────────────────────────

test("witness, then failover, with ai/stt.ts behind both: the sentence the witness heard reaches the transcript through the piece's own upload", async (t) => {
  const SENTENCE = "They are destroying our country, people.";
  const prompts: (string | null)[] = [];
  // No network: the fake answers by what is "in" the audio, and notes the context each request carried.
  const net = installFetch(async (_url, init) => {
    const form = init.body as FormData;
    prompts.push(form.get("prompt") as string | null);
    const sound = await (form.get("file") as Blob).text();
    return json({ text: sound === "speech" ? SENTENCE : "" });
  });
  t.after(net.restore);
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const stt = createTranscriber({ mode: "jev", sttApiUrl: "https://api.openai.com/v1/audio/transcriptions", sttApiKey: "k" });
  const ID = "x:echo";
  const e = entry(ID);
  const port = new FakePort();
  const answers: string[] = [];
  const client = createStreamClient<Entry>({
    connect: () => port,
    // what content.ts and background.ts do with a piece, reduced to the text
    upload: async (target, chunk) => {
      const res = await stt.transcribe(chunk);
      answers.push(res.text);
      if (res.text) target.transcript.push({ itemId: chunk.itemId, text: res.text, isFinal: false, t: chunk.t0, source: "stt" });
    },
    hears: (chunk) => stt.transcribe(chunk).then((res) => res.text),
    finish: () => {},
    reopen: () => {},
    analyze: () => {},
    progress: () => {},
    allowed: () => true,
    visible: () => true,
  });
  assert.equal(client.frame(e, first(0.3, true, ID)), true);
  port.emit({ type: "ready" });
  client.take(e, piece(0, 4, { itemId: ID, audio: btoa("music") }));
  client.take(e, piece(4, 8.2, { itemId: ID, audio: btoa("speech") }));
  for (let i = 1; i <= NO_TEXT_FRAMES; i++) client.frame(e, fr(i, 0.3 + i / 10, ID)); // 8 s of sound, the stream says nothing
  for (let i = 0; i < 50 && answers.length < 2; i++) await settle();
  assert.equal(port.disconnects, 1, "the witness heard speech: failover");
  assert.deepEqual(answers, ["", SENTENCE], "the echo guard of ai/stt.ts did not swallow the second transcription of the witness piece");
  assert.deepEqual(e.transcript.map((c) => c.text), [SENTENCE]);
  assert.deepEqual(prompts, [null, null, null], "witness, music piece, speech piece: none was sent the witness' own answer as context");
});
