import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import type { AudioFrame } from "@contracts";
import { createPcmTap, type GiveUp } from "../audio-pcm";
import { setTestGlobals } from "./test-globals";

const RATE = 24_000;
const BUFFER = 4096;
const BUFFER_SEC = BUFFER / RATE;
const LOUD = 0.1;
const QUIET = 0.001; // below the silence limit of 0.004

/**
 * A Web Audio stand-in: remembers how the graph was wired and lets the test play buffers into the processor.
 * `rate` overrides what the context reports (a browser that ignores the wanted sample rate).
 */
function fakeAudio(t: TestContext, opts: { rate?: number; noProcessor?: boolean; brokenSource?: boolean } = {}) {
  const speakers = { name: "speakers" };
  const audio = {
    contexts: [] as ({ sampleRate?: number } | undefined)[],
    processors: [] as number[][],
    connections: [] as string[],
    disconnected: [] as string[],
    /** the gain's value at the moment something was connected to the speakers */
    gainAtSpeakers: undefined as number | undefined,
    gain: { value: 1 },
    resumed: 0,
    closed: 0,
    node: { onaudioprocess: null as ((e: unknown) => void) | null },
  };
  const part = (name: string, extra: object = {}) => ({
    name,
    ...extra,
    connect(to: { name: string }) {
      audio.connections.push(`${name}→${to.name}`);
      if (to === speakers) audio.gainAtSpeakers = audio.gain.value;
    },
    disconnect() { audio.disconnected.push(name); },
  });
  class Context {
    sampleRate: number;
    destination = speakers;
    createScriptProcessor?: (size: number, inputs: number, outputs: number) => unknown;
    constructor(options?: { sampleRate?: number }) {
      audio.contexts.push(options);
      this.sampleRate = opts.rate ?? options?.sampleRate ?? 48_000;
      if (!opts.noProcessor) {
        this.createScriptProcessor = (size, inputs, outputs) => {
          audio.processors.push([size, inputs, outputs]);
          return Object.assign(audio.node, part("processor"));
        };
      }
    }
    createMediaStreamSource() {
      if (opts.brokenSource) throw new DOMException("no audio", "InvalidStateError");
      return part("source");
    }
    createGain() { return part("gain", { gain: audio.gain }); }
    resume() { audio.resumed++; return Promise.resolve(); }
    close() { audio.closed++; return Promise.resolve(); }
  }
  setTestGlobals(t, { AudioContext: Context });
  return audio;
}

/** A tap on a fake player, plus `play()`: one processor callback after the video moved on by the buffer's length. */
function tapped(t: TestContext, at: Partial<{ currentTime: number; muted: boolean; volume: number; playbackRate: number }> = {}, answer: (frame: AudioFrame) => boolean | void = () => {}) {
  const audio = fakeAudio(t);
  const video = { currentTime: 0, muted: false, volume: 1, playbackRate: 1, ...at };
  const frames: AudioFrame[] = [];
  const gaveUp: GiveUp[] = [];
  /** the video time the tap says it had heard up to, one per give-up */
  const heardTo: number[] = [];
  const tap = createPcmTap({} as MediaStream, video as unknown as HTMLVideoElement, "x:1", (frame) => { frames.push(frame); return answer(frame); }, (why, to) => { gaveUp.push(why); heardTo.push(to); });
  assert.ok(tap, "the tap was built");
  let playback = 0;
  return {
    audio, video, frames, gaveUp, heardTo, tap,
    /** `samples` other than 4096 lets a test line the buffers up with the 100 ms frames. */
    play(level: number, samples = BUFFER) {
      video.currentTime += (samples / RATE) * video.playbackRate;
      playback += samples / RATE;
      audio.node.onaudioprocess?.({ playbackTime: playback, inputBuffer: { getChannelData: () => new Float32Array(samples).fill(level) } });
    },
    /** a buffer never reached the page: the audio clock moved on without a callback */
    loseBuffer() { playback += BUFFER_SEC; },
  };
}

const samplesOf = (frame: AudioFrame) => {
  const bytes = Buffer.from(frame.pcm, "base64");
  return Array.from({ length: bytes.length / 2 }, (_, i) => bytes.readInt16LE(i * 2));
};
const near = (actual: number, expected: number, what: string) => assert.ok(Math.abs(actual - expected) < 1e-6, `${what}: ${actual}, expected ${expected}`);

test("the graph: a 24 kHz context of its own, and the only way to the speakers is a gain of 0", (t) => {
  const page = tapped(t);
  assert.deepEqual(page.audio.contexts, [{ sampleRate: 24_000 }]);
  assert.deepEqual(page.audio.processors, [[4096, 1, 1]]);
  assert.deepEqual(page.audio.connections, ["source→processor", "processor→gain", "gain→speakers"]);
  assert.equal(page.audio.gain.value, 0);
  assert.equal(page.audio.gainAtSpeakers, 0, "muted before it was connected, not after");
  assert.equal(page.audio.resumed, 1);

  page.play(LOUD);
  page.play(LOUD);
  assert.equal(page.audio.gain.value, 0, "still silent while frames flow");
  page.tap.close("paused");
  assert.deepEqual(page.audio.disconnected.sort(), ["gain", "processor", "source"]);
  assert.equal(page.audio.node.onaudioprocess, null);
  assert.equal(page.audio.closed, 1);
});

test("a browser that cannot tap gets no tap, and no context is left open", (t) => {
  const build = () => createPcmTap({} as MediaStream, { currentTime: 0, muted: false, volume: 1, playbackRate: 1 } as unknown as HTMLVideoElement, "x:1", () => {}, () => {});

  const resampled = fakeAudio(t, { rate: 48_000 });
  assert.equal(build(), undefined, "the context ignored the wanted 24 kHz");
  assert.equal(resampled.closed, 1);
  assert.deepEqual(resampled.connections, []);

  const old = fakeAudio(t, { noProcessor: true });
  assert.equal(build(), undefined, "no ScriptProcessorNode");
  assert.equal(old.closed, 1);

  const broken = fakeAudio(t, { brokenSource: true });
  assert.equal(build(), undefined, "building the graph threw");
  assert.equal(broken.closed, 1);
  assert.deepEqual(broken.connections, []);

  setTestGlobals(t, { AudioContext: undefined });
  assert.equal(build(), undefined, "no Web Audio at all");
});

test("silence is never sent: no frame while the sound stays below RMS 0.004", (t) => {
  const page = tapped(t);
  for (let i = 0; i < 30; i++) page.play(QUIET);
  for (let i = 0; i < 30; i++) page.play(0);
  assert.deepEqual(page.frames, []);
  page.tap.close("ended");
  assert.deepEqual(page.frames, [], "nothing was sent, so nobody waits for an end");
  assert.equal(page.audio.closed, 1);
});

test("the silence limit is RMS 0.004: a frame just below it is silence, a frame at it is sound", (t) => {
  const below = tapped(t);
  for (let i = 0; i < 20; i++) below.play(0.00399, 2400);
  assert.deepEqual(below.frames, [], "0.00399 is not sent, however long it lasts");

  const at = tapped(t);
  at.play(0.004, 2400);
  assert.equal(at.frames.length, 1, "0.004 is sound");
  assert.equal(at.frames[0]!.seq, 0);

  // the same limit decides when sending stops again: ten frames just below it end the run, ten at it do not
  for (let i = 0; i < 12; i++) at.play(0.004, 2400);
  assert.equal(at.frames.length, 13);
  for (let i = 0; i < 14; i++) at.play(0.00399, 2400);
  assert.equal(at.frames.length, 23, "ten more, then silence");
});

test("the first loud frame goes out behind up to five frames of pre-roll; every frame is 100 ms of PCM16", (t) => {
  const page = tapped(t, { currentTime: 0.2 });
  for (let i = 0; i < 10; i++) page.play(QUIET); // 40,960 samples = 17 whole frames, all held back
  assert.equal(page.frames.length, 0);
  page.play(LOUD);
  assert.equal(page.frames.length, 6, "five frames of pre-roll, then the loud one");
  assert.deepEqual(page.frames.map((f) => f.seq), [0, 1, 2, 3, 4, 5]);
  for (const frame of page.frames) {
    assert.equal(frame.itemId, "x:1");
    assert.equal(frame.pcm.length, 6400, "2400 samples of 16 bit as base64");
    assert.equal(samplesOf(frame).length, 2400);
    assert.equal(frame.end, undefined);
  }
  assert.ok(page.frames[0]!.start, "seq 0 says where the capture started");
  assert.ok(page.frames.slice(1).every((f) => f.start === undefined), "only seq 0");
  for (const frame of page.frames.slice(0, 5)) assert.ok(samplesOf(frame).every((s) => s === 32), "pre-roll is the quiet audio before the word");
  // 160 quiet samples were left over from the ten quiet buffers; the rest of the frame is the loud buffer
  const loud = samplesOf(page.frames[5]!);
  assert.deepEqual([loud[0], loud[159], loud[160], loud[2399]], [32, 32, 3276, 3276]);
  const times = page.frames.map((f) => f.t);
  for (let i = 1; i < times.length; i++) near(times[i]! - times[i - 1]!, 0.1, "frames are 100 ms apart");

  page.play(LOUD);
  assert.deepEqual(page.frames.slice(6).map((f) => f.seq), [6, 7], "afterwards every frame goes out at once");
});

test("pre-roll is what there is: two quiet frames before the first word give two", (t) => {
  const page = tapped(t);
  page.play(QUIET, 2400);
  page.play(QUIET, 2400);
  page.play(LOUD, 2400);
  assert.equal(page.frames.length, 3);
  assert.deepEqual(page.frames.map((f) => samplesOf(f)[0]), [32, 32, 3276]);
});

test("after ten quiet frames in a row sending stops; the next loud frame starts again with pre-roll", (t) => {
  const page = tapped(t);
  page.play(LOUD, 2400);
  assert.equal(page.frames.length, 1, "nothing before it, so no pre-roll");
  for (let i = 0; i < 9; i++) page.play(QUIET, 2400);
  page.play(LOUD, 2400); // a word after 0.9 s: the pause was not long enough to stop
  assert.equal(page.frames.length, 11);
  for (let i = 0; i < 10; i++) page.play(QUIET, 2400);
  assert.equal(page.frames.length, 21, "the second of silence behind a word is still sent (it flushes the model)");
  for (let i = 0; i < 12; i++) page.play(QUIET, 2400);
  assert.equal(page.frames.length, 21, "then nothing");
  const before = page.video.currentTime;
  page.play(LOUD, 2400);
  assert.equal(page.frames.length, 27, "five frames of pre-roll and the loud one");
  assert.deepEqual(page.frames.map((f) => f.seq), Array.from({ length: 27 }, (_, i) => i), "seq goes on without a hole");
  assert.deepEqual(page.frames.slice(21).map((f) => samplesOf(f)[0]), [32, 32, 32, 32, 32, 3276]);
  near(page.frames[21]!.t, before - 0.4, "the pre-roll is the half second right before the word");
  near(page.frames[26]!.t, before + 0.1, "the loud frame ends now");
  assert.ok(page.frames.every((f) => f.start === undefined || f.seq === 0));
});

test("fromStart: only a capture that heard the video from its first second with the sound on", (t) => {
  const start = (at: Parameters<typeof tapped>[1], before: (page: ReturnType<typeof tapped>) => void = () => {}) => {
    const page = tapped(t, at);
    before(page);
    page.play(LOUD);
    assert.equal(page.frames[0]?.seq, 0);
    return page.frames[0]!.start!;
  };
  const clean = start({ currentTime: 0.2 });
  assert.equal(clean.fromStart, true);
  near(clean.t, 0.2, "heard from where the capture began");

  assert.equal(start({ currentTime: 5 }).fromStart, false, "started in the middle");
  assert.equal(start({ currentTime: 0.2, muted: true }, (page) => { page.video.muted = false; }).fromStart, false, "muted when the capture began");
  assert.equal(start({ currentTime: 0.2, volume: 0 }, (page) => { page.video.volume = 1; }).fromStart, false, "volume 0 when the capture began");
  assert.equal(start({ currentTime: 0.2 }, (page) => { page.video.muted = true; }).fromStart, false, "muted when the first sound arrived");

  // the limit itself (START_MAX_SEC): heard from 1.0 s on is still "from the start", a moment later is not.
  // Measured against the live API: a stream that starts up to 1.0 s in only loses the word that was cut.
  const atLimit = start({ currentTime: 1.0 });
  assert.equal(atLimit.t, 1.0);
  assert.equal(atLimit.fromStart, true, "1.0 s is inside");
  assert.equal(start({ currentTime: 1.05 }).fromStart, false, "1.05 s is outside");
  assert.equal(start({ currentTime: 0.6 }).fromStart, true, "anything below is inside");
  // what counts is where the audio began, not where the capture was built: a first buffer that ends at 1.3 s began at 1.13 s
  assert.equal(start({ currentTime: 0.9 }, (page) => { page.video.currentTime = 1.3 - BUFFER_SEC; }).fromStart, false);

  // the browser kept the context suspended: the first callback only comes when the video is at 4 s
  const late = start({ currentTime: 0.2 }, (page) => { page.video.currentTime = 4 - BUFFER_SEC; });
  assert.equal(late.fromStart, false);
  near(late.t, 4 - BUFFER_SEC, "heard from one buffer before the first callback");

  // a silent lead-in does not move the start: the capture was listening from 0.2 s on
  const quietFirst = tapped(t, { currentTime: 0.2 });
  for (let i = 0; i < 20; i++) quietFirst.play(QUIET);
  quietFirst.play(LOUD);
  assert.deepEqual(quietFirst.frames[0]!.start && { ...quietFirst.frames[0]!.start, t: Math.round(quietFirst.frames[0]!.start.t * 10) / 10 }, { t: 0.2, fromStart: true });
  assert.deepEqual(quietFirst.gaveUp, [], "a late first sound is not a seek");
});

test("a frame's time lies inside its buffer and follows the playback rate", (t) => {
  const page = tapped(t, { currentTime: 10 });
  page.play(LOUD);
  const now1 = page.video.currentTime;
  near(now1, 10 + BUFFER_SEC, "video time after one buffer");
  assert.equal(page.frames.length, 1);
  near(page.frames[0]!.t, now1 - (BUFFER - 2400) / RATE, "the frame ends 1696 samples before the buffer does");
  page.play(LOUD);
  const now2 = page.video.currentTime;
  // 1696 samples carried over: the next frames end at sample 704 and 3104 of this buffer
  near(page.frames[1]!.t, now2 - (BUFFER - 704) / RATE, "second frame");
  near(page.frames[2]!.t, now2 - (BUFFER - 3104) / RATE, "third frame");
  assert.ok(page.frames[1]!.t > now1 && page.frames[2]!.t < now2);

  const fast = tapped(t, { currentTime: 10, playbackRate: 2 });
  fast.play(LOUD);
  near(fast.video.currentTime, 10 + 2 * BUFFER_SEC, "at double speed a buffer covers twice the video time");
  near(fast.frames[0]!.t, fast.video.currentTime - (2 * (BUFFER - 2400)) / RATE, "and so does the rest of the buffer behind the frame");
  assert.ok(fast.frames[0]!.t > 10 && fast.frames[0]!.t < fast.video.currentTime);
  for (let i = 0; i < 20; i++) fast.play(LOUD);
  assert.deepEqual(fast.gaveUp, [], "playing at double speed is not a seek");
  const times = fast.frames.map((f) => f.t);
  for (let i = 1; i < times.length; i++) near(times[i]! - times[i - 1]!, 0.2, "100 ms of audio = 200 ms of video");
});

test("the video time jumping back gives up with 'jump', and the tap goes deaf until it is closed", (t) => {
  const page = tapped(t, { currentTime: 3 });
  page.play(LOUD, 2400);
  page.play(LOUD, 2400);
  page.video.currentTime -= 0.9 + 0.1; // 0.9 s back (plus the 0.1 s the next buffer adds): replaying a moment is tolerated
  page.play(LOUD, 2400);
  assert.deepEqual(page.gaveUp, []);
  const sent = page.frames.length;
  const before = page.video.currentTime;
  page.video.currentTime -= 1.5 + 0.1;
  page.play(LOUD, 2400);
  assert.deepEqual(page.gaveUp, ["jump"]);
  // the caller needs this to tell a loop (the video was at its end) from a viewer who went back
  assert.deepEqual(page.heardTo, [before], "and says how far the video had played BEFORE the jump, not where it is now");
  page.play(LOUD, 2400);
  page.play(LOUD, 2400);
  assert.deepEqual(page.gaveUp, ["jump"], "said once");
  assert.equal(page.frames.length, sent, "the tap itself sends nothing more, not even an end: the caller decides");

  const lastT = page.frames.at(-1)!.t;
  page.tap.close("failed");
  assert.deepEqual(page.frames.slice(sent), [{ itemId: "x:1", seq: sent, pcm: "", t: lastT, end: "failed" }]);
});

test("a forward jump gives up with 'seek'; a lost buffer with 'drops'", (t) => {
  const seek = tapped(t);
  seek.play(LOUD);
  seek.play(LOUD);
  seek.video.currentTime += 1.4; // the main thread was busy for a moment: not a seek
  seek.play(LOUD);
  assert.deepEqual(seek.gaveUp, []);
  const playedTo = seek.video.currentTime;
  seek.video.currentTime += 5;
  seek.play(LOUD);
  assert.deepEqual(seek.gaveUp, ["seek"]);
  assert.deepEqual(seek.heardTo, [playedTo]);
  const sent = seek.frames.length;
  seek.play(LOUD);
  assert.equal(seek.frames.length, sent);

  const drops = tapped(t);
  drops.play(LOUD);
  drops.play(LOUD);
  assert.deepEqual(drops.gaveUp, []);
  drops.loseBuffer(); // playbackTime is two buffers after the last one
  drops.play(LOUD);
  assert.deepEqual(drops.gaveUp, ["drops"]);
  const before = drops.frames.length;
  drops.play(LOUD);
  assert.equal(drops.frames.length, before, "a run with a hole is not continued");
});

test("how far the video may run ahead before it is a seek grows with the playback rate, and never shrinks below normal speed", (t) => {
  // Chrome's fastest: one buffer of audio is 2.73 s of video, far more than the 1.67 s that is the limit at normal speed
  const fast = tapped(t, { playbackRate: 16 });
  for (let i = 0; i < 20; i++) fast.play(LOUD);
  assert.deepEqual(fast.gaveUp, [], "sixteen times the speed is not a seek");
  assert.equal(fast.frames.length, 34, "and every frame went out");
  fast.video.currentTime += 1.4; // 2.73 + 1.4 s: still inside the 1.5 s of slack
  fast.play(LOUD);
  assert.deepEqual(fast.gaveUp, []);
  fast.video.currentTime += 2; // 2.73 + 2 s: more than the speed explains
  fast.play(LOUD);
  assert.deepEqual(fast.gaveUp, ["seek"], "a real seek is still seen at that speed");

  // at half speed a buffer is only 0.085 s of video, but the slack stays what it is at normal speed (0.171 + 1.5 s)
  const slow = tapped(t, { playbackRate: 0.5 });
  slow.play(LOUD);
  slow.play(LOUD);
  slow.video.currentTime += 1.55; // moved 1.635 s
  slow.play(LOUD);
  assert.deepEqual(slow.gaveUp, []);
  slow.video.currentTime += 1.7; // moved 1.785 s
  slow.play(LOUD);
  assert.deepEqual(slow.gaveUp, ["seek"]);
});

test("a sink that says no: 'refused', no end frame, the context is closed", (t) => {
  let seen = 0;
  const page = tapped(t, {}, () => ++seen < 3);
  page.play(QUIET, 2400);
  page.play(QUIET, 2400);
  page.play(QUIET, 2400);
  page.play(QUIET, 2400);
  page.play(LOUD, 2400); // four frames of pre-roll + this one are due; the third answer is "no"
  assert.equal(page.frames.length, 3, "nothing is offered after the no, not even the rest of the pre-roll");
  assert.deepEqual(page.gaveUp, ["refused"]);
  assert.equal(page.audio.closed, 1);
  assert.equal(page.audio.node.onaudioprocess, null);
  assert.deepEqual(page.audio.disconnected.sort(), ["gain", "processor", "source"]);

  page.tap.close("paused");
  page.tap.close("ended");
  assert.equal(page.frames.length, 3, "no end frame");
  assert.ok(page.frames.every((f) => f.end === undefined));
  assert.equal(page.audio.closed, 1);
  assert.deepEqual(page.gaveUp, ["refused"]);

  const first = tapped(t, {}, () => false);
  first.play(LOUD);
  assert.equal(first.frames.length, 1, "refused at seq 0 (the usual case: this capture is not streamed)");
  assert.deepEqual(first.gaveUp, ["refused"]);

  const throwing = tapped(t, {}, () => { throw new Error("glue bug"); });
  throwing.play(LOUD);
  assert.deepEqual(throwing.gaveUp, ["refused"], "a sink that throws is not asked ten times a second");
  assert.equal(throwing.audio.closed, 1);
});

test("close marks the end exactly once, with the time of the last frame", (t) => {
  const page = tapped(t, { currentTime: 0.2 });
  for (let i = 0; i < 5; i++) page.play(LOUD, 2400);
  const lastT = page.frames.at(-1)!.t;
  page.tap.close("paused");
  assert.equal(page.frames.length, 6);
  assert.deepEqual(page.frames[5], { itemId: "x:1", seq: 5, pcm: "", t: lastT, end: "paused" });
  assert.equal(page.frames[5]!.start, undefined);
  page.tap.close("paused");
  page.tap.close("ended");
  assert.equal(page.frames.length, 6, "idempotent");
  assert.equal(page.audio.closed, 1);
  page.play(LOUD, 2400);
  assert.equal(page.frames.length, 6, "and nothing after the end");
});

test("the frame that was still filling is sent padded with zeros, when it holds 10 ms or more and sound was flowing", (t) => {
  const page = tapped(t, { currentTime: 0.2 });
  page.play(LOUD); // one frame + 1696 samples that wait for the next buffer
  assert.equal(page.frames.length, 1);
  const now = page.video.currentTime;
  page.tap.close("ended");
  assert.equal(page.frames.length, 3);
  const tail = samplesOf(page.frames[1]!);
  assert.equal(page.frames[1]!.pcm.length, 6400, "a whole frame, like every other");
  assert.deepEqual([tail[0], tail[1695], tail[1696], tail[2399]], [3276, 3276, 0, 0]);
  near(page.frames[1]!.t, now, "its sound ends where the last buffer ended");
  assert.deepEqual(page.frames[2], { itemId: "x:1", seq: 2, pcm: "", t: page.frames[1]!.t, end: "ended" });

  const short = tapped(t);
  short.play(LOUD, 2400 + 239); // 239 samples left: not worth a frame
  short.tap.close("paused");
  assert.deepEqual(short.frames.map((f) => f.end), [undefined, "paused"]);

  const silent = tapped(t);
  silent.play(LOUD, 2400);
  for (let i = 0; i < 10; i++) silent.play(QUIET, 2400); // sending has stopped
  silent.play(QUIET, 1000);
  silent.tap.close("paused");
  assert.equal(silent.frames.length, 12, "eleven frames and the end: silence is not padded and sent");
  assert.equal(silent.frames[11]!.end, "paused");
  assert.equal(silent.frames[11]!.t, silent.frames[10]!.t);
});
