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
  assert.deepEqual(calls, ["moz capture", "connected to speakers", "recording"]);
  assert.equal(gain.gain.value, 0.6);
  page.video.muted = true;
  page.event("volumechange");
  assert.equal(gain.gain.value, 0);
  stop();
  assert.ok(calls.includes("closed"));
  assert.ok(calls.includes("track stopped"));
  assert.equal(page.draws.length, 0);
});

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
    AudioContext: class { constructor() { calls.push("audio route"); } },
  });
  page.video.captureStream = () => { calls.push("standard capture"); return { getAudioTracks: () => [{}] }; };
  page.video.mozCaptureStream = () => { calls.push("moz capture"); };
  page.watch({ onItem() {}, onAudio() {} });
  assert.deepEqual(calls, ["standard capture", "recording"]);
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
