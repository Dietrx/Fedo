import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import type { ScraperSink, VideoFrames } from "@contracts";
import { emitPost } from "../platforms/media";
import { watchVideos } from "../video";
import { setTestGlobals } from "./test-globals";

function player(t: TestContext, encode: () => void = () => {}) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let stop = () => {};
  t.after(() => stop());
  const doc = new EventTarget();
  const post = { dataset: { fedoId: "reddit:t3_clip" }, isConnected: true };
  class Video extends EventTarget {
    paused = false;
    ended = false;
    seeking = false;
    muted = false;
    volume = 0.6;
    playbackRate = 1;
    readyState = 4;
    currentTime = 0;
    currentSrc = "https://example.org/clip.mp4";
    duration = 10;
    videoWidth = 1280;
    videoHeight = 720;
    mozCaptureStream?: () => unknown;
    captureStream?: () => unknown;
    closest() { return post; }
    getBoundingClientRect() { return { top: 0, bottom: 300, height: 300 }; }
  }
  let video = new Video();
  const draws: { width: number; height: number; type?: string; quality?: number }[] = [];
  let intersect = (_ratio: number) => {};
  setTestGlobals(t, {
    document: Object.assign(doc, {
      querySelectorAll: () => [video],
      visibilityState: "visible",
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => ({ drawImage() {} }),
        toBlob(callback: BlobCallback, type?: string, quality?: number) {
          encode();
          draws.push({ width: this.width, height: this.height, type, quality });
          callback(new Blob(["frame"], { type }));
        },
      }),
    }),
    HTMLVideoElement: Video,
    innerHeight: 800,
    IntersectionObserver: class {
      constructor(callback: IntersectionObserverCallback) {
        intersect = (ratio) => callback([{ target: video, intersectionRatio: ratio }] as unknown as IntersectionObserverEntry[], this as unknown as IntersectionObserver);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    },
    FileReader: class {
      result = "data:image/jpeg;base64,ZnJhbWU=";
      onload?: () => void;
      readAsDataURL() { this.onload?.(); }
    },
  });
  const event = (type: string) => {
    const e = new Event(type);
    Object.defineProperty(e, "target", { value: video });
    doc.dispatchEvent(e);
    video.dispatchEvent(new Event(type));
  };
  return {
    get video() { return video; },
    draws, event,
    replaceVideo() { video = new Video(); },
    watch(sink: ScraperSink) {
      emitPost(sink, {
        id: "reddit:t3_clip", platform: "reddit", author: { handle: "" }, text: "", hashtags: [],
        media: [{ type: "video", url: video.currentSrc }], scrapedAt: 0,
      }, post as unknown as HTMLElement);
      stop = watchVideos(sink);
      return stop;
    },
    intersect: (ratio: number) => intersect(ratio),
    playFor(seconds: number) {
      for (let elapsed = 0; elapsed < seconds; elapsed += 0.25) {
        video.currentTime += 0.25;
        t.mock.timers.tick(250);
      }
    },
  };
}

test("frames work without audio, sample real playback over separate ticks and emit once", (t) => {
  const page = player(t);
  const frames: VideoFrames[] = [];
  page.watch({ onItem() {}, onFrames: (result) => frames.push(result) });
  page.intersect(1);
  page.playFor(1);
  assert.equal(page.draws.length, 1);
  assert.deepEqual(page.draws[0], { width: 512, height: 288, type: "image/jpeg", quality: 0.7 });
  assert.equal(frames.length, 0);
  page.playFor(2);
  assert.equal(page.draws.length, 2);
  page.playFor(5);
  assert.deepEqual(frames, [{
    itemId: "reddit:t3_clip", mediaIndex: 0, t: [1, 3, 5, 8],
    frames: Array<string>(4).fill("data:image/jpeg;base64,ZnJhbWU="),
  }]);
  page.video.paused = true;
  page.event("pause");
  page.video.currentTime = 0;
  page.video.paused = false;
  page.event("play");
  page.intersect(1);
  page.playFor(8);
  assert.equal(page.draws.length, 4);

  page.video.paused = true;
  page.event("pause");
  page.replaceVideo();
  page.event("play");
  page.intersect(1);
  page.playFor(8);
  assert.equal(frames.length, 1, "recreating the element does not repeat the media check");
  assert.equal(page.draws.length, 4);
});

test("offscreen playback and seeks do not qualify; a short visible video emits available frames", (t) => {
  const page = player(t);
  const frames: VideoFrames[] = [];
  page.watch({ onItem() {}, onFrames: (result) => frames.push(result) });
  page.intersect(0);
  page.playFor(3);
  assert.equal(page.draws.length, 0);
  page.intersect(1);
  page.playFor(1);
  page.video.seeking = true;
  page.event("seeking");
  page.video.currentTime = 7;
  page.video.seeking = false;
  page.event("seeked");
  assert.equal(frames.length, 0);
  page.playFor(1);
  page.video.ended = true;
  page.event("ended");
  assert.equal(frames.length, 1);
  assert.deepEqual(frames[0]?.t, [4]);
});

test("a cross-origin canvas failure skips frames silently", (t) => {
  let attempts = 0;
  const page = player(t, () => {
    attempts++;
    throw new DOMException("Cross-origin", "SecurityError");
  });
  const frames: VideoFrames[] = [];
  page.watch({ onItem() {}, onFrames: (result) => frames.push(result) });
  page.intersect(1);
  page.playFor(8);
  page.event("ended");
  assert.equal(frames.length, 0);
  assert.equal(attempts, 1);
  assert.equal(page.draws.length, 0);
});

test("Firefox falls back to mozCaptureStream, restores audible playback and closes its route", (t) => {
  const page = player(t);
  const calls: string[] = [];
  const track = { stop: () => calls.push("track stopped") };
  class Stream {
    constructor(private tracks = [track]) {}
    getAudioTracks() { return this.tracks; }
    getTracks() { return this.tracks; }
  }
  const output = {};
  const gain = { gain: { value: 1 }, connect: (destination: unknown) => {
    assert.equal(destination, output);
    calls.push("connected to speakers");
  } };
  setTestGlobals(t, {
    AudioContext: class {
      destination = output;
      createMediaStreamSource(stream: Stream) {
        assert.deepEqual(stream.getAudioTracks(), [track]);
        return { connect: (node: unknown) => assert.equal(node, gain) };
      }
      createGain() { return gain; }
      resume() { return Promise.resolve(); }
      close() { calls.push("closed"); return Promise.resolve(); }
    },
    MediaStream: Stream,
    MediaRecorder: class {
      state = "inactive";
      start() { this.state = "recording"; calls.push("recording"); }
      stop() { this.state = "inactive"; }
    },
  });
  page.video.mozCaptureStream = () => { calls.push("moz capture"); return new Stream(); };
  const stop = page.watch({ onItem() {}, onAudio() {} });
  // two recorders per capture: the first piece, and the one that hears the whole session (see "whole audio" below)
  assert.deepEqual(calls, ["moz capture", "connected to speakers", "recording", "recording"]);
  assert.equal(gain.gain.value, 0.6);
  page.video.muted = true;
  page.event("volumechange");
  assert.equal(gain.gain.value, 0);
  stop();
  assert.ok(calls.includes("closed"));
  assert.ok(calls.includes("track stopped"));
  assert.equal(page.draws.length, 0);
});

/** A Web Audio stand-in whose loudness the test sets; records whether anything was routed to the speakers. */
function fakeAudio(calls: string[], state: { level: number; running: boolean }) {
  const destination = {};
  return class {
    destination = destination;
    get state() { return state.running ? "running" : "suspended"; }
    createMediaStreamSource() {
      return { connect: (node: unknown) => calls.push(node === destination ? "routed to speakers" : "meter"), disconnect() {} };
    }
    createAnalyser() {
      return { fftSize: 0, getFloatTimeDomainData: (out: Float32Array) => out.fill(state.level) };
    }
    async close() { calls.push("meter closed"); }
  };
}

test("standard captureStream takes precedence and keeps Chromium audio routing", (t) => {
  const page = player(t);
  const calls: string[] = [];
  setTestGlobals(t, {
    MediaStream: class {},
    MediaRecorder: class {
      state = "inactive";
      start() { this.state = "recording"; calls.push("recording"); }
      stop() { this.state = "inactive"; }
    },
    AudioContext: fakeAudio(calls, { level: 0.1, running: true }),
  });
  page.video.captureStream = () => { calls.push("standard capture"); return { getAudioTracks: () => [{}] }; };
  page.video.mozCaptureStream = () => { calls.push("moz capture"); };
  page.watch({ onItem() {}, onAudio() {} });
  // The level meter listens in; nothing is ever connected to the speakers (that is Firefox's workaround only).
  assert.deepEqual(calls, ["standard capture", "meter", "recording", "recording"]);
});

test("a piece of audio ends in the first pause after 2.5 s; music without pauses and a suspended meter keep the fixed window", (t) => {
  const page = player(t);
  const calls: string[] = [];
  const audio = { level: 0.1, running: true };
  const stops: number[] = [];
  let clock = 0;
  setTestGlobals(t, {
    MediaStream: class {},
    Blob: class { size = 0; },
    MediaRecorder: class {
      state = "inactive";
      mimeType = "audio/webm";
      onstop?: () => void;
      start() { this.state = "recording"; }
      stop() { this.state = "inactive"; stops.push(clock); this.onstop?.(); }
    },
    AudioContext: fakeAudio(calls, audio),
  });
  page.video.duration = 300;
  page.video.captureStream = () => ({ getAudioTracks: () => [{}] });
  page.watch({ onItem() {}, onAudio() {} });
  const run = (ms: number) => { for (let at = 0; at < ms; at += 100) { clock += 100; page.video.currentTime += 0.1; t.mock.timers.tick(100); } };

  run(2_000);
  audio.level = 0.001; // a pause at 2.0 s: too early, the piece is not 2.5 s long yet
  run(400);
  audio.level = 0.1;
  run(600); // speaking again until 3.0 s
  assert.deepEqual(stops, []);
  audio.level = 0.001; // the next pause
  run(400);
  assert.equal(stops.length, 1);
  assert.ok(stops[0]! >= 3_200 && stops[0]! <= 3_400, `cut at ${stops[0]} ms, in the pause instead of at 4 s`);

  audio.level = 0.1; // music or fast talking: no pause at all → the fixed 8 s window decides
  run(8_100);
  assert.equal(stops.length, 2);
  assert.ok(stops[1]! - stops[0]! >= 7_900, `second piece ran ${stops[1]! - stops[0]!} ms`);

  audio.running = false; // browser suspended the audio context: no level → fixed window, never a cut on "silence"
  audio.level = 0;
  run(7_000);
  assert.equal(stops.length, 2);
  run(1_200);
  assert.equal(stops.length, 3);
});

test("the gap between two words never ends a piece: only a pause does, otherwise the fixed length", (t) => {
  const page = player(t);
  const audio = { level: 0.1, running: true };
  const stops: number[] = [];
  let clock = 0;
  setTestGlobals(t, {
    MediaStream: class {},
    Blob: class { size = 0; },
    MediaRecorder: class {
      state = "inactive";
      mimeType = "audio/webm";
      onstop?: () => void;
      start() { this.state = "recording"; }
      stop() { this.state = "inactive"; stops.push(clock); this.onstop?.(); }
    },
    AudioContext: fakeAudio([], audio),
  });
  page.video.duration = 300;
  page.video.captureStream = () => ({ getAudioTracks: () => [{}] });
  page.watch({ onItem() {}, onAudio() {} });
  const run = (ms: number) => { for (let at = 0; at < ms; at += 100) { clock += 100; page.video.currentTime += 0.1; t.mock.timers.tick(100); } };
  const gap = () => { audio.level = 0.001; run(100); audio.level = 0.1; };

  run(3_000);
  gap(); // 100 ms between two words
  run(900);
  assert.equal(stops.length, 1);
  assert.ok(stops[0]! >= 3_900 && stops[0]! <= 4_100, `first piece ran its fixed 4 s, cut at ${stops[0]} ms`);

  for (let i = 0; i < 7; i++) { run(900); gap(); } // someone talking fast for 7 s, a gap every second
  assert.equal(stops.length, 1, "no cut between words");
  run(1_100);
  assert.equal(stops.length, 2);
  assert.ok(stops[1]! - stops[0]! >= 7_900, `second piece ran ${stops[1]! - stops[0]!} ms`);
});

test("a video that was heard to its end is not listened to again when it loops; the same player with the next post is", (t) => {
  const page = player(t);
  let listening = 0;
  const ends: boolean[] = [];
  setTestGlobals(t, {
    MediaStream: class {},
    Blob: class { size = 0; },
    MediaRecorder: class {
      state = "inactive";
      mimeType = "audio/webm";
      onstop?: () => void;
      start() { this.state = "recording"; }
      stop() { this.state = "inactive"; this.onstop?.(); }
    },
    AudioContext: fakeAudio([], { level: 0.1, running: true }),
  });
  page.video.duration = 5.5;
  page.video.captureStream = () => { listening++; return { getAudioTracks: () => [{}] }; };
  page.watch({ onItem() {}, onAudio: (chunk) => { if (chunk.ended) ends.push(true); } });
  assert.equal(listening, 1);

  for (let at = 0; at < 5_500; at += 100) { page.video.currentTime += 0.1; t.mock.timers.tick(100); }
  page.video.currentTime = 0.2; // the feed starts the video over (no "ended" event, the time just jumps back)
  t.mock.timers.tick(6_600); // the second piece (from 4 s) runs out
  assert.deepEqual(ends, [true], "the loop closes the video");
  page.event("play");
  for (let at = 0; at < 3_000; at += 100) { page.video.currentTime += 0.1; t.mock.timers.tick(100); }
  assert.equal(listening, 1, "the second round is not listened to");

  // the feed reuses the player for the next post
  page.video.closest = (() => ({ dataset: { fedoId: "reddit:t3_next" }, isConnected: true })) as typeof page.video.closest;
  page.event("play");
  assert.equal(listening, 2);
});

test("unsupported capture is reported once per item across play events and player replacement", (t) => {
  const page = player(t);
  const unavailable: string[] = [];
  setTestGlobals(t, { MediaRecorder: undefined });
  page.watch({ onItem() {}, onAudioUnavailable: (id) => unavailable.push(id) });
  page.event("play");
  page.intersect(1);
  page.replaceVideo();
  page.event("play");
  page.intersect(1);
  assert.deepEqual(unavailable, ["reddit:t3_clip"]);
});

test("missing stream APIs are reported once per item", (t) => {
  const page = player(t);
  const unavailable: string[] = [];
  setTestGlobals(t, { MediaRecorder: class {} });
  page.watch({ onItem() {}, onAudio() {}, onAudioUnavailable: (id) => unavailable.push(id) });
  page.event("play");
  assert.deepEqual(unavailable, ["reddit:t3_clip"]);
});

test("empty audio tracks can recover, while a thrown capture is reported once", (t) => {
  const page = player(t);
  const unavailable: string[] = [];
  setTestGlobals(t, { MediaRecorder: class {} });
  page.video.muted = true;
  page.video.captureStream = () => ({ getAudioTracks: () => [] });
  page.watch({ onItem() {}, onAudio() {}, onAudioUnavailable: (id) => unavailable.push(id) });
  page.event("play");
  assert.deepEqual(unavailable, []);

  page.video.captureStream = () => { throw new DOMException("Capture unavailable", "NotSupportedError"); };
  page.event("play");
  page.intersect(1);
  assert.deepEqual(unavailable, ["reddit:t3_clip"]);
});

test("a video that had no audio track yet is listened to as soon as it has one, without another play event", (t) => {
  const page = player(t);
  const calls: string[] = [];
  setTestGlobals(t, {
    MediaStream: class {},
    MediaRecorder: class {
      state = "inactive";
      start() { this.state = "recording"; calls.push("recording"); }
      stop() { this.state = "inactive"; }
    },
  });
  let tracks: unknown[] = [];
  page.video.captureStream = () => ({ getAudioTracks: () => tracks });
  page.watch({ onItem() {}, onAudio() {} });
  assert.deepEqual(calls, [], "still loading: nothing to record");
  t.mock.timers.tick(1_000);
  assert.deepEqual(calls, []);
  tracks = [{}]; // the player finished loading
  t.mock.timers.tick(500);
  assert.deepEqual(calls, ["recording", "recording"], "the first piece and the whole-session recorder");
  t.mock.timers.tick(5_000);
  assert.deepEqual(calls, ["recording", "recording"], "one capture, the retry stops once it started");
});

test("retrying stops when the video is paused, and gives up after 20 s", (t) => {
  const page = player(t);
  let attempts = 0;
  setTestGlobals(t, { MediaStream: class {}, MediaRecorder: class {} });
  page.video.captureStream = () => { attempts++; return { getAudioTracks: () => [] }; };
  page.watch({ onItem() {}, onAudio() {} });
  // the mocked clock runs timers that were due at the start of a tick → advance in retry-sized steps
  const wait = (ms: number) => { for (let at = 0; at < ms; at += 500) t.mock.timers.tick(500); };
  wait(2_000);
  const whilePlaying = attempts;
  assert.ok(whilePlaying >= 4, `tried ${whilePlaying} times in 2 s`);
  page.video.paused = true;
  page.event("pause");
  wait(5_000);
  assert.equal(attempts, whilePlaying, "a paused video is left alone");

  page.video.paused = false;
  page.event("play");
  wait(60_000);
  const total = attempts;
  wait(60_000);
  assert.equal(attempts, total, "no endless polling");
  assert.ok(total - whilePlaying <= 42, `gave up after ${total - whilePlaying} more tries`);
});

test("text frames: first at 1.5 s, then every 5 s, each handed out at once, eight per video, one pass", (t) => {
  const page = player(t);
  page.video.duration = 300;
  const text: VideoFrames[] = [];
  const check: VideoFrames[] = [];
  page.watch({ onItem() {}, onFrames: (f) => check.push(f), onTextFrames: (f) => text.push(f) });
  page.intersect(1);
  page.playFor(1.25);
  assert.equal(text.length, 0, "nothing before 1.5 s");
  page.playFor(0.75);
  assert.equal(text.length, 1);
  assert.deepEqual({ ...text[0], t: undefined }, { itemId: "reddit:t3_clip", mediaIndex: 0, frames: ["data:image/jpeg;base64,ZnJhbWU="], t: undefined });
  assert.ok(text[0]!.t[0]! >= 1.5 && text[0]!.t[0]! <= 2, `first frame at ${text[0]!.t[0]} s`);
  assert.ok(page.draws.some((d) => d.width === 640 && d.height === 360 && d.quality === 0.8), "larger than the AI-check frames");
  page.playFor(5);
  assert.equal(text.length, 2);
  assert.ok(text[1]!.t[0]! - text[0]!.t[0]! >= 5);
  page.playFor(60);
  assert.equal(text.length, 8, "a long video stops at eight frames");
  assert.equal(check.length, 1, "the AI-check set is still sent once, untouched");

  // a looping player starts over: nothing more to read
  page.video.currentTime = 0;
  page.playFor(20);
  assert.equal(text.length, 8);
});

test("text frames: only when the glue asks for them", (t) => {
  const page = player(t);
  const check: VideoFrames[] = [];
  page.watch({ onItem() {}, onFrames: (f) => check.push(f) });
  page.intersect(1);
  page.playFor(9);
  assert.equal(page.draws.length, 4, "old glue: exactly the four AI-check frames, no extra drawing");
});

test("text frames: a paused video is left alone", (t) => {
  const other = player(t);
  const text: VideoFrames[] = [];
  other.watch({ onItem() {}, onTextFrames: (f) => text.push(f) });
  other.intersect(1);
  other.playFor(2);
  assert.equal(text.length, 1);
  other.video.paused = true;
  other.event("pause");
  other.video.currentTime = 30;
  other.playFor(10);
  assert.equal(text.length, 1);
});

test("stills only when something may leave the browser: Local mode (networkAllowed false) draws no frame and calls neither onFrames nor onTextFrames", (t) => {
  const page = player(t);
  page.video.duration = 60;
  const check: VideoFrames[] = [];
  const text: VideoFrames[] = [];
  page.watch({ onItem() {}, networkAllowed: () => false, onFrames: (f) => check.push(f), onTextFrames: (f) => text.push(f) });
  page.intersect(1);
  page.playFor(12);
  assert.deepEqual([check.length, text.length, page.draws.length], [0, 0, 0], "nothing drawn, nothing encoded, nothing handed out");
  // the tab is hidden and shown again: still nothing
  const doc = globalThis.document as unknown as EventTarget & { hidden?: boolean };
  doc.hidden = true;
  doc.dispatchEvent(new Event("visibilitychange"));
  doc.hidden = false;
  doc.dispatchEvent(new Event("visibilitychange"));
  page.playFor(6);
  assert.deepEqual([check.length, text.length, page.draws.length], [0, 0, 0]);
});

test("stills in Cloud mode (networkAllowed true) as before: the AI-check set and the text frames reach the sink", (t) => {
  const page = player(t);
  page.video.duration = 60;
  const check: VideoFrames[] = [];
  const text: VideoFrames[] = [];
  page.watch({ onItem() {}, networkAllowed: () => true, onFrames: (f) => check.push(f), onTextFrames: (f) => text.push(f) });
  page.intersect(1);
  page.playFor(12);
  assert.equal(check.length, 1);
  assert.ok(text.length >= 2, `text frames: ${text.length}`);
  assert.ok(page.draws.length > 0);
});

// ── v0.5: live frames next to the recorder (scraper/audio-pcm.ts) ─────────────────────────────────────────
// (imports are hoisted; they stand here so that everything above this line is exactly what it was)
import type { AudioChunk, AudioFrame } from "@contracts";

/**
 * Web Audio for both listeners: the level meter (a default context with an analyser) and the live tap (a 24 kHz
 * context with a ScriptProcessorNode). Remembers every context that was built and what reached the speakers.
 */
function liveAudio() {
  const speakers = {};
  const audio = {
    level: 0.1,
    /** the sample rate each context was asked for; undefined = a default context (meter, Firefox route) */
    contexts: [] as (number | undefined)[],
    closed: [] as (number | undefined)[],
    speakers: [] as string[],
    processor: undefined as { onaudioprocess: ((e: unknown) => void) | null } | undefined,
    playback: 0,
    /** 100 ms of sound at the current level reach the tap */
    hear() {
      audio.playback += 0.1;
      audio.processor?.onaudioprocess?.({ playbackTime: audio.playback, inputBuffer: { getChannelData: () => new Float32Array(2400).fill(audio.level) } });
    },
  };
  const Context = class {
    destination = speakers;
    sampleRate: number;
    state = "running";
    private asked: number | undefined;
    constructor(options?: { sampleRate?: number }) {
      this.asked = options?.sampleRate;
      this.sampleRate = options?.sampleRate ?? 48_000;
      audio.contexts.push(this.asked);
    }
    createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
    createAnalyser() { return { fftSize: 0, getFloatTimeDomainData: (out: Float32Array) => out.fill(audio.level) }; }
    createScriptProcessor() {
      audio.processor = { onaudioprocess: null };
      return Object.assign(audio.processor, { connect() {}, disconnect() {} });
    }
    createGain() {
      const gain = { value: 1 };
      return { gain, connect: (to: unknown) => { if (to === speakers) audio.speakers.push(`gain ${gain.value}`); }, disconnect() {} };
    }
    resume() { return Promise.resolve(); }
    close() { audio.closed.push(this.asked); return Promise.resolve(); }
  };
  return { Context, audio };
}

/**
 * A playing Chromium video whose sink wants live frames. `seen` is the order in which the sink got the things that
 * matter here: the end of the frames and the pieces of the recorder.
 * decode: the recorder's pieces are real (decodable, loud) instead of empty, so they reach onAudio with audio in them.
 * failRecorder: the n-th MediaRecorder throws when it is started. noRecorderFrom: from the n-th on, none can even be built.
 * Recorders are counted as they are built: 1 = the first piece, 2 = the one that hears the whole session, 3 = the second piece, …
 * frames: false = a sink without onAudioFrame (the glue as it ships: no live tap). slowDecode: the n-th decoding takes a few turns longer.
 * silent: asked at every decoding; true = what was recorded holds no sound (a muted stretch).
 * muted (Contra): the player is muted when the scraper starts, as X starts every video.
 */
function live(t: TestContext, opts: { answer?: (frame: AudioFrame) => boolean | void; allowed?: () => boolean; decode?: boolean; failRecorder?: number; noRecorderFrom?: number; frames?: boolean; slowDecode?: number; silent?: () => boolean; muted?: boolean } = {}) {
  const page = player(t);
  if (opts.muted) page.video.muted = true;
  /** Contra: every onListening call (item id), and every reason given with onAudioUnavailable */
  const listened: string[] = [];
  const reasons: (string | undefined)[] = [];
  const { Context, audio } = liveAudio();
  const frames: AudioFrame[] = [];
  const pieces: AudioChunk[] = [];
  /** the chunks with `whole: true`, kept apart from the pieces */
  const wholes: AudioChunk[] = [];
  const seen: string[] = [];
  const unavailable: string[] = [];
  const stops: number[] = [];
  /** every MediaRecorder that was built, in order */
  const built: { state: string }[] = [];
  let clock = 0;
  let listening = 0;
  let recorders = 0;
  let decodes = 0;
  setTestGlobals(t, {
    MediaStream: class {},
    Blob: opts.decode ? class { size = 1; arrayBuffer() { return Promise.resolve(new ArrayBuffer(8)); } } : class { size = 0; },
    MediaRecorder: class {
      state = "inactive";
      mimeType = "audio/webm";
      onstop?: () => void;
      ondataavailable?: (e: { data: { size: number } }) => void;
      private n = ++recorders;
      constructor() {
        if (opts.noRecorderFrom && this.n >= opts.noRecorderFrom) throw new DOMException("no recorder", "NotSupportedError");
        built.push(this);
      }
      start() {
        if (this.n === opts.failRecorder) throw new DOMException("recorder broke", "InvalidStateError");
        this.state = "recording";
      }
      stop() { this.state = "inactive"; stops.push(clock); this.ondataavailable?.({ data: { size: 1 } }); this.onstop?.(); }
    },
    AudioContext: Context,
    OfflineAudioContext: class {
      decodeAudioData() {
        const decoded = { length: 1600, numberOfChannels: 1, getChannelData: () => new Float32Array(1600).fill(opts.silent?.() ? 0 : 0.1) };
        if (++decodes !== opts.slowDecode) return Promise.resolve(decoded);
        return new Promise((resolve) => setImmediate(() => setImmediate(() => resolve(decoded))));
      }
    },
  });
  page.video.duration = 300;
  page.video.captureStream = () => { listening++; return { getAudioTracks: () => [{}] }; };
  const stop = page.watch({
    onItem() {},
    onAudio: (chunk) => {
      if (chunk.whole) { wholes.push(chunk); seen.push("whole"); return; }
      pieces.push(chunk);
      seen.push(chunk.ended ? "piece ended" : "piece");
    },
    ...(opts.frames === false ? {} : { onAudioFrame: (frame: AudioFrame) => { frames.push(frame); if (frame.end) seen.push(`frames ${frame.end}`); return opts.answer?.(frame); } }),
    onAudioUnavailable: (id, why) => { unavailable.push(id); reasons.push(why); },
    onListening: (id) => { listened.push(id); },
    ...(opts.allowed ? { networkAllowed: opts.allowed } : {}),
  });
  return {
    page, audio, frames, pieces, wholes, seen, unavailable, stops, built, stop, listened, reasons,
    get listening() { return listening; },
    /** The video plays on in 100 ms steps: its time moves, the tap hears (unless `sound` is false), the timers run. */
    run(ms: number, sound = true) {
      for (let at = 0; at < ms; at += 100) {
        clock += 100;
        page.video.currentTime += 0.1;
        if (sound) audio.hear();
        t.mock.timers.tick(100);
      }
    },
    /** lets the recorder's asynchronous decoding finish (only setTimeout is mocked) */
    settle: () => new Promise<void>((resolve) => setImmediate(resolve)),
    /** the same for a chain of decodings (a slow last piece, then the whole session) */
    async settleAll() { for (let i = 0; i < 6; i++) await new Promise<void>((resolve) => setImmediate(resolve)); },
    pause() { page.video.paused = true; page.event("pause"); },
    play() { page.video.paused = false; page.event("play"); },
  };
}

test("live frames: an old glue without onAudioFrame gets no tap and no second AudioContext", (t) => {
  const page = player(t);
  const { Context, audio } = liveAudio();
  setTestGlobals(t, { MediaStream: class {}, MediaRecorder: class { state = "inactive"; start() { this.state = "recording"; } stop() {} }, AudioContext: Context });
  page.video.captureStream = () => ({ getAudioTracks: () => [{}] });
  page.watch({ onItem() {}, onAudio() {} });
  assert.deepEqual(audio.contexts, [undefined], "the level meter only");
  assert.equal(audio.processor, undefined);
  assert.deepEqual(audio.speakers, []);
});

test("live frames: in Local mode (networkAllowed false) no AudioContext is built at all", (t) => {
  const video = live(t, { allowed: () => false });
  video.run(1_000);
  // Contra: Local mode captures nothing (before: the recorder and its level meter ran, and only the upload was refused)
  assert.deepEqual(video.audio.contexts, [], "neither the level meter nor the tap");
  assert.equal(video.audio.processor, undefined);
  assert.deepEqual(video.frames, []);
});

test("live frames: Firefox (mozCaptureStream) gets no tap", (t) => {
  const page = player(t);
  const { Context, audio } = liveAudio();
  const track = { stop() {} };
  class Stream {
    getAudioTracks() { return [track]; }
    getTracks() { return [track]; }
  }
  setTestGlobals(t, { AudioContext: Context, MediaStream: Stream, MediaRecorder: class { state = "inactive"; start() { this.state = "recording"; } stop() {} } });
  page.video.mozCaptureStream = () => new Stream();
  const frames: AudioFrame[] = [];
  page.watch({ onItem() {}, onAudio() {}, onAudioFrame: (frame) => { frames.push(frame); } });
  audio.hear();
  assert.deepEqual(audio.contexts, [undefined], "only the context that routes Firefox's playback");
  assert.equal(audio.processor, undefined);
  assert.deepEqual(audio.speakers, ["gain 0.6"], "and that one plays the video at its own volume, as before");
  assert.deepEqual(frames, []);
});

test("live frames: flow next to the recorder without a sound of their own; a pause ends them BEFORE the last piece", (t) => {
  const video = live(t);
  assert.deepEqual(video.audio.contexts, [undefined, 24_000], "the meter's context and the tap's own at 24 kHz");
  assert.deepEqual(video.audio.speakers, ["gain 0"], "the tap's only way to the speakers is silent");
  video.run(1_000);
  assert.equal(video.frames.length, 10, "ten frames per second of sound");
  assert.deepEqual(video.frames.map((f) => f.seq), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.ok(video.frames.every((f) => f.itemId === "reddit:t3_clip" && f.pcm.length === 6400 && !f.end));
  assert.deepEqual(video.frames[0]!.start, { t: 0, fromStart: true });
  assert.deepEqual(video.seen, []);

  video.pause();
  assert.deepEqual(video.seen, ["frames paused", "piece ended"]);
  assert.deepEqual(video.frames.at(-1), { itemId: "reddit:t3_clip", seq: 10, pcm: "", t: video.frames[9]!.t, end: "paused" });
  assert.deepEqual(video.audio.closed.sort(), [24_000, undefined].sort(), "both contexts are closed");
  video.audio.hear();
  assert.equal(video.frames.length, 11, "nothing after the end");
});

test("live frames: scrolling the video below 50 % ends them with 'paused'", (t) => {
  const video = live(t);
  video.run(500);
  video.page.intersect(0.2);
  assert.deepEqual(video.seen, ["frames paused", "piece ended"]);
});

test("live frames: stopping the scraper ends them with 'paused'", (t) => {
  const video = live(t);
  video.run(500);
  video.stop();
  assert.deepEqual(video.seen, ["frames paused"], "a teardown is not the end of the video");
});

test("live frames: the 'ended' event, or a pause at the very end, ends them with 'ended'", (t) => {
  const video = live(t);
  video.run(500);
  video.page.event("ended");
  assert.deepEqual(video.seen, ["frames ended", "piece ended"]);

  video.play();
  video.run(500);
  // browsers fire "pause" first when a video runs out; by then video.ended is already true
  video.page.video.ended = true;
  video.pause();
  assert.deepEqual(video.seen, ["frames ended", "piece ended", "frames ended", "piece ended"]);
  video.page.event("ended");
  assert.equal(video.seen.length, 4, "the event that follows finds nothing left to stop");
});

test("live frames: a video that ran out without an event ends them when the recorder notices, before the last piece", (t) => {
  const video = live(t);
  video.run(2_000);
  video.page.video.ended = true;
  video.run(1_900, false);
  assert.deepEqual(video.seen, []);
  video.run(200, false); // the first piece's 4 s are over
  assert.deepEqual(video.seen, ["frames ended", "piece ended"]);
});

test("live frames: the time jumping back to the start is the end, at once, and the second round is not listened to", (t) => {
  const video = live(t);
  video.page.video.duration = 5.5;
  video.run(5_500);
  assert.deepEqual(video.seen, []);
  video.page.video.currentTime = 0.2; // the feed starts the video over: no "ended" event, the time just jumps
  video.run(100);
  assert.deepEqual(video.seen, ["frames ended", "piece ended"], "without waiting for the running piece to run out");
  assert.equal(video.frames.at(-1)!.end, "ended");
  assert.deepEqual([video.pieces[0]!.t1, video.pieces[0]!.ended], [5.5, true], "the last piece ends at the video's end, as before");
  const sent = video.frames.length;

  video.run(3_000);
  video.play();
  video.run(3_000);
  assert.equal(video.listening, 1, "heard to the end: not captured again");
  assert.equal(video.frames.length, sent);
  assert.deepEqual(video.audio.contexts, [undefined, 24_000]);
  assert.deepEqual(video.seen, ["frames ended", "piece ended"]);
});

test("live frames: a clip shorter than its first piece that starts over is closed, keeps its audio, and is not listened to again", async (t) => {
  const video = live(t, { decode: true });
  video.page.video.duration = 3;
  video.run(3_000);
  // The recorder's own check (a piece that ends before it began) cannot see this loop: the piece began at 0 s and the
  // video is now at 0.3 s. Only the tap knows that the 3 s in between were the whole clip.
  video.page.video.currentTime = 0.2;
  video.run(100);
  await video.settle();
  assert.deepEqual(video.seen, ["frames ended", "piece ended"]);
  assert.equal(video.pieces.length, 1);
  const piece = video.pieces[0]!;
  assert.deepEqual([piece.t0, piece.t1, piece.ended], [0, 3, true], "the last piece is the whole clip, up to the video's end");
  assert.ok(piece.audio.length > 0, "with its audio: while the frames are streamed this WAV is the only copy for a fallback");

  video.play();
  video.run(3_000);
  await video.settle();
  assert.equal(video.listening, 1, "the second round is not listened to");
  assert.deepEqual(video.seen, ["frames ended", "piece ended"]);
});

test("live frames: a viewer going back to the start is not a loop: the frames end with 'failed', the recorder keeps listening", async (t) => {
  const video = live(t, { decode: true }); // a 300 s video
  video.run(3_000);
  video.page.video.currentTime = 0.2; // scrubbed back at 3 s: the video was nowhere near its end
  video.run(100);
  assert.deepEqual(video.seen, ["frames failed"], "the run of frames is broken, but the video is not over");
  const sent = video.frames.length;

  video.run(25_000);
  await video.settle();
  assert.equal(video.frames.length, sent, "no more frames for this capture");
  assert.deepEqual(video.seen, ["frames failed", "piece", "piece", "piece", "piece"], "the pieces go on as they did before there were frames");
  assert.deepEqual(video.pieces.map((p) => [Math.round(p.t0 * 10) / 10, Math.round(p.t1 * 10) / 10]), [[0, 1.2], [1.2, 9.2], [9.2, 17.2], [17.2, 25.2]]);
  assert.ok(video.pieces.every((p) => p.audio.length > 0 && !p.ended));

  video.pause();
  video.play();
  video.run(500);
  assert.equal(video.listening, 2, "and the video was not marked as heard to the end: the next play listens again");
});

test("live frames: going back before the tap heard any sound changes nothing for the recorder either", async (t) => {
  const video = live(t, { decode: true });
  video.audio.level = 0; // a quiet intro: the tap is listening but has sent nothing
  video.run(3_000);
  video.page.video.currentTime = 0.2;
  video.run(100);
  video.audio.level = 0.1;
  video.run(9_000);
  await video.settle();
  assert.deepEqual(video.frames, [], "nothing was streamed, so there is no end to mark, and the deaf tap stays deaf");
  assert.deepEqual(video.seen, ["piece", "piece"], "the capture is still running");
  assert.equal(video.listening, 1);
});

// What makes a jump back "the feed started the video over": it left from the video's last second AND landed in its first.
test("live frames: a jump to the start from 1.3 s before the end is a viewer going back, not a loop", (t) => {
  const video = live(t);
  video.page.video.duration = 10;
  video.run(8_700);
  video.page.video.currentTime = 0.2;
  video.run(100);
  assert.deepEqual(video.seen, ["frames failed"], "the frames end, the capture goes on");
});

test("live frames: a jump from the video's end into its middle is not a loop", (t) => {
  const video = live(t);
  video.page.video.duration = 10;
  video.run(9_500);
  video.page.video.currentTime = 2;
  video.run(100);
  assert.deepEqual(video.seen, ["frames failed"]);
});

test("live frames: a jump to the start from 0.8 s before the end is a loop", (t) => {
  const video = live(t);
  video.page.video.duration = 10;
  video.run(9_200); // players seldom reach the exact length before they start over
  video.page.video.currentTime = 0.2;
  video.run(100);
  assert.deepEqual(video.seen, ["frames ended", "piece ended"]);
  assert.deepEqual([video.pieces[0]!.t1, video.pieces[0]!.ended], [10, true], "the last piece ends at the video's end");
  video.play();
  video.run(1_000);
  assert.equal(video.listening, 1, "heard to the end");
});

test("live frames: without a known length a jump back to the start is never taken for a loop", (t) => {
  const video = live(t);
  video.page.video.duration = NaN; // a stream: there is no end the video could have been at
  video.run(3_000);
  video.page.video.currentTime = 0.2;
  video.run(100);
  assert.deepEqual(video.seen, ["frames failed"]);
  video.pause();
  video.play();
  video.run(500);
  assert.equal(video.listening, 2);
});

test("live frames: a seek ends them with 'failed' while the recorder goes on; the next play starts a new run", (t) => {
  const video = live(t);
  video.run(5_000);
  video.page.video.currentTime = 2; // back into the middle
  video.run(100);
  assert.deepEqual(video.seen, ["frames failed"]);
  const sent = video.frames.length;
  video.run(2_000);
  assert.equal(video.frames.length, sent, "no more frames for this capture");
  assert.deepEqual(video.seen, ["frames failed"], "the capture itself is still running");
  video.pause();
  assert.deepEqual(video.seen, ["frames failed", "piece ended"], "the pieces went on, and the frames end only once");

  video.play();
  video.run(500);
  assert.equal(video.listening, 2);
  const again = video.frames.slice(sent);
  assert.deepEqual(again.map((f) => f.seq), [0, 1, 2, 3, 4], "a new capture counts from 0");
  assert.equal(again[0]!.start!.fromStart, false, "it began in the middle of the video");
  assert.ok(again[0]!.start!.t > 4);
  video.page.video.currentTime += 30; // forward this time
  video.run(100);
  assert.deepEqual(video.seen, ["frames failed", "piece ended", "frames failed"]);
});

test("live frames: a sink that returns false gets no more frames; the pieces and the pause cut go on untouched", async (t) => {
  const video = live(t, { decode: true, answer: () => false });
  video.run(3_000);
  assert.equal(video.frames.length, 1, "asked once, at seq 0");
  assert.deepEqual(video.audio.closed, [24_000], "the tap's context is closed, the meter's stays");
  video.audio.level = 0.001; // a pause between two sentences
  video.run(400);
  assert.equal(video.stops.length, 1);
  assert.ok(video.stops[0]! >= 3_200 && video.stops[0]! <= 3_400, `cut at ${video.stops[0]} ms, in the pause instead of at 4 s`);
  await video.settle();
  assert.deepEqual(video.seen, ["piece"]);
  assert.ok(video.pieces[0]!.audio.length > 0 && !video.pieces[0]!.ended);

  video.audio.level = 0.1;
  video.run(2_000);
  video.pause();
  await video.settle();
  assert.equal(video.frames.length, 1, "no further frame and no end frame");
  assert.deepEqual(video.seen, ["piece", "piece ended"]);
  assert.ok(video.pieces[1]!.audio.length > 0, "the last piece carries its audio");
});

test("live frames: Local mode switched on while a video plays → the sink is not called again, not even with an end", (t) => {
  let allowed = true;
  const video = live(t, { allowed: () => allowed });
  video.run(1_000);
  assert.equal(video.frames.length, 10);
  allowed = false;
  video.run(500);
  assert.equal(video.frames.length, 10);
  assert.deepEqual(video.audio.closed, [24_000], "the tap is gone");
  video.pause();
  assert.deepEqual(video.seen, ["piece ended"]);
  assert.equal(video.frames.length, 10);
});

test("live frames: a recorder that breaks ends them with 'failed'", (t) => {
  const video = live(t, { failRecorder: 3 });
  video.run(4_100); // the first piece ends at 4 s; the recorder for the second one (the third that is built) does not start
  assert.deepEqual(video.seen, ["frames failed"]);
  assert.deepEqual(video.unavailable, ["reddit:t3_clip"]);
  const sent = video.frames.length;
  video.run(500);
  assert.equal(video.frames.length, sent);
});

test("live frames: no recorder for the next piece at all ends them with 'failed', not with 'paused'", (t) => {
  const video = live(t, { noRecorderFrom: 3 });
  video.run(4_100); // the first piece ends at 4 s; for the second one neither kind of MediaRecorder can be built
  // 'paused' would keep the live session open for a resume that cannot come; 'failed' hands over to what is left
  assert.deepEqual(video.seen, ["frames failed"]);
  assert.deepEqual(video.unavailable, ["reddit:t3_clip"]);
  const sent = video.frames.length;
  video.run(500);
  assert.equal(video.frames.length, sent);
});

test("live frames: a recorder that breaks on the very first piece leaves no tap behind", (t) => {
  const video = live(t, { failRecorder: 1 });
  // The tap is built BEFORE the first recorder is started, so the stop that follows the failure finds and closes it.
  // Built afterwards, it would belong to a capture that is already gone and stream for as long as the video plays.
  assert.deepEqual(video.audio.contexts, [undefined, 24_000]);
  assert.deepEqual(video.audio.closed.sort(), [24_000, undefined].sort(), "the meter's context and the tap's are both closed");
  assert.deepEqual(video.unavailable, ["reddit:t3_clip"]);
  video.run(1_000);
  assert.deepEqual(video.frames, [], "no frame reaches the sink");
  assert.deepEqual(video.seen, [], "and nothing was sent, so there is no end to mark");
});

test("live frames: the scraper's own 180 s budget ends them with 'ended'", async (t) => {
  const video = live(t, { decode: true });
  let seconds = 0;
  while (!video.seen.includes("frames ended") && seconds < 220) {
    video.run(1_000);
    seconds++;
    await video.settle();
  }
  assert.ok(seconds >= 188 && seconds <= 196, `stopped after ${seconds} s: at the first piece that starts with 180 s sent`);
  assert.equal(video.seen.filter((s) => s.startsWith("frames")).length, 1);
  assert.ok(video.seen.indexOf("frames ended") < video.seen.indexOf("piece ended"));
  const sent = video.frames.length;
  video.run(1_000);
  assert.equal(video.frames.length, sent);
});

// ── the final pass: the whole listening session once more, in one piece ──────────────────────────────────
// Recorder 2 of a capture hears the session from its start to its end. `frames: false` = the sink of the glue as it ships.

const span = (c: AudioChunk) => [Math.round(c.t0 * 10) / 10, Math.round(c.t1 * 10) / 10];
const allReleased = (video: ReturnType<typeof live>) => video.built.every((r) => r.state === "inactive");

test("whole audio: a session with a piece cut by the timer is sent once more in one piece, AFTER its last piece", async (t) => {
  const video = live(t, { decode: true, frames: false, slowDecode: 2 }); // the last piece takes its time to decode
  video.run(6_000); // no pause in the sound: the first piece runs its fixed 4 s
  await video.settle();
  assert.deepEqual(video.seen, ["piece"]);
  assert.equal(video.built[1]!.state, "recording", "the session recorder runs across the cut");

  video.pause();
  assert.ok(allReleased(video), "both recorders stop with the capture");
  await video.settleAll();
  assert.deepEqual(video.seen, ["piece", "piece ended", "whole"]);
  assert.deepEqual(video.pieces.map(span), [[0, 4], [4, 6]]);
  assert.equal(video.wholes.length, 1);
  const whole = video.wholes[0]!;
  assert.deepEqual(span(whole), [0, 6], "from where the session began to where it ended");
  assert.deepEqual([whole.itemId, whole.whole, whole.ended, whole.mime, whole.durationSec], ["reddit:t3_clip", true, true, "audio/wav", 300]);
  assert.ok(whole.audio.length > 0);
  assert.equal(video.built.length, 3, "one recorder per piece and one for the session");
});

test("whole audio: pieces that all ended in a pause or with the session gain nothing: no second upload", async (t) => {
  const video = live(t, { decode: true, frames: false });
  const sentence = () => { video.run(3_000); video.audio.level = 0.001; video.run(400); video.audio.level = 0.1; };
  sentence(); // each one ends in a pause between two sentences
  sentence();
  video.run(1_000);
  video.pause();
  await video.settleAll();
  assert.deepEqual(video.seen, ["piece", "piece", "piece ended"]);
  assert.deepEqual(video.wholes, []);
  assert.ok(allReleased(video));
});

test("whole audio: a session of which only one piece was sent is not sent twice", async (t) => {
  const video = live(t, { decode: true, frames: false });
  video.run(2_000);
  video.pause();
  await video.settleAll();
  assert.deepEqual(video.seen, ["piece ended"]);

  // a cut by the timer, but what follows the cut is too short to be a piece
  video.play();
  video.run(4_200);
  await video.settle();
  video.pause();
  await video.settleAll();
  assert.deepEqual(video.seen, ["piece ended", "piece", "piece ended"]);
  assert.equal(video.pieces.filter((p) => p.audio).length, 2, "one piece with audio per session");
  assert.deepEqual(video.wholes, []);
  assert.ok(allReleased(video));
});

test("whole audio: not sent when the network is not allowed at the end of the session", async (t) => {
  let allowed = true;
  const video = live(t, { decode: true, frames: false, allowed: () => allowed });
  video.run(6_000);
  allowed = false; // the reader switched to Local while the video played
  video.pause();
  await video.settleAll();
  assert.deepEqual(video.seen, ["piece", "piece ended"]);
  assert.deepEqual(video.wholes, []);
  assert.ok(allReleased(video));
});

test("whole audio: a capture that broke sends nothing more and lets go of the session recorder", async (t) => {
  const video = live(t, { decode: true, frames: false, failRecorder: 4 });
  video.run(12_100); // two pieces cut by the timer (4 s, 12 s); the recorder for the third piece does not start
  await video.settleAll();
  assert.deepEqual(video.unavailable, ["reddit:t3_clip"]);
  assert.deepEqual(video.seen, ["piece", "piece"]);
  assert.equal(video.built[1]!.state, "inactive");
  video.pause();
  await video.settleAll();
  assert.deepEqual(video.wholes, []);
});

test("whole audio: stopping the scraper sends no whole session and releases the recorders", async (t) => {
  const video = live(t, { decode: true, frames: false });
  video.run(6_000);
  video.stop();
  assert.ok(allReleased(video));
  await video.settleAll();
  assert.deepEqual(video.seen, ["piece", "piece"], "the running piece is handed over, not marked as the end");
  assert.deepEqual(video.wholes, []);
});

test("whole audio: a second session after pause and play gets its own, with its own range", async (t) => {
  const video = live(t, { decode: true, frames: false });
  video.run(6_000);
  video.pause();
  await video.settleAll();
  video.play();
  video.run(13_000); // 6–10 s, 10–18 s, then the pause at 19 s
  video.pause();
  await video.settleAll();
  assert.deepEqual(video.wholes.map(span), [[0, 6], [6, 19]]);
  assert.deepEqual(video.seen, ["piece", "piece ended", "whole", "piece", "piece", "piece ended", "whole"]);
  assert.ok(allReleased(video));
});

test("whole audio: a video that starts over is sent up to its end; the session recorder stops when the loop is noticed", async (t) => {
  // Without the live tap the loop is only seen when the running piece runs out (its end lies before its start).
  const video = live(t, { decode: true, frames: false });
  video.page.video.duration = 13;
  video.run(13_000);
  video.page.video.currentTime = 0.2; // the feed starts the video over
  video.run(6_900);
  assert.equal(video.built[1]!.state, "recording");
  video.run(200); // the third piece (from 12 s) runs out
  assert.ok(allReleased(video));
  await video.settleAll();
  assert.deepEqual(video.seen, ["piece", "piece", "piece ended", "whole"]);
  assert.deepEqual(span(video.pieces[2]!), [12, 13]);
  assert.deepEqual(span(video.wholes[0]!), [0, 13], "ends where the video ends, like the last piece");
  video.play();
  video.run(1_000);
  assert.equal(video.listening, 1, "heard to the end: no second round, no second whole session");
});

test("whole audio: with the live tap the loop is seen at once and the session recorder stops there", async (t) => {
  const video = live(t, { decode: true });
  video.page.video.duration = 13;
  video.run(13_000);
  await video.settle();
  video.page.video.currentTime = 0.2;
  video.run(100);
  assert.ok(allReleased(video), "nothing of the second round is recorded beyond these 100 ms");
  await video.settleAll();
  assert.deepEqual(video.seen, ["piece", "piece", "frames ended", "piece ended", "whole"]);
  assert.deepEqual(span(video.wholes[0]!), [0, 13]);
});

test("whole audio: a session that runs longer than 90 s gives its recording up while the pieces go on", async (t) => {
  const video = live(t, { decode: true, frames: false });
  video.run(89_000);
  assert.equal(video.built[1]!.state, "recording");
  video.run(2_000);
  assert.equal(video.built[1]!.state, "inactive", "90 s of opus is the most that is ever held");
  assert.equal(video.built.at(-1)!.state, "recording", "the pieces are untouched");
  video.pause();
  await video.settleAll();
  assert.deepEqual(video.wholes, []);
  assert.ok(allReleased(video));
});

test("whole audio: a session in which the viewer jumped ahead is not sent whole (its audio no longer matches its range)", async (t) => {
  const video = live(t, { decode: true, frames: false });
  video.run(2_000);
  video.page.video.currentTime += 100; // scrubbed ahead
  video.run(4_000); // the first piece ends at 4 s of sound but 104 s of video
  video.pause();
  await video.settleAll();
  assert.deepEqual(video.pieces.map(span), [[0, 104], [104, 106]]);
  assert.deepEqual(video.seen, ["piece", "piece ended"]);
  assert.deepEqual(video.wholes, []);
  assert.ok(allReleased(video));
});

test("whole audio: at double speed a piece covers twice the video time, and that is not a jump", async (t) => {
  const video = live(t, { decode: true, frames: false });
  video.page.video.playbackRate = 2;
  for (let at = 0; at < 13_000; at += 100) { video.page.video.currentTime += 0.1; video.run(100); } // 13 s of sound, 26 s of video
  video.pause();
  await video.settleAll();
  assert.deepEqual(video.pieces.map(span), [[0, 8], [8, 24], [24, 26]]);
  assert.deepEqual(video.wholes.map(span), [[0, 26]]);
});

test("whole audio: a session that was mostly silent is not sent whole (the silence would be uploaded with it)", async (t) => {
  let muted = false;
  const video = live(t, { decode: true, frames: false, silent: () => muted });
  video.run(4_000); // heard, cut by the timer
  await video.settle();
  muted = true;
  video.run(96_000); // twelve pieces without a sound: dropped locally, as ever
  await video.settle();
  muted = false;
  video.run(9_000); // heard again: 100–108 s, and the rest up to the pause
  video.pause();
  await video.settleAll();
  assert.deepEqual(video.pieces.filter((p) => p.audio).map(span), [[0, 4], [100, 108], [108, 109]]);
  assert.deepEqual(video.wholes, [], "13 s were heard: 109 s are not uploaded for them");
  assert.ok(allReleased(video));
});

test("whole audio: a silent piece that ran to the fixed length is not a cut", async (t) => {
  let muted = false;
  const video = live(t, { decode: true, frames: false, silent: () => muted });
  const sentence = () => { video.run(3_000); video.audio.level = 0.001; video.run(400); video.audio.level = 0.1; };
  for (let i = 0; i < 4; i++) sentence(); // every piece ends in a pause
  await video.settle();
  video.audio.level = 0.001;
  video.run(8_000); // no sound: the piece runs its fixed 8 s and is dropped
  muted = true;
  await video.settle();
  muted = false;
  video.audio.level = 0.1;
  for (let i = 0; i < 4; i++) sentence();
  await video.settle();
  video.pause();
  await video.settleAll();
  const heard = video.pieces.filter((p) => p.audio);
  assert.ok(heard.length >= 8, `${heard.length} pieces with sound`);
  assert.equal(video.seen.at(-1), "piece ended");
  assert.deepEqual(video.wholes, [], "no sent piece was cut by the timer: nothing to gain");
});

test("whole audio: at the 180 s budget the goodbye follows the last piece; a session that long is not sent whole", async (t) => {
  const video = live(t, { decode: true, frames: false });
  let seconds = 0;
  while (!video.seen.includes("piece ended") && seconds < 220) {
    video.run(1_000);
    seconds++;
    await video.settle();
  }
  await video.settleAll();
  assert.ok(seconds >= 188 && seconds <= 196, `stopped after ${seconds} s`);
  assert.deepEqual(video.seen.slice(-2), ["piece", "piece ended"], "the piece that was still being decoded comes first");
  const goodbye = video.pieces.at(-1)!;
  assert.deepEqual([goodbye.audio, goodbye.ended, ...span(goodbye)], ["", true, seconds, seconds]);
  assert.deepEqual(video.wholes, [], "longer than a whole session may be");
  assert.ok(allReleased(video));
});

test("whole audio: the budget reached in a short session (fast playback): last piece, goodbye, then the whole session", async (t) => {
  const video = live(t, { decode: true, frames: false });
  video.page.video.playbackRate = 4;
  let seconds = 0;
  while (!video.seen.includes("piece ended") && seconds < 80) {
    for (let at = 0; at < 1_000; at += 100) { video.page.video.currentTime += 0.3; video.run(100); } // 1 s of sound, 4 s of video
    seconds++;
    await video.settle();
  }
  await video.settleAll();
  assert.equal(seconds, 60, "180 s of video were sent after 52 s; the piece after that is the last");
  assert.deepEqual(video.seen.slice(-3), ["piece", "piece ended", "whole"]);
  assert.deepEqual(video.wholes.map(span), [[0, 240]]);
  assert.ok(allReleased(video));
});

// ── Contra: muted, heard, and the reason a video cannot be heard ──────────────────────────────────────────
import { parseHTML } from "linkedom";

const CLIP = "reddit:t3_clip";
/** the muted notice: an empty piece that is not the end */
const notices = (video: ReturnType<typeof live>) => video.pieces.filter((p) => p.audio === "" && !p.ended);
const mute = (video: ReturnType<typeof live>, muted: boolean) => { video.page.video.muted = muted; video.page.event("volumechange"); };

test("muted: a video that starts muted says so at once, before any piece, and is not announced as listening", (t) => {
  const video = live(t, { muted: true });
  assert.equal(video.listening, 1, "the capture runs: un-muting needs no new start");
  assert.deepEqual(video.pieces, [{ itemId: CLIP, audio: "", mime: "audio/wav", t0: 0, t1: 0, durationSec: 300, ended: false }]);
  assert.deepEqual(video.stops, [], "no piece has ended yet");
  assert.deepEqual(video.listened, []);

  video.run(4_100, false); // the first piece runs out; the fake recorder hands over an empty recording
  assert.equal(notices(video).length, 2, "an empty muted piece still says 'muted'");
  assert.deepEqual(video.listened, []);
  assert.deepEqual(video.reasons, [], "muted is a notice, not a reason");
});

test("muted: volume turned down to zero counts as muted", (t) => {
  const page = player(t);
  const pieces: AudioChunk[] = [];
  const listened: string[] = [];
  setTestGlobals(t, { MediaStream: class {}, MediaRecorder: class { state = "inactive"; start() { this.state = "recording"; } stop() { this.state = "inactive"; } } });
  page.video.volume = 0;
  page.video.captureStream = () => ({ getAudioTracks: () => [{}] });
  page.watch({ onItem() {}, onAudio: (chunk) => { pieces.push(chunk); }, onListening: (id) => { listened.push(id); } });
  assert.deepEqual(pieces.map((p) => [p.audio, p.ended]), [["", false]]);
  assert.deepEqual(listened, []);
});

test("muted: un-muting is announced as listening and starts a new short piece", (t) => {
  const video = live(t, { muted: true, frames: false });
  video.run(2_000, false);
  assert.deepEqual(video.stops, []);
  mute(video, false);
  assert.deepEqual(video.listened, [CLIP]);
  assert.deepEqual(video.stops, [2_000], "the silent piece that was running ends now");
  assert.equal(notices(video).length, 1, "the piece cut by the un-mute is not reported as muted");

  video.page.video.volume = 0.3; // the reader moves the volume slider: nothing changed for the listener
  video.page.event("volumechange");
  assert.deepEqual(video.listened, [CLIP]);
  assert.deepEqual(video.stops, [2_000]);

  video.run(3_900);
  assert.deepEqual(video.stops, [2_000], "the new piece is still running");
  video.run(200);
  assert.deepEqual(video.stops, [2_000, 6_000], "and it is the short one: 4 s after the un-mute, not 8");
});

test("muted: a muted pass that reached the end does not count as heard; un-muting the looping video starts a capture", (t) => {
  const video = live(t, { muted: true, frames: false });
  video.page.video.duration = 5.5;
  video.run(5_500, false);
  video.page.video.currentTime = 0.2; // the feed starts the video over
  t.mock.timers.tick(6_600); // the second piece (from 4 s) runs out
  assert.deepEqual(video.pieces.filter((p) => p.ended).length, 1, "the loop closes the capture, as before");
  assert.equal(video.listening, 1);

  mute(video, false); // no capture runs and no play event comes: the un-mute itself starts one
  assert.equal(video.listening, 2);
  assert.deepEqual(video.listened, [CLIP]);

  // this pass is audible: once it reached the end, the next round is not listened to again
  video.run(5_300); // from 0.2 s to the end; the second piece began at 4.2 s
  video.page.video.currentTime = 0.2;
  t.mock.timers.tick(8_100);
  assert.equal(video.pieces.filter((p) => p.ended).length, 2);
  video.play();
  video.run(1_000);
  assert.equal(video.listening, 2, "heard to the end");
});

// Changed 2026-12-09 (muted-video-audio-sent): this test expected the live tap to run on a muted player ("frames
// ended" after a muted pass). Chromium hands a muted player's sound to the capture at full level, so the tap is no
// longer built while the player is muted; the loop of a muted pass is noticed by the recorder, as without a tap.
test("muted: a sink with live frames gets none from a muted pass; after it looped, replay with sound is listened to", (t) => {
  const video = live(t, { muted: true });
  assert.deepEqual(video.audio.contexts, [undefined], "the level meter only: no tap for a muted player");
  video.page.video.duration = 5.5;
  video.run(5_500);
  video.page.video.currentTime = 0.2;
  t.mock.timers.tick(6_600); // the second piece (from 4 s) runs out: the recorder sees the loop
  assert.equal(video.frames.length, 0, "not one frame of a muted video reaches the sink");
  assert.deepEqual(video.seen.filter((s) => s !== "piece"), ["piece ended"]);
  video.page.video.muted = false; // un-muted while nothing was listening …
  video.play(); // … and played again
  video.run(500);
  assert.equal(video.listening, 2);
  assert.deepEqual(video.listened, [CLIP]);
  assert.ok(video.frames.length > 0, "and now the frames flow");
});

test("muted: listening, then mute → one notice at once; un-mute → listening again", (t) => {
  const video = live(t, { frames: false });
  assert.deepEqual(video.listened, [CLIP], "an audible video is announced at the moment the capture starts");
  assert.equal(video.pieces.length, 0);
  video.run(1_000);
  mute(video, true);
  assert.deepEqual(video.pieces.map((p) => ({ ...p, t0: span(p)[0], t1: span(p)[1] })), [{ itemId: CLIP, audio: "", mime: "audio/wav", t0: 1, t1: 1, durationSec: 300, ended: false }]);
  // Changed 2026-12-09 (muted-video-audio-sent): was `stops === []`. The piece still runs on, but the recorder of the
  // whole session (built second) is let go at the mute, so that a muted stretch is never uploaded with it.
  assert.equal(video.built[0]!.state, "recording", "the running piece is not cut by a mute");
  assert.equal(video.built[1]!.state, "inactive", "the session's recording is let go");
  assert.deepEqual(video.stops, [1_000]);
  video.page.event("volumechange"); // still muted
  assert.equal(video.pieces.length, 1, "once per mute");

  video.run(1_000, false);
  mute(video, false);
  assert.deepEqual(video.listened, [CLIP, CLIP]);
  mute(video, true);
  assert.equal(notices(video).length, 2, "muted again is told again");
  assert.deepEqual(video.reasons, []);
});

// muted-video-audio-sent: Chromium records a muted player at full level (measured), so `decode: true` (loud, decodable
// pieces) with `muted: true` is what really happens on X, where every feed video autoplays muted.
const withAudio = (video: ReturnType<typeof live>) => video.pieces.filter((p) => p.audio !== "");

test("muted: nothing of a muted video is sent, although the capture is loud: no piece, no live frame, no whole session", async (t) => {
  const video = live(t, { decode: true, muted: true });
  for (let s = 0; s < 13; s++) { video.run(1_000); await video.settle(); }
  assert.deepEqual(withAudio(video), [], "no piece with audio");
  assert.equal(video.frames.length, 0, "no live frame");
  assert.deepEqual(video.listened, []);
  assert.ok(notices(video).length >= 2, "the reader is told 'muted' instead");
  assert.equal(video.built.length, 3, "the pieces' recorders only (0–4 s, 4–12 s, 12 s–): none for the whole session");

  video.pause();
  await video.settleAll();
  assert.deepEqual(video.wholes, []);
  assert.deepEqual(withAudio(video), []);
  assert.deepEqual(video.pieces.at(-1), { itemId: CLIP, audio: "", mime: "audio/wav", t0: video.page.video.currentTime, t1: video.page.video.currentTime, durationSec: 300, ended: true }, "the goodbye still goes out");
  assert.ok(allReleased(video));
});

test("muted: at volume zero nothing is sent either", async (t) => {
  const video = live(t, { decode: true });
  video.page.video.volume = 0;
  video.page.event("volumechange");
  for (let s = 0; s < 13; s++) { video.run(1_000); await video.settle(); }
  video.pause();
  await video.settleAll();
  assert.deepEqual(withAudio(video), []);
  assert.deepEqual(video.frames.filter((f) => f.pcm !== ""), []);
  assert.deepEqual(video.wholes, []);
});

test("muted: after an un-mute only what came after it is sent: pieces, live frames and the whole session", async (t) => {
  const video = live(t, { decode: true, muted: true });
  for (let s = 0; s < 6; s++) { video.run(1_000); await video.settle(); }
  mute(video, false);
  assert.equal(video.frames.length, 0, "nothing from before the un-mute");
  for (let s = 0; s < 10; s++) { video.run(1_000); await video.settle(); }
  video.pause();
  await video.settleAll();
  assert.deepEqual(withAudio(video).map(span), [[6, 10], [10, 16]], "the muted piece 4–6 s was cut by the un-mute and not sent");
  assert.ok(video.frames.length > 0 && video.frames.every((f) => f.t >= 6), "live frames begin at the un-mute");
  assert.deepEqual(video.wholes.map(span), [[6, 16]], "the session's recording begins at the un-mute");
  assert.ok(allReleased(video));
});

test("muted: a mute while listening → the running piece is not sent, the frames end, the session's recording is dropped", async (t) => {
  const video = live(t, { decode: true });
  for (let s = 0; s < 6; s++) { video.run(1_000); await video.settle(); }
  assert.deepEqual(withAudio(video).map(span), [[0, 4]]);
  mute(video, true); // at 6 s, in the middle of the piece that began at 4 s
  const framesAtMute = video.frames.length;
  assert.equal(video.frames.at(-1)!.end, "paused", "the glue learns that the frames are over");
  for (let s = 0; s < 6; s++) { video.run(1_000); await video.settle(); }
  assert.equal(video.frames.length, framesAtMute, "no frame after the mute");
  assert.deepEqual(withAudio(video).map(span), [[0, 4]], "the piece 4–12 s holds 6 s of a muted player: not sent");
  video.pause();
  await video.settleAll();
  assert.deepEqual(withAudio(video).map(span), [[0, 4]]);
  assert.deepEqual(video.wholes, [], "and no whole session that would hold the muted stretch");
  assert.ok(allReleased(video));
});

test("muted: mute and un-mute inside one piece → that piece is not sent (it was not audible all the way)", async (t) => {
  const video = live(t, { decode: true, frames: false });
  video.run(1_000);
  mute(video, true);
  video.run(1_000, false);
  mute(video, false); // cuts the piece 0–2 s, of which 1 s was muted
  for (let s = 0; s < 5; s++) { video.run(1_000); await video.settle(); }
  video.pause();
  await video.settleAll();
  assert.deepEqual(withAudio(video).map(span), [[2, 6], [6, 7]]);
  assert.deepEqual(video.wholes.map(span), [[2, 7]], "the whole session is what was heard since the un-mute");
});

test("whole audio: what was sent before a mute does not make the stretch after the un-mute worth a second upload", async (t) => {
  const video = live(t, { decode: true, frames: false });
  for (let s = 0; s < 13; s++) { video.run(1_000); await video.settle(); } // 0–4 and 4–12 s sent, both cut by the timer
  mute(video, true);
  video.run(2_000, false);
  mute(video, false); // at 15 s
  video.run(2_000);
  video.pause();
  await video.settleAll();
  assert.deepEqual(withAudio(video).map(span), [[0, 4], [4, 12], [15, 17]]);
  assert.deepEqual(video.wholes, [], "one piece since the un-mute: nothing to gain");
});

// audio-budget-per-session: the 180 s are per video, not per capture.
test("budget: once 180 s of a video were sent, a scroll, the volume slider or pause and play do not start it again", async (t) => {
  const video = live(t, { decode: true, frames: false });
  video.page.video.duration = 1_800;
  let seconds = 0;
  while (!video.seen.includes("piece ended") && seconds < 220) {
    video.run(1_000);
    seconds++;
    await video.settle();
  }
  await video.settleAll();
  assert.ok(seconds >= 188 && seconds <= 196, `stopped after ${seconds} s`);
  const sent = withAudio(video).length;
  const recorders = video.built.length;
  const again = async (what: string) => {
    for (let s = 0; s < 30; s++) { video.run(1_000); await video.settle(); }
    assert.equal(video.listening, 1, `${what}: no second capture`);
    assert.equal(withAudio(video).length, sent, `${what}: no further piece`);
    assert.equal(video.built.length, recorders, `${what}: no recorder is built`);
    assert.ok(allReleased(video));
  };
  video.page.intersect(0.97); // a small scroll: the video is still on screen
  await again("scroll");
  video.page.event("volumechange"); // the volume slider
  await again("volume");
  video.pause();
  video.play();
  await again("pause and play");
  assert.deepEqual(video.listened, [CLIP], "announced as listening once");
});

test("budget: it is counted per item: the same player showing the next post is listened to", async (t) => {
  const video = live(t, { decode: true, frames: false });
  video.page.video.duration = 1_800;
  for (let s = 0; s < 200 && !video.seen.includes("piece ended"); s++) { video.run(1_000); await video.settle(); }
  await video.settleAll();
  video.page.video.closest = (() => ({ dataset: { fedoId: "reddit:t3_next" }, isConnected: true })) as typeof video.page.video.closest;
  video.pause();
  video.play();
  video.run(5_000);
  await video.settle();
  assert.equal(video.listening, 2);
  assert.equal(video.pieces.at(-1)!.itemId, "reddit:t3_next");
  assert.ok(video.pieces.at(-1)!.audio.length > 0);
});

test("Local mode: nothing is captured, the reason is given once, and a switch to Cloud starts the playing video", (t) => {
  let allowed = false;
  const video = live(t, { allowed: () => allowed });
  assert.equal(video.listening, 0, "captureStream is not called");
  assert.deepEqual([video.unavailable, video.reasons], [[CLIP], ["local"]]);
  assert.deepEqual(video.built, [], "no recorder");
  assert.deepEqual(video.audio.contexts, [], "no level meter, no tap");

  video.run(30_000); // longer than the 20 s a start is retried: looking again in Local mode uses up no tries
  video.page.event("play");
  video.page.intersect(1);
  assert.equal(video.listening, 0);
  assert.deepEqual(video.reasons, ["local"], "once");
  assert.deepEqual(video.pieces, []);

  allowed = true; // the reader switches to Cloud; the video just keeps playing
  video.run(600);
  assert.equal(video.listening, 1, "within one re-check, without a new play event");
  assert.deepEqual(video.listened, [CLIP]);
  assert.deepEqual(video.reasons, ["local"]);

  video.pause();
  allowed = false; // back to Local: the next play is told anew
  video.play();
  assert.equal(video.listening, 1);
  assert.deepEqual(video.reasons, ["local", "local"]);
  video.pause();
  video.run(2_000);
  assert.equal(video.listening, 1, "a paused video is not looked at again");
});

test("reasons: a capture that throws is 'protected'", (t) => {
  const page = player(t);
  const reasons: string[] = [];
  setTestGlobals(t, { MediaStream: class {}, MediaRecorder: class {} });
  page.video.captureStream = () => { throw new DOMException("Capture unavailable", "NotSupportedError"); };
  page.watch({ onItem() {}, onAudio() {}, onAudioUnavailable: (id, why) => reasons.push(`${id} ${why}`) });
  page.event("play");
  assert.deepEqual(reasons, [`${CLIP} protected`]);
});

test("reasons: a recorder that cannot be built or started is 'protected'", (t) => {
  const video = live(t, { noRecorderFrom: 1 });
  assert.deepEqual([video.unavailable, video.reasons], [[CLIP], ["protected"]]);
  video.play();
  assert.deepEqual(video.reasons, ["protected"], "final for the item: said once");
});

test("reasons: a browser without MediaRecorder or without captureStream is 'browser'", (t) => {
  const page = player(t);
  const reasons: string[] = [];
  setTestGlobals(t, { MediaRecorder: undefined });
  page.video.captureStream = () => ({ getAudioTracks: () => [{}] });
  page.watch({ onItem() {}, onAudio() {}, onAudioUnavailable: (id, why) => reasons.push(`${id} ${why}`) });
  assert.deepEqual(reasons, [`${CLIP} browser`]);

  setTestGlobals(t, { MediaRecorder: class {} });
  page.video.captureStream = undefined;
  page.video.closest = (() => ({ dataset: { fedoId: "reddit:t3_next" }, isConnected: true })) as typeof page.video.closest;
  page.event("play");
  assert.deepEqual(reasons, [`${CLIP} browser`, "reddit:t3_next browser"]);
});

test("reasons: no audio track after all retries is 'silent', and a track that comes later is still listened to", (t) => {
  const page = player(t);
  const reasons: string[] = [];
  const listened: string[] = [];
  setTestGlobals(t, { MediaStream: class {}, MediaRecorder: class { state = "inactive"; start() { this.state = "recording"; } stop() { this.state = "inactive"; } } });
  let tracks: unknown[] = [];
  page.video.captureStream = () => ({ getAudioTracks: () => tracks });
  page.watch({ onItem() {}, onAudio() {}, onAudioUnavailable: (id, why) => reasons.push(`${id} ${why}`), onListening: (id) => { listened.push(id); } });
  const wait = (ms: number) => { for (let at = 0; at < ms; at += 500) t.mock.timers.tick(500); };
  wait(19_000);
  assert.deepEqual(reasons, [], "not before the retries ran out");
  wait(3_000);
  assert.deepEqual(reasons, [`${CLIP} silent`]);
  wait(30_000);
  assert.deepEqual(reasons, [`${CLIP} silent`], "once");

  tracks = [{}];
  page.event("play");
  assert.deepEqual(listened, [CLIP], "'silent' is not final");
});

test("reasons: a playing video that never gets a post is not reported to the sink", (t) => {
  const page = player(t);
  const reasons: string[] = [];
  let attempts = 0;
  setTestGlobals(t, { MediaStream: class {}, MediaRecorder: class {} });
  page.video.closest = (() => null) as unknown as typeof page.video.closest;
  page.video.captureStream = () => { attempts++; return { getAudioTracks: () => [{}] }; };
  page.watch({ onItem() {}, onAudio() {}, onAudioUnavailable: (id, why) => reasons.push(`${id} ${why}`) });
  for (let at = 0; at < 30_000; at += 500) t.mock.timers.tick(500);
  assert.deepEqual(reasons, []);
  assert.equal(attempts, 0);
});

test("which item a video belongs to: the anchor or a root of the item; ad boxes of web pages are left out", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let stop = () => {};
  t.after(() => stop());
  const { document } = parseHTML(`<html><body>
    <div data-fedo-root="web:article">
      <video id="in-root"></video>
      <div class="advert-wrapper"><video id="ad-in-root"></video></div>
      <section data-fedo-id="web:teaser"><video id="nested-id"></video></section>
    </div>
    <article data-fedo-id="web:abc">
      <div class="advert-wrapper"><video id="ad-in-snapshot"></video></div>
      <div id="outstream-1"><video id="outstream"></video></div>
    </article>
    <article data-fedo-id="x:1"><div class="advert-wrapper"><video id="in-feed"></video></div></article>
    <div class="advertorial-page"><div id="outstream-layout">
      <article data-fedo-id="web:wrapped" class="advert-card"><video id="wrapped"></video><div class="ad-slot-1"><video id="ad-in-wrapped"></video></div></article>
    </div></div>
    <div><video id="nowhere"></video></div>
  </body></html>`);
  const videos = Array.from(document.querySelectorAll<HTMLVideoElement>("video"));
  for (const video of videos) Object.assign(video, { paused: false, ended: false, getBoundingClientRect: () => ({ top: 0, bottom: 300, height: 300 }) });
  setTestGlobals(t, {
    document,
    HTMLVideoElement: videos[0]!.constructor,
    innerHeight: 800,
    MediaRecorder: undefined, // every video that HAS an item is reported with it ("browser")
    IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} },
  });
  const owners: [string, string | undefined][] = [];
  stop = watchVideos({ onItem() {}, onAudioUnavailable: (id, why) => owners.push([id, why]) });
  assert.deepEqual(owners, [
    ["web:article", "browser"], // #in-root: the root's id
    ["web:teaser", "browser"], // #nested-id: an anchor nested in a root wins
    ["x:1", "browser"], // #in-feed: feeds are not filtered
    // picture-filter-substring-and-outside-item: an ad-like name on the item itself or on a wrapper AROUND it says
    // nothing about its video; an ad box inside the item still does (#ad-in-wrapped has no owner)
    ["web:wrapped", "browser"],
  ], "the four ad videos of the web items and the video outside every item have no owner");
});
