/**
 * v0.5: the live transcription socket (ai/stt-live.ts) against a fake socket and mocked timers (setTimeout + Date).
 * Nothing here reaches the network: every socket is a FakeSocket handed in through `deps.socket`.
 */
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import type { AnalyzerConfig, StreamDown } from "@contracts";
import { OPENAI_LIVE_STT_MODEL, OPENAI_MODELS } from "../provider";
import { createLiveTranscriber } from "../stt-live";
import { fakeSockets, type FakeSocket } from "./fake-socket";

const OPENAI_STT = "https://api.openai.com/v1/audio/transcriptions";
const KEY = "sk-test-SECRET-0123456789";
const ZERO = "A".repeat(6400);
const DELTA = "conversation.item.input_audio_transcription.delta";
const COMPLETED = "conversation.item.input_audio_transcription.completed";
const APPEND = "input_audio_buffer.append";
const COMMIT = "input_audio_buffer.commit";

/** 100 ms of "sound": 4800 bytes, different for every n so that order and identity can be checked. */
const pcm = (n: number) => Buffer.alloc(4800, (n % 250) + 1).toString("base64");
const round1 = (n: number) => Math.round(n * 10) / 10;
const texts = (down: StreamDown[]) => down.filter((m) => m.type === "text");
const kinds = (down: StreamDown[]) => down.map((m) => m.type);
const audioOf = (sock: FakeSocket) => sock.ofType(APPEND).map((e) => e.audio);

/** A test may build several rigs; the clock and the console can be taken over only once per test. */
const mocked = new WeakMap<TestContext, string[]>();

function rig(t: TestContext, opts: { config?: Partial<AnalyzerConfig>; allowed?: () => boolean } = {}) {
  let logs = mocked.get(t);
  if (!logs) {
    t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
    const lines: string[] = (logs = []);
    for (const level of ["log", "warn", "error"] as const) t.mock.method(console, level, (...args: unknown[]) => void lines.push(args.join(" ")));
    mocked.set(t, logs);
  }
  logs.length = 0;
  const net = fakeSockets();
  const live = createLiveTranscriber({ mode: "jev", sttApiUrl: OPENAI_STT, sttApiKey: KEY, ...opts.config }, { socket: net.socket, allowed: opts.allowed });
  /**
   * In steps of 1 ms: node's mock clock jumps to the end of a tick BEFORE it runs the timers in it, so a timer that
   * re-arms itself (the 33 ms pacing) would run only once per tick, and Date.now() inside it would be the end time.
   */
  const tick = (ms: number) => {
    for (let i = 0; i < ms; i++) t.mock.timers.tick(1);
  };

  function client(scope = "7:0") {
    const down: StreamDown[] = [];
    const conn = live.connect(scope, (m) => down.push(m));
    let n = 0;
    return {
      down,
      ...conn,
      /** `count` frames in real time (one per 100 ms), video time going on from `t`. Returns the time of the last one. */
      play(count: number, from: number): number {
        let at = from;
        for (let i = 0; i < count; i++) {
          at = round1(from + 0.1 * (i + 1));
          conn.message({ type: "audio", pcm: pcm(n++), t: at });
          tick(100);
        }
        return at;
      },
    };
  }
  /** What the server does once the socket is open (measured: created at once, updated ~0.6 s after our update). */
  function accept(sock: FakeSocket) {
    sock.open();
    sock.emit({ type: "session.created", session: {} });
    sock.emit({ type: "session.updated", session: {} });
  }
  /** Advances in 1 ms steps until `count` frames were appended; the clock then stands at the moment of the last one. */
  function until(sock: FakeSocket, count: number) {
    for (let i = 0; i < 20_000 && sock.ofType(APPEND).length < count; i++) tick(1);
    assert.equal(sock.ofType(APPEND).length, count);
  }
  return { live, net, logs, tick, client, accept, until };
}

/** One client whose session is live from video second `t`. */
function started(t: TestContext, open: { t?: number; spentSec?: number } = {}, opts: Parameters<typeof rig>[1] = {}) {
  const r = rig(t, opts);
  const c = r.client();
  c.message({ type: "open", itemId: "x:1", t: 0, ...open });
  const sock = r.net.sockets[0]!;
  r.accept(sock);
  return { ...r, c, sock };
}

// ── set-up ──────────────────────────────────────────────────────────────────────────────

test("set-up: realtime URL of the STT host, the key only in the subprotocol, one exact session.update, ready after session.updated", (t) => {
  const { net, client, logs } = rig(t);
  const c = client();
  assert.equal(net.sockets.length, 0, "connect alone opens nothing");
  c.message({ type: "open", itemId: "x:1", t: 0 });
  assert.equal(net.sockets.length, 1);
  const sock = net.sockets[0]!;
  assert.equal(sock.url, "wss://api.openai.com/v1/realtime?intent=transcription");
  assert.equal(sock.protocols.length, 2);
  assert.equal(sock.protocols[0], "realtime");
  assert.equal(sock.protocols[1], `openai-insecure-api-key.${KEY}`);
  assert.ok(!sock.url.includes(KEY), "the key is not in the URL");

  c.message({ type: "audio", pcm: pcm(0), t: 0.1 });
  sock.open();
  assert.deepEqual(sock.sent, [], "the server speaks first");
  assert.deepEqual(c.down, []);

  sock.emit({ type: "session.created", session: { id: "sess_1" } });
  assert.deepEqual(sock.sent, [
    {
      type: "session.update",
      session: {
        type: "transcription",
        audio: { input: { format: { type: "audio/pcm", rate: 24000 }, transcription: { model: "gpt-live-transcribe", languages: ["en", "de"] }, turn_detection: null } },
      },
    },
  ]);
  assert.ok(!/delay|noise_reduction|prompt/.test(sock.wire[0]!));
  assert.ok(sock.wire[0]!.includes('"turn_detection":null'), "null must be sent, not left out");
  assert.equal(OPENAI_LIVE_STT_MODEL, "gpt-live-transcribe");
  assert.ok(!(Object.values(OPENAI_MODELS) as string[]).includes(OPENAI_LIVE_STT_MODEL), "doctor treats every OPENAI_MODELS value as required");
  assert.deepEqual(c.down, [], "not ready yet");
  assert.equal(sock.ofType(APPEND).length, 0, "no audio before the session is configured");

  sock.emit({ type: "session.created", session: {} });
  assert.equal(sock.ofType("session.update").length, 1, "exactly one");

  sock.emit({ type: "session.updated", session: {} });
  assert.deepEqual(c.down, [{ type: "ready" }]);
  assert.deepEqual(audioOf(sock), [pcm(0)], "what was sent so far was kept");
  sock.emit({ type: "session.updated", session: {} });
  assert.deepEqual(c.down, [{ type: "ready" }], "ready once");
  assert.ok(!logs.join("\n").includes(KEY));
});

test("set-up: a second open on the same port is not a second session; ping sends nothing", (t) => {
  const { c, sock, net, tick } = started(t);
  c.message({ type: "open", itemId: "x:2", t: 0 });
  assert.equal(net.sockets.length, 1);
  const before = sock.sent.length;
  c.message({ type: "ping" });
  tick(1000);
  assert.equal(sock.sent.length, before);
  assert.deepEqual(c.down, [{ type: "ready" }]);
});

// ── audio ───────────────────────────────────────────────────────────────────────────────

test("audio: 18 frames queued while opening go out in order, byte-identical, no faster than one per 33 ms", (t) => {
  const { net, client, tick, accept } = rig(t);
  const c = client();
  c.message({ type: "open", itemId: "x:1", t: 0 });
  const sock = net.sockets[0]!;
  c.play(18, 0);
  assert.equal(sock.sent.length, 0);
  accept(sock);
  assert.equal(sock.ofType(APPEND).length, 1, "the first at once");
  tick(32);
  assert.equal(sock.ofType(APPEND).length, 1);
  tick(1);
  assert.equal(sock.ofType(APPEND).length, 2);
  tick(32);
  assert.equal(sock.ofType(APPEND).length, 2);
  tick(1);
  assert.equal(sock.ofType(APPEND).length, 3);
  tick(33 * 15);
  assert.deepEqual(audioOf(sock), Array.from({ length: 18 }, (_, i) => pcm(i)));
  assert.equal(sock.wire[1], JSON.stringify({ type: APPEND, audio: pcm(0) }), "nothing but type and audio");
  assert.deepEqual(kinds(c.down), ["ready"]);
});

test("audio: 300 frames, a pause, a resume and a silence gap produce zero commits, all on one socket", (t) => {
  const { c, sock, net, tick } = started(t);
  let at = c.play(300, 0);
  c.message({ type: "pause", t: at });
  tick(6000);
  assert.ok(kinds(c.down).includes("settled"));
  at = c.play(20, at); // resume
  tick(3000); // silence inside the video: the tap sends nothing
  at = c.play(20, at);
  tick(1000);
  assert.equal(sock.ofType(COMMIT).length, 0);
  assert.equal(net.sockets.length, 1, "audio after a pause goes to the same socket");
  assert.equal(audioOf(sock).filter((a) => a !== ZERO).length, 340);
  assert.equal(sock.closed, false);
});

test("audio: a pause after audio queues exactly 15 zero frames, once; they are exact zeros", (t) => {
  const { c, sock, tick, until } = started(t);
  const at = c.play(10, 0);
  assert.equal(sock.ofType(APPEND).length, 10);
  c.message({ type: "pause", t: at });
  until(sock, 25);
  tick(10_000);
  assert.deepEqual(audioOf(sock).slice(10), Array.from({ length: 15 }, () => ZERO));
  const bytes = Buffer.from(ZERO, "base64");
  assert.equal(bytes.length, 4800, "2400 samples of PCM16");
  assert.ok(bytes.every((b) => b === 0));

  c.message({ type: "pause", t: at });
  tick(10_000);
  assert.equal(sock.ofType(APPEND).length, 25, "a second pause without new audio flushes nothing");

  c.play(3, at);
  assert.deepEqual(audioOf(sock).slice(25), [pcm(10), pcm(11), pcm(12)], "audio after a pause goes on in the same turn");
  assert.equal(sock.ofType(COMMIT).length, 0);
});

test("audio: 600 ms without a frame while live queues the 15 zero frames, once per stretch of audio", (t) => {
  const { c, sock, tick } = started(t);
  let at = c.play(10, 0); // the last frame was sent 100 ms ago
  tick(499);
  assert.equal(sock.ofType(APPEND).length, 10);
  tick(1);
  assert.equal(sock.ofType(APPEND).length, 11, "600 ms after the last frame");
  tick(33 * 14);
  assert.equal(sock.ofType(APPEND).length, 25);
  tick(30_000);
  assert.equal(sock.ofType(APPEND).length, 25, "once");
  assert.deepEqual(audioOf(sock).slice(10), Array.from({ length: 15 }, () => ZERO));

  c.message({ type: "pause", t: at });
  tick(5000);
  assert.equal(sock.ofType(APPEND).length, 25, "already flushed: a pause adds no zeros");

  at = c.play(5, at);
  tick(2000);
  assert.equal(sock.ofType(APPEND).length, 45, "new audio, new gap, new flush");
  assert.equal(sock.ofType(COMMIT).length, 0);
});

test("audio: a gap while the socket is still opening is flushed once it is live", (t) => {
  const { net, client, tick, accept } = rig(t);
  const c = client();
  c.message({ type: "open", itemId: "x:1", t: 0 });
  const sock = net.sockets[0]!;
  c.play(5, 0);
  tick(1500); // gap timer fired while opening: nothing to flush yet
  accept(sock);
  tick(33 * 4);
  assert.equal(sock.ofType(APPEND).length, 5);
  tick(600);
  tick(33 * 15);
  assert.equal(audioOf(sock).filter((a) => a === ZERO).length, 15);
});

test("audio: a frame more than 1.0 s behind the highest time is not appended (replay, loop)", (t) => {
  const { c, sock, tick } = started(t);
  c.play(3, 4.7); // 4.8, 4.9, 5.0
  c.message({ type: "audio", pcm: pcm(90), t: 3.9 });
  c.message({ type: "audio", pcm: pcm(91), t: 0.1 });
  assert.equal(sock.ofType(APPEND).length, 3);
  c.message({ type: "audio", pcm: pcm(92), t: 4.0 });
  tick(100);
  assert.deepEqual(audioOf(sock).slice(3), [pcm(92)], "exactly 1.0 s back is still taken");
  c.message({ type: "audio", pcm: "", t: 6 });
  c.message({ type: "audio", pcm: pcm(93), t: Number.NaN });
  tick(100);
  assert.equal(sock.ofType(APPEND).length, 4, "empty or timeless frames are not audio");
});

test("audio: an ack after every 20 audio frames, with the seconds spent (zeros and earlier seconds included)", (t) => {
  const { c, tick } = started(t);
  const at = c.play(45, 0);
  assert.deepEqual(c.down.slice(1), [
    { type: "ack", spentSec: 2 },
    { type: "ack", spentSec: 4 },
  ]);
  tick(2000); // gap → 15 zeros: counted as spent, not as audio frames
  c.play(15, at);
  assert.deepEqual(c.down.at(-1), { type: "ack", spentSec: 7.5 }, "60 audio frames + 15 zero frames");

  const again = started(t, { spentSec: 30 });
  again.c.play(20, 0);
  assert.deepEqual(again.c.down.at(-1), { type: "ack", spentSec: 32 });
});

// ── settle and end ──────────────────────────────────────────────────────────────────────

test("settle: 'settled' comes 2000 ms after the zeros when no text follows", (t) => {
  const { c, sock, tick, until } = started(t);
  const at = c.play(30, 0);
  c.message({ type: "pause", t: at });
  until(sock, 45); // the clock stands at the moment the last zero frame went out
  tick(1999);
  assert.ok(!kinds(c.down).includes("settled"));
  tick(1);
  assert.deepEqual(c.down.at(-1), { type: "settled", t: 3, spentSec: 4.5 });
  assert.equal(sock.ofType(COMMIT).length, 0);
  assert.equal(sock.closed, false, "the session stays open");
});

test("settle: 2000 ms after the last delta when that is later; a delta after 'settled' is still posted", (t) => {
  const { c, sock, tick, until } = started(t);
  const at = c.play(30, 0);
  c.message({ type: "pause", t: at });
  until(sock, 45);
  tick(1500);
  sock.emit({ type: DELTA, item_id: "i", content_index: 0, delta: "They are lying" });
  tick(1999);
  assert.ok(!kinds(c.down).includes("settled"), "3499 ms after the zeros");
  tick(1);
  assert.equal(c.down.at(-1)!.type, "settled");
  assert.deepEqual(kinds(c.down), ["ready", "ack", "text", "settled"]);

  sock.emit({ type: DELTA, item_id: "i", content_index: 0, delta: " to you." });
  assert.deepEqual(c.down.at(-1), { type: "text", seg: 0, text: "They are lying to you.", t: 0, upTo: 3 });
});

test("settle: at the latest 4000 ms after the zeros, however long the text keeps coming", (t) => {
  const { c, sock, tick, until } = started(t);
  const at = c.play(30, 0);
  c.message({ type: "pause", t: at });
  until(sock, 45);
  for (let i = 0; i < 7; i++) {
    tick(500);
    sock.emit({ type: DELTA, item_id: "i", content_index: 0, delta: ` word${i}` });
  }
  assert.ok(!kinds(c.down).includes("settled"), "3500 ms");
  tick(499);
  assert.ok(!kinds(c.down).includes("settled"));
  tick(1);
  assert.equal(c.down.at(-1)!.type, "settled");
});

test("settle: audio before the settle time cancels it; the next pause settles anew", (t) => {
  const { c, sock, tick, until } = started(t);
  let at = c.play(30, 0);
  c.message({ type: "pause", t: at });
  until(sock, 45);
  tick(600);
  // The video goes on 600 ms after the zeros and plays for 2 s without a stop: the clock passes the settle time of
  // the old pause (2000 ms after the zeros) and its latest time (4000 ms) while audio flows and no pause is open.
  at = c.play(20, at);
  assert.deepEqual(kinds(c.down), ["ready", "ack", "ack"], "2600 ms after the zeros: a video that plays is not 'settled'");
  at = c.play(20, at);
  tick(10_000); // the video goes silent (gap flush), but nobody paused it
  assert.deepEqual(kinds(c.down), ["ready", "ack", "ack", "ack"], "silence inside the video is not a pause either");

  at = c.play(5, at);
  c.message({ type: "pause", t: at });
  until(sock, 120); // 75 audio frames + the zeros of the first pause, of the gap and of this pause
  tick(1999);
  assert.ok(!kinds(c.down).includes("settled"));
  tick(1);
  assert.deepEqual(c.down.filter((m) => m.type === "settled"), [{ type: "settled", t: at, spentSec: 12 }]);
});

test("settle: a resume while the zeros of the pause are still going out cancels it too", (t) => {
  const { c, sock, tick } = started(t);
  let at = c.play(30, 0);
  c.message({ type: "pause", t: at });
  tick(100); // 4 of the 15 zero frames are out, the rest is queued in front of the new audio
  // The tap resumes with its pre-roll in one burst, then the video is silent: the queue only runs empty AFTER the
  // last audio message, with nothing behind it that could cancel a settle that was still waiting for the zeros.
  for (let i = 0; i < 6; i++) c.message({ type: "audio", pcm: pcm(100 + i), t: (at = round1(at + 0.1)) });
  tick(10_000);
  assert.equal(audioOf(sock).filter((a) => a === ZERO).length, 30, "the zeros of the pause, then those of the silence behind the burst");
  assert.deepEqual(kinds(c.down), ["ready", "ack"], "nobody paused the video again: no 'settled'");
  c.play(50, at);
  tick(10_000);
  assert.ok(!kinds(c.down).includes("settled"), "nor during or after 5 s of playback");
});

test("settle: a pause while the socket is still opening settles after the queue went out", (t) => {
  const { net, client, tick, accept, until } = rig(t);
  const c = client();
  c.message({ type: "open", itemId: "x:1", t: 0 });
  const sock = net.sockets[0]!;
  const at = c.play(8, 0);
  c.message({ type: "pause", t: at });
  tick(1000);
  assert.deepEqual(c.down, []);
  accept(sock);
  until(sock, 23);
  assert.deepEqual(audioOf(sock).slice(8), Array.from({ length: 15 }, () => ZERO));
  tick(1999);
  assert.deepEqual(kinds(c.down), ["ready"]);
  tick(1);
  assert.deepEqual(c.down.at(-1), { type: "settled", t: 0.8, spentSec: 2.3 });
});

test("end: close → queue drained → exactly one commit → on completed 'end' closed/complete and the socket is closed", (t) => {
  const { net, client, tick, accept } = rig(t);
  const c = client();
  c.message({ type: "open", itemId: "x:1", t: 0 });
  const sock = net.sockets[0]!;
  const at = c.play(12, 0);
  c.message({ type: "close", t: at }); // still opening: wait for the open, then send what is queued
  c.message({ type: "audio", pcm: pcm(99), t: at + 0.1 });
  accept(sock);
  assert.deepEqual(c.down, [], "no 'ready' for a session that is already being closed");
  tick(33 * 10);
  assert.equal(sock.ofType(COMMIT).length, 0, "not before the last frame went out");
  tick(33);
  assert.equal(sock.ofType(COMMIT).length, 1);
  assert.deepEqual(audioOf(sock), Array.from({ length: 12 }, (_, i) => pcm(i)), "no zeros before a commit, no audio after 'close'");
  assert.deepEqual(sock.sent.at(-1), { type: COMMIT });
  assert.deepEqual(c.down, []);

  sock.emit({ type: DELTA, item_id: "i", content_index: 0, delta: "Hello there." });
  sock.emit({ type: "input_audio_buffer.committed", item_id: "i", previous_item_id: null });
  sock.emit({ type: COMPLETED, item_id: "i", transcript: "Hello there.", usage: { type: "duration", seconds: 1 } });
  assert.deepEqual(c.down, [
    { type: "text", seg: 0, text: "Hello there.", t: 0, upTo: 0.2 },
    { type: "end", why: "closed", spentSec: 1.2, complete: true },
  ]);
  assert.equal(sock.closed, true);

  c.message({ type: "close", t: at });
  c.message({ type: "pause", t: at });
  tick(200_000);
  assert.equal(sock.ofType(COMMIT).length, 1, "exactly one commit per session");
  assert.equal(c.down.length, 2);
  assert.equal(net.sockets.length, 1);
});

test("end: a completed transcript that is longer extends the last sentence; a different one is ignored", (t) => {
  const a = started(t);
  const at = a.c.play(30, 0);
  a.sock.emit({ type: DELTA, delta: "Wake up." });
  a.sock.emit({ type: DELTA, delta: " They are" });
  a.c.message({ type: "close", t: at });
  a.sock.emit({ type: COMPLETED, transcript: "Wake up. They are lying to you." });
  assert.deepEqual(a.c.down.slice(-2), [
    { type: "text", seg: 1, text: "They are lying to you.", t: 1.8, upTo: 2 },
    { type: "end", why: "closed", spentSec: 3, complete: true },
  ]);

  const b = started(t);
  b.c.play(30, 0);
  b.sock.emit({ type: DELTA, delta: "Wake up, people" });
  b.c.message({ type: "close", t: 3 });
  const before = texts(b.c.down).length;
  b.sock.emit({ type: COMPLETED, transcript: "Something else entirely." });
  assert.equal(texts(b.c.down).length, before, "the deltas are the text");
  assert.deepEqual(b.c.down.at(-1), { type: "end", why: "closed", spentSec: 3, complete: true });
  assert.ok(b.logs.some((l) => l.includes("differs")), "the fact is logged");
  assert.ok(!b.logs.join("\n").includes("Something else"), "the text is not");
});

test("end: no completed within 5000 ms, or the socket closing first → 'end' complete:false", (t) => {
  const a = started(t);
  a.c.play(10, 0);
  a.c.message({ type: "close", t: 1 });
  assert.equal(a.sock.ofType(COMMIT).length, 1);
  a.tick(4999);
  assert.deepEqual(kinds(a.c.down), ["ready"]);
  a.tick(1);
  assert.deepEqual(a.c.down.at(-1), { type: "end", why: "closed", spentSec: 1, complete: false });
  assert.equal(a.sock.closed, true);
  a.sock.emit({ type: COMPLETED, transcript: "late" });
  assert.equal(a.c.down.length, 2, "nothing after the end");

  const b = started(t);
  b.c.play(10, 0);
  b.c.message({ type: "close", t: 1 });
  b.sock.closeFromServer();
  assert.deepEqual(b.c.down.at(-1), { type: "end", why: "closed", spentSec: 1, complete: false });

  // closed while opening, and the socket never opens
  const r = rig(t);
  const c = r.client();
  c.message({ type: "open", itemId: "x:9", t: 0 });
  c.play(5, 0);
  c.message({ type: "close", t: 0.5 });
  r.tick(4000);
  assert.deepEqual(c.down, [{ type: "end", why: "closed", spentSec: 0, complete: false }]);
  assert.equal(r.net.sockets[0]!.sent.length, 0);
});

test("end: nothing appended → no commit, the end is complete at once", (t) => {
  const a = started(t);
  a.c.message({ type: "close", t: 0 });
  assert.deepEqual(a.c.down, [{ type: "ready" }, { type: "end", why: "closed", spentSec: 0, complete: true }]);
  assert.equal(a.sock.ofType(COMMIT).length, 0);
  assert.equal(a.sock.closed, true);

  const r = rig(t);
  const c = r.client();
  c.message({ type: "open", itemId: "x:1", t: 0 });
  c.message({ type: "close", t: 0 });
  assert.deepEqual(c.down, [{ type: "end", why: "closed", spentSec: 0, complete: true }]);
  assert.equal(r.net.sockets[0]!.closed, true);
  r.tick(10_000);
  assert.equal(c.down.length, 1, "the open timeout died with the session");
});

test("end: 120 s after 'settled' the session is committed and ends with why 'idle'", (t) => {
  const { c, sock, tick, until } = started(t);
  const at = c.play(30, 0);
  c.message({ type: "pause", t: at });
  until(sock, 45);
  tick(2000);
  assert.equal(c.down.at(-1)!.type, "settled");
  c.message({ type: "ping" });
  tick(119_999);
  assert.equal(sock.ofType(COMMIT).length, 0);
  tick(1);
  assert.equal(sock.ofType(COMMIT).length, 1);
  sock.emit({ type: COMPLETED, transcript: "" });
  assert.deepEqual(c.down.at(-1), { type: "end", why: "idle", spentSec: 4.5, complete: true });
  assert.equal(sock.closed, true);
});

test("end: a resume before the 120 s keeps the session; the idle clock starts again with the next 'settled'", (t) => {
  const { c, sock, tick } = started(t);
  let at = c.play(10, 0);
  c.message({ type: "pause", t: at });
  tick(100_000);
  at = c.play(10, at);
  tick(100_000);
  assert.equal(sock.ofType(COMMIT).length, 0, "no pause, no idle end");
  c.message({ type: "pause", t: at });
  tick(119_000);
  assert.equal(sock.ofType(COMMIT).length, 0);
  tick(5000);
  assert.equal(sock.ofType(COMMIT).length, 1);
});

// ── text and time ───────────────────────────────────────────────────────────────────────

test("text: sentences are numbered, the first starts where the stream started, later ones at the audio sent 1200 ms before", (t) => {
  const { c, sock } = started(t, { t: 0.3 });
  c.play(30, 0.3); // frame n ends at 0.3 + n/10; 3000 ms sent
  sock.emit({ type: DELTA, delta: "Hi everyone," });
  sock.emit({ type: DELTA, delta: " welcome back." });
  sock.emit({ type: DELTA, delta: " Today" });
  assert.deepEqual(texts(c.down), [
    { type: "text", seg: 0, text: "Hi everyone,", t: 0.3, upTo: 2.3 },
    { type: "text", seg: 0, text: "Hi everyone, welcome back.", t: 0.3, upTo: 2.3 },
    { type: "text", seg: 0, text: "Hi everyone, welcome back.", t: 0.3, upTo: 2.3 },
    { type: "text", seg: 1, text: "Today", t: 2.1, upTo: 2.3 },
  ]);
  // t of a sentence is fixed at its first word; upTo moves with the audio
  c.play(10, 3.3);
  sock.emit({ type: DELTA, delta: " we talk." });
  assert.deepEqual(texts(c.down).at(-1), { type: "text", seg: 1, text: "Today we talk.", t: 2.1, upTo: 3.3 });
});

test("text: every sentence starts later than the one before, and never before the stream", (t) => {
  const { c, sock } = started(t, { t: 12 });
  c.play(5, 12); // 500 ms sent: "1200 ms ago" lies before the first frame
  sock.emit({ type: DELTA, delta: "One. Two. Three. Four" });
  assert.deepEqual(texts(c.down).map((m) => [m.seg, m.text, m.t]), [
    [0, "One.", 12],
    [1, "Two.", 12.1],
    [2, "Three.", 12.2],
    [3, "Four", 12.3],
  ]);
  assert.ok(texts(c.down).every((m) => m.upTo === 12.1));
});

test("text: words flushed by zeros get the pause time", (t) => {
  const { c, sock, until } = started(t);
  const at = c.play(30, 0);
  sock.emit({ type: DELTA, delta: "They are lying." });
  c.message({ type: "pause", t: at });
  until(sock, 45); // 4500 ms sent, the last 1500 are zeros
  sock.emit({ type: DELTA, delta: " Wake up." });
  assert.deepEqual(texts(c.down).at(-1), { type: "text", seg: 1, text: "Wake up.", t: 3, upTo: 3 });
});

test("text: an isolated stock line closed by settle is withdrawn; the same line right after speech is kept", (t) => {
  const a = started(t);
  let at = a.c.play(30, 0);
  a.sock.emit({ type: DELTA, delta: "Thanks for watching." }); // the first text of the session, over music
  a.c.message({ type: "pause", t: at });
  a.tick(6000);
  assert.deepEqual(a.c.down.slice(-3), [
    { type: "text", seg: 0, text: "Thanks for watching.", t: 0, upTo: 2 },
    { type: "text", seg: 0, text: "", t: 0, upTo: 3 },
    { type: "settled", t: 3, spentSec: 4.5 },
  ]);
  // …and stays withdrawn at the end: not sent a second time
  a.c.message({ type: "close", t: at });
  a.sock.emit({ type: COMPLETED, transcript: "Thanks for watching." });
  assert.equal(texts(a.c.down).length, 2);
  assert.equal(a.c.down.at(-1)!.type, "end");

  const b = started(t);
  at = b.c.play(30, 0);
  b.sock.emit({ type: DELTA, delta: "And that is all." });
  b.tick(1000);
  b.sock.emit({ type: DELTA, delta: " Thanks for watching." });
  b.c.message({ type: "pause", t: at });
  b.tick(6000);
  assert.deepEqual(texts(b.c.down).map((m) => m.text), ["And that is all.", "And that is all.", "Thanks for watching."]);
  b.c.message({ type: "close", t: at });
  b.sock.emit({ type: COMPLETED, transcript: "And that is all. Thanks for watching." });
  assert.ok(texts(b.c.down).every((m) => m.text !== ""), "said by the speaker: kept");
});

test("text: an isolated stock line that only the end closes is withdrawn before 'end'; right after speech it is kept", (t) => {
  // No pause in between: the video ran to its end over music, so nothing but the end closes the sentence.
  const a = started(t);
  let at = a.c.play(30, 0);
  a.sock.emit({ type: DELTA, delta: "Thanks for watching." });
  a.c.message({ type: "close", t: at });
  a.sock.emit({ type: COMPLETED, transcript: "Thanks for watching." });
  assert.deepEqual(a.c.down.slice(-3), [
    { type: "text", seg: 0, text: "Thanks for watching.", t: 0, upTo: 2 },
    { type: "text", seg: 0, text: "", t: 0, upTo: 2 },
    { type: "end", why: "closed", spentSec: 3, complete: true },
  ]);

  // The same when the last word of the line only comes with `completed`, and when the end is a replacement.
  const b = started(t);
  at = b.c.play(30, 0);
  b.sock.emit({ type: DELTA, delta: "Hello there." });
  b.tick(5000);
  b.sock.emit({ type: DELTA, delta: " Thanks for" });
  b.client("9:0").message({ type: "open", itemId: "x:2", t: 0 });
  b.sock.emit({ type: COMPLETED, transcript: "Hello there. Thanks for watching." });
  assert.deepEqual(b.c.down.slice(-3), [
    { type: "text", seg: 1, text: "Thanks for watching.", t: 3, upTo: 3 },
    { type: "text", seg: 1, text: "", t: 3, upTo: 3 },
    { type: "end", why: "replaced", spentSec: 4.5, complete: true },
  ]);

  const kept = started(t);
  at = kept.c.play(30, 0);
  kept.sock.emit({ type: DELTA, delta: "And that is all." });
  kept.tick(1000);
  kept.sock.emit({ type: DELTA, delta: " Thanks for watching." });
  kept.c.message({ type: "close", t: at });
  kept.sock.emit({ type: COMPLETED, transcript: "And that is all. Thanks for watching." });
  assert.deepEqual(texts(kept.c.down).map((m) => m.text), ["And that is all.", "And that is all.", "Thanks for watching."], "said by the speaker: kept");
  assert.equal(kept.c.down.at(-1)!.type, "end");
});

test("text: a stock line with 5 s of silence on both sides is withdrawn when the next word closes it", (t) => {
  const { c, sock, tick } = started(t);
  c.play(30, 0);
  sock.emit({ type: DELTA, delta: "Hello there." });
  tick(5000);
  sock.emit({ type: DELTA, delta: " Thanks for watching." });
  tick(5000);
  sock.emit({ type: DELTA, delta: " Now" });
  assert.deepEqual(texts(c.down).map((m) => [m.seg, m.text]), [
    [0, "Hello there."],
    [0, "Hello there."],
    [1, "Thanks for watching."],
    [1, "Thanks for watching."],
    [1, ""],
    [2, "Now"],
  ]);

  // silence before it, but speech goes on right behind it → kept
  const b = started(t);
  b.c.play(30, 0);
  b.sock.emit({ type: DELTA, delta: "Hello there." });
  b.tick(5000);
  b.sock.emit({ type: DELTA, delta: " Thanks for watching." });
  b.tick(4999);
  b.sock.emit({ type: DELTA, delta: " Now" });
  assert.ok(texts(b.c.down).every((m) => m.text !== ""));
});

test("text: a line withdrawn at a pause comes back when speech goes on right after the resume", (t) => {
  const { c, sock, tick, until } = started(t);
  let at = c.play(30, 0);
  sock.emit({ type: DELTA, delta: "Thanks for watching." });
  c.message({ type: "pause", t: at });
  until(sock, 45);
  tick(2000);
  assert.deepEqual(kinds(c.down).slice(-2), ["text", "settled"]);
  at = c.play(10, at);
  sock.emit({ type: DELTA, delta: " And" }); // 3 s after the line: it was part of the talk
  assert.deepEqual(texts(c.down).slice(-2).map((m) => [m.seg, m.text]), [
    [0, "Thanks for watching."],
    [1, "And"],
  ]);
});

// ── limits and failures ─────────────────────────────────────────────────────────────────

test("budget: the 170th second is the last; one commit, 'end' why budget, later audio ignored", (t) => {
  const { c, sock, net } = started(t, { spentSec: 160 });
  let at = c.play(100, 0);
  assert.equal(sock.ofType(APPEND).length, 100);
  assert.equal(sock.ofType(COMMIT).length, 0);
  at = c.play(1, at);
  assert.equal(sock.ofType(APPEND).length, 100, "the frame over the budget is not sent");
  assert.equal(sock.ofType(COMMIT).length, 1);
  c.play(20, at);
  assert.equal(sock.ofType(APPEND).length, 100);
  sock.emit({ type: COMPLETED, transcript: "" });
  assert.deepEqual(c.down.at(-1), { type: "end", why: "budget", spentSec: 170, complete: true });
  assert.equal(sock.ofType(COMMIT).length, 1);
  assert.equal(net.sockets.length, 1);
});

test("budget: the flush zeros count and never go past the limit", (t) => {
  const { c, sock, tick } = started(t, { spentSec: 160 });
  const at = c.play(95, 0);
  c.message({ type: "pause", t: at });
  tick(6000);
  assert.equal(sock.ofType(APPEND).length, 100, "5 zero frames fit, not 15");
  assert.deepEqual(c.down.at(-1), { type: "settled", t: at, spentSec: 170 });
});

test("budget: an open with too little left is refused without a socket; the worker remembers what a video spent", (t) => {
  const { net, client } = rig(t);
  const refused = client();
  refused.message({ type: "open", itemId: "x:1", t: 0, spentSec: 168 });
  assert.deepEqual(refused.down, [{ type: "down", reason: "budget", spentSec: 168 }]);
  refused.message({ type: "audio", pcm: pcm(0), t: 0.1 });
  assert.equal(net.sockets.length, 0);

  const first = client("7:0");
  first.message({ type: "open", itemId: "x:2", t: 0, spentSec: 160 });
  net.sockets[0]!.open();
  net.sockets[0]!.emit({ type: "session.created" });
  net.sockets[0]!.emit({ type: "session.updated" });
  first.play(60, 0);
  first.disconnect();

  const again = client("7:0"); // the page lost its record (reload of the frame) and claims nothing
  again.message({ type: "open", itemId: "x:2", t: 0 });
  assert.deepEqual(again.down, [{ type: "down", reason: "budget", spentSec: 166 }]);
  assert.equal(net.sockets.length, 1);

  const otherTab = client("8:0");
  otherTab.message({ type: "open", itemId: "x:2", t: 0 });
  assert.equal(net.sockets.length, 2, "the count is per tab and frame");
});

test("budget: the seconds since the last ack are remembered too, however the session ends", (t) => {
  const { live, net, client, accept } = rig(t);
  // 7 frames: no ack (every 20) and no 'settled' ever stored a number. 164.5 + 0.7 leaves 4.8 s: not worth a socket.
  const ends: [string, (c: ReturnType<typeof client>, sock: FakeSocket) => void, StreamDown | undefined][] = [
    ["disconnect", (c) => c.disconnect(), undefined],
    ["failure", (_c, sock) => sock.closeFromServer(), { type: "down", reason: "failed", spentSec: 165.2 }],
    [
      "end",
      (c, sock) => {
        c.message({ type: "close", t: 0.7 });
        sock.emit({ type: COMPLETED, transcript: "" });
      },
      { type: "end", why: "closed", spentSec: 165.2, complete: true },
    ],
    ["closeAll", () => live.closeAll(), { type: "down", reason: "consent", spentSec: 165.2 }],
  ];
  for (const [how, end, last] of ends) {
    const first = client("7:0");
    first.message({ type: "open", itemId: `x:${how}`, t: 0, spentSec: 164.5 });
    const sock = net.sockets.at(-1)!;
    accept(sock);
    first.play(7, 0);
    assert.deepEqual(kinds(first.down), ["ready"], "no ack yet");
    end(first, sock);
    if (last) assert.deepEqual(first.down.at(-1), last, how);

    const sockets = net.sockets.length;
    const again = client("7:0"); // the page lost its record and claims nothing
    again.message({ type: "open", itemId: `x:${how}`, t: 0 });
    assert.deepEqual(again.down, [{ type: "down", reason: "budget", spentSec: 165.2 }], how);
    assert.equal(net.sockets.length, sockets, `${how}: no socket for the 4.8 s that are left`);
  }
});

test("budget: the worker remembers the last 50 videos; the one streamed longest ago is forgotten first", (t) => {
  const { net, client, accept } = rig(t);
  /** One short session of one frame: the worker then remembers `spentSec` + 0.1 for this video. */
  const stream = (itemId: string, spentSec?: number) => {
    const c = client("7:0");
    c.message({ type: "open", itemId, t: 0, spentSec });
    accept(net.sockets.at(-1)!);
    c.message({ type: "audio", pcm: pcm(0), t: 0.1 }); // the first frame goes out at once
    assert.equal(net.sockets.at(-1)!.ofType(APPEND).length, 1);
    c.disconnect();
  };
  /** An open that claims nothing: what does the worker still know about this video? */
  const reopen = (itemId: string) => {
    const c = client("7:0");
    c.message({ type: "open", itemId, t: 0 });
    return c;
  };
  const refused = [{ type: "down", reason: "budget", spentSec: 165 }];

  stream("v:1", 100); // remembered with 100.1 s: may stream again
  for (let i = 2; i <= 50; i++) stream(`v:${i}`, 164.9); // 165 s each: 5 s left, never again
  assert.deepEqual(reopen("v:2").down, refused, "50 videos are all remembered");
  assert.deepEqual(reopen("v:50").down, refused);

  stream("v:1"); // watched again → the most recent one, not the oldest
  stream("v:51", 164.9); // one more than fits: the oldest goes, which now is v:2

  const one = reopen("v:1");
  one.message({ type: "close", t: 0 });
  assert.deepEqual(one.down, [{ type: "end", why: "closed", spentSec: 100.2, complete: true }], "the video in use was kept");
  assert.deepEqual(reopen("v:3").down, refused);
  assert.deepEqual(reopen("v:51").down, refused);

  const sockets = net.sockets.length;
  const forgotten = reopen("v:2");
  assert.deepEqual(forgotten.down, [], "not refused: the worker no longer knows this video (the page's own record still does)");
  assert.equal(net.sockets.length, sockets + 1);
});

test("replaced: a newer session makes the older one commit once and end in order; only the newer one takes audio", (t) => {
  const { net, client, accept, tick } = rig(t);
  const first = client("7:0");
  first.message({ type: "open", itemId: "x:1", t: 0 });
  const s1 = net.sockets[0]!;
  accept(s1);
  first.play(10, 0);
  s1.emit({ type: DELTA, delta: "Hello" });

  const second = client("9:0");
  second.message({ type: "open", itemId: "x:5", t: 0 });
  assert.equal(net.sockets.length, 2);
  const s2 = net.sockets[1]!;
  assert.equal(s1.ofType(COMMIT).length, 1, "the older one is committed");
  assert.equal(s1.closed, false, "and waits for its text");

  first.play(5, 1);
  assert.equal(s1.ofType(APPEND).length, 10, "no more audio for the older one");
  second.play(5, 0);
  assert.equal(s2.ofType(APPEND).length, 0, "the newer one is still opening");

  s1.emit({ type: COMPLETED, transcript: "Hello there." });
  assert.deepEqual(first.down.slice(-2), [
    { type: "text", seg: 0, text: "Hello there.", t: 0, upTo: 0.1 },
    { type: "end", why: "replaced", spentSec: 1, complete: true },
  ]);
  assert.equal(s1.closed, true);
  assert.equal(s1.ofType(COMMIT).length, 1);

  accept(s2);
  tick(33 * 5);
  assert.equal(s2.ofType(APPEND).length, 5);
  assert.deepEqual(kinds(second.down), ["ready"]);
  assert.equal(net.sockets.length, 2, "one socket per session, none reopened");
});

test("replaced: a paused older session is retired the same way", (t) => {
  const { net, client, accept, tick } = rig(t);
  const first = client("7:0");
  first.message({ type: "open", itemId: "x:1", t: 0 });
  accept(net.sockets[0]!);
  const at = first.play(10, 0);
  first.message({ type: "pause", t: at });
  tick(5000);
  client("7:0").message({ type: "open", itemId: "x:2", t: 0 });
  assert.equal(net.sockets[0]!.ofType(COMMIT).length, 1);
  net.sockets[0]!.emit({ type: COMPLETED, transcript: "" });
  assert.deepEqual(first.down.at(-1), { type: "end", why: "replaced", spentSec: 2.5, complete: true });
});

const failures: [string, (s: ReturnType<typeof started>) => void][] = [
  ["server error event", ({ sock }) => sock.emit({ type: "error", error: { type: "invalid_request_error", code: "rate_limit_exceeded", message: `bad key ${KEY}` } })],
  ["transcription.failed", ({ sock }) => sock.emit({ type: "conversation.item.input_audio_transcription.failed", item_id: "i", error: { type: "server_error", code: "x", message: KEY } })],
  ["socket close while live", ({ sock }) => sock.closeFromServer()],
  ["socket error while live", ({ sock }) => sock.fail()],
  [
    "bufferedAmount 600000",
    ({ sock, c }) => {
      sock.bufferedAmount = 600_000;
      c.message({ type: "audio", pcm: pcm(200), t: 2.1 });
    },
  ],
];
for (const [name, breakIt] of failures) {
  test(`failure: ${name} → 'down' failed, nothing sent afterwards, never a second socket`, (t) => {
    const s = started(t);
    const at = s.c.play(20, 0);
    const sentBefore = s.sock.sent.length;
    breakIt(s);
    assert.deepEqual(s.c.down.at(-1), { type: "down", reason: "failed", spentSec: 2 });
    assert.equal(s.c.down.filter((m) => m.type === "down").length, 1);
    assert.equal(s.sock.closed, true);

    const downBefore = s.c.down.length;
    s.c.play(5, at);
    s.c.message({ type: "pause", t: at });
    s.c.message({ type: "close", t: at });
    s.c.message({ type: "open", itemId: "x:1", t: 0 });
    s.sock.emit({ type: DELTA, delta: "late words" });
    s.tick(200_000);
    assert.equal(s.sock.sent.length, sentBefore, "no append, no zeros, no commit");
    assert.equal(s.c.down.length, downBefore);
    assert.equal(s.net.sockets.length, 1, "no reconnect, ever");
    assert.ok(!s.logs.join("\n").includes(KEY), "the key is never logged");
    assert.ok(s.logs.length >= 1, "the failure is logged");
  });
}

test("failure: a server error is logged by type and code only", (t) => {
  const s = started(t);
  s.sock.emit({ type: "error", error: { type: "invalid_request_error", code: "invalid_api_key", message: `Incorrect API key provided: ${KEY}` } });
  assert.deepEqual(s.logs, ["[fedo:ai] live stt stopped: server error invalid_request_error/invalid_api_key"]);
  const odd = started(t);
  odd.sock.emit({ type: "error", error: { type: `x ${KEY}`, code: 17 } });
  assert.deepEqual(odd.logs, ["[fedo:ai] live stt stopped: server error ?/?"], "anything that is not a plain identifier stays out of the log");
});

test("failure: no session.updated within 4000 ms → 'down' failed, the queue is thrown away", (t) => {
  const { net, client, tick, logs } = rig(t);
  const c = client();
  c.message({ type: "open", itemId: "x:1", t: 0 });
  const sock = net.sockets[0]!;
  sock.open();
  sock.emit({ type: "session.created" });
  c.play(10, 0);
  tick(2999);
  assert.deepEqual(c.down, []);
  tick(1);
  assert.deepEqual(c.down, [{ type: "down", reason: "failed", spentSec: 0 }]);
  assert.equal(sock.closed, true);
  sock.emit({ type: "session.updated" });
  tick(10_000);
  assert.equal(sock.ofType(APPEND).length, 0);
  assert.equal(net.sockets.length, 1);
  assert.ok(!logs.join("\n").includes(KEY));
});

test("failure: a socket that errors or closes while opening → 'down' failed", (t) => {
  for (const how of ["fail", "closeFromServer"] as const) {
    const { net, client } = rig(t);
    const c = client();
    c.message({ type: "open", itemId: "x:1", t: 0 });
    net.sockets[0]![how]();
    assert.deepEqual(c.down, [{ type: "down", reason: "failed", spentSec: 0 }]);
    c.message({ type: "audio", pcm: pcm(0), t: 0.1 });
    assert.equal(net.sockets.length, 1);
  }
});

test("failure: a socket that cannot be constructed → 'down' failed", (t) => {
  t.mock.method(console, "warn", () => {});
  const live = createLiveTranscriber({ mode: "jev", sttApiUrl: OPENAI_STT, sttApiKey: KEY }, { socket: () => { throw new Error("SecurityError"); } });
  const down: StreamDown[] = [];
  live.connect("1:0", (m) => down.push(m)).message({ type: "open", itemId: "x:1", t: 0 });
  assert.deepEqual(down, [{ type: "down", reason: "failed", spentSec: 0 }]);
});

test("failure: 61 frames waiting for the socket → 'down' failed; 60 are fine", (t) => {
  const { net, client, tick } = rig(t);
  const c = client();
  c.message({ type: "open", itemId: "x:1", t: 0 });
  // 61 frames within the open timeout (a burst after a blocked main thread)
  for (let i = 0; i < 60; i++) c.message({ type: "audio", pcm: pcm(i), t: round1(0.1 * (i + 1)) });
  assert.deepEqual(c.down, []);
  c.message({ type: "audio", pcm: pcm(60), t: 6.1 });
  assert.deepEqual(c.down, [{ type: "down", reason: "failed", spentSec: 0 }]);
  const sock = net.sockets[0]!;
  assert.equal(sock.closed, true);
  sock.open();
  sock.emit({ type: "session.created" });
  sock.emit({ type: "session.updated" });
  tick(10_000);
  assert.equal(sock.sent.length, 0, "nothing of the backlog is sent");
  assert.equal(net.sockets.length, 1);
});

test("consent: not allowed at open → 'down' consent without a socket", (t) => {
  const { net, client } = rig(t, { allowed: () => false });
  const c = client();
  c.message({ type: "open", itemId: "x:1", t: 0 });
  assert.deepEqual(c.down, [{ type: "down", reason: "consent", spentSec: 0 }]);
  assert.equal(net.sockets.length, 0);
});

test("consent: once it is withdrawn no further frame is appended, neither a new one nor a queued one", (t) => {
  let ok = true;
  const a = started(t, {}, { allowed: () => ok });
  const at = a.c.play(10, 0);
  ok = false;
  a.c.message({ type: "audio", pcm: pcm(50), t: at + 0.1 });
  a.tick(5000);
  assert.equal(a.sock.ofType(APPEND).length, 10);
  assert.equal(a.sock.ofType(COMMIT).length, 0);
  assert.deepEqual(a.c.down.at(-1), { type: "down", reason: "consent", spentSec: 1 });
  assert.equal(a.sock.closed, true);

  // frames already queued when the switch flips: checked again before each send
  let fine = true;
  const r = rig(t, { allowed: () => fine });
  const c = r.client();
  c.message({ type: "open", itemId: "x:1", t: 0 });
  c.play(10, 0);
  r.accept(r.net.sockets[0]!);
  r.tick(33);
  assert.equal(r.net.sockets[0]!.ofType(APPEND).length, 2);
  fine = false;
  r.tick(5000);
  assert.equal(r.net.sockets[0]!.ofType(APPEND).length, 2);
  assert.deepEqual(c.down.at(-1), { type: "down", reason: "consent", spentSec: 0.2 });
  assert.equal(r.net.sockets[0]!.closed, true);
});

test("consent: withdrawn while the socket is still opening → closed with the next frame, not only once it is open", (t) => {
  let ok = true;
  const { net, client, accept, tick } = rig(t, { allowed: () => ok });
  const c = client();
  c.message({ type: "open", itemId: "x:1", t: 0 });
  c.play(3, 0);
  ok = false;
  c.message({ type: "audio", pcm: pcm(3), t: 0.4 });
  assert.deepEqual(c.down, [{ type: "down", reason: "consent", spentSec: 0 }]);
  assert.equal(net.sockets[0]!.closed, true);
  accept(net.sockets[0]!);
  tick(5000);
  assert.equal(net.sockets[0]!.sent.length, 0);
});

test("closeAll: every socket is closed at once without zeros or commit, each port gets 'down' consent", (t) => {
  const { live, net, client, accept, tick } = rig(t);
  const first = client("7:0");
  first.message({ type: "open", itemId: "x:1", t: 0 });
  accept(net.sockets[0]!);
  first.play(10, 0);
  const second = client("8:0"); // retires the first; both are still alive
  second.message({ type: "open", itemId: "x:2", t: 0 });
  second.play(3, 0);
  const sent = net.sockets.map((s) => s.sent.length);

  live.closeAll();
  assert.deepEqual(first.down.at(-1), { type: "down", reason: "consent", spentSec: 1 });
  assert.deepEqual(second.down, [{ type: "down", reason: "consent", spentSec: 0 }]);
  assert.ok(net.sockets.every((s) => s.closed));
  accept(net.sockets[1]!);
  tick(200_000);
  assert.deepEqual(net.sockets.map((s) => s.sent.length), sent, "nothing was sent after the switch");
  live.closeAll();
  assert.equal(first.down.filter((m) => m.type === "down").length, 1, "told once");
});

test("disconnect: the socket is closed at once, nothing is sent and nothing is posted", (t) => {
  const { c, sock, tick, net } = started(t);
  c.play(10, 0);
  const sent = sock.sent.length;
  const posted = c.down.length;
  c.disconnect();
  assert.equal(sock.closed, true);
  sock.emit({ type: DELTA, delta: "late" });
  sock.closeFromServer();
  c.message({ type: "audio", pcm: pcm(77), t: 1.1 });
  tick(200_000);
  assert.equal(sock.sent.length, sent, "no zeros, no commit");
  assert.equal(c.down.length, posted);
  c.disconnect();
  assert.equal(net.sockets.length, 1);
});

test("available: only for OpenAI's /audio/transcriptions with a key, not switched off, and with a WebSocket", (t) => {
  const can = (config: Partial<AnalyzerConfig>, socket = true) =>
    createLiveTranscriber({ mode: "jev", sttApiUrl: OPENAI_STT, sttApiKey: KEY, ...config }, socket ? { socket: fakeSockets().socket } : {}).available;
  assert.equal(can({}), true);
  assert.equal(can({ sttApiUrl: `${OPENAI_STT}/` }), true);
  assert.equal(can({ sttApiUrl: "https://openrouter.ai/api/v1/chat/completions" }), false);
  assert.equal(can({ sttApiUrl: "https://openrouter.ai/api/v1/audio/transcriptions" }), false, "not OpenAI");
  assert.equal(can({ sttApiUrl: "https://api.openai.com/v1/chat/completions" }), false, "OpenAI, but a chat model does the listening");
  assert.equal(can({ sttApiUrl: "https://api.openai.com.evil.example/v1/audio/transcriptions" }), false);
  assert.equal(can({ sttApiKey: undefined }), false);
  assert.equal(can({ sttApiKey: "" }), false);
  assert.equal(can({ sttApiUrl: undefined }), false);
  assert.equal(can({ sttLive: "off" }), false);

  // without deps.socket it depends on the runtime: Node 20 (CI) has no WebSocket
  const real = Object.getOwnPropertyDescriptor(globalThis, "WebSocket");
  t.after(() => (real ? Object.defineProperty(globalThis, "WebSocket", real) : delete (globalThis as { WebSocket?: unknown }).WebSocket));
  const live = createLiveTranscriber({ mode: "jev", sttApiUrl: OPENAI_STT, sttApiKey: KEY });
  Object.defineProperty(globalThis, "WebSocket", { configurable: true, writable: true, value: class {} });
  assert.equal(live.available, true);
  delete (globalThis as { WebSocket?: unknown }).WebSocket;
  assert.equal(live.available, false, "asked each time, not once at creation");
  assert.equal(can({}, false), false);

  const down: StreamDown[] = [];
  live.connect("1:0", (m) => down.push(m)).message({ type: "open", itemId: "x:1", t: 0 });
  assert.deepEqual(down, [{ type: "down", reason: "unconfigured", spentSec: 0 }]);
});

test("available: a build that cannot stream answers every open with 'down' unconfigured and opens no socket", (t) => {
  for (const config of [{ sttLive: "off" as const }, { sttApiUrl: "https://openrouter.ai/api/v1/chat/completions" }, { sttApiKey: undefined }]) {
    const { net, client } = rig(t, { config });
    const c = client();
    c.message({ type: "open", itemId: "x:1", t: 0 });
    c.message({ type: "audio", pcm: pcm(0), t: 0.1 });
    c.message({ type: "close", t: 0.1 });
    assert.deepEqual(c.down, [{ type: "down", reason: "unconfigured", spentSec: 0 }]);
    assert.equal(net.sockets.length, 0);
  }
});

test("the module can be imported where there is no WebSocket at all (Node 20)", async (t) => {
  const real = Object.getOwnPropertyDescriptor(globalThis, "WebSocket");
  t.after(() => (real ? Object.defineProperty(globalThis, "WebSocket", real) : undefined));
  delete (globalThis as { WebSocket?: unknown }).WebSocket;
  assert.equal(typeof (globalThis as { WebSocket?: unknown }).WebSocket, "undefined");
  // A fresh evaluation of the module (the query makes it a new module record), not the copy imported above.
  const fresh = (await import(`../stt-live.ts?no-websocket=${Date.now()}`)) as typeof import("../stt-live");
  assert.notEqual(fresh.createLiveTranscriber, createLiveTranscriber, "really evaluated again");
  const live = fresh.createLiveTranscriber({ mode: "jev", sttApiUrl: OPENAI_STT, sttApiKey: KEY });
  assert.equal(live.available, false);
});
