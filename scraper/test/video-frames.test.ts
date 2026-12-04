import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseHTML } from "linkedom";
import type { FeedItem, VideoFrames } from "@contracts";
import { BRIDGE_NS, MAIN_WORLD_FLAG, type BridgeRecord } from "../bridge";
import { createScraper } from "../index";
import { setTestGlobals } from "./test-globals";

const fixture = readFileSync(new URL("./fixtures/x-mixed-media.html", import.meta.url), "utf8");

function frameFixture(t: TestContext, platform: "x" | "tiktok", html: string, records: BridgeRecord[]) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let stop = () => {};
  t.after(() => stop());
  const { document, MutationObserver } = parseHTML(html);
  const location = new URL(platform === "x" ? "https://x.com/" : "https://www.tiktok.com/");
  if (records.length) document.documentElement.dataset[MAIN_WORLD_FLAG] = "1";
  const window = Object.assign(new EventTarget(), {
    postMessage() {
      if (!records.length) return;
      window.dispatchEvent(Object.assign(new Event("message"), {
        source: window,
        origin: location.origin,
        data: {
          ns: BRIDGE_NS,
          source: "replay",
          records,
        },
      }));
    },
  });
  let show = (_video: HTMLVideoElement) => {};
  const createElement = document.createElement.bind(document);
  let draws = 0;
  t.mock.method(document, "createElement", (tag: string) => tag === "canvas" ? {
    getContext: () => ({ drawImage() { draws++; } }),
    toBlob: (callback: BlobCallback) => callback(new Blob(["frame"], { type: "image/jpeg" })),
  } : createElement(tag));

  const videos = document.querySelectorAll<HTMLVideoElement>("video");
  for (const video of videos) {
    Object.assign(video, {
      currentSrc: video.getAttribute("src"),
      poster: video.getAttribute("poster") ?? "",
      currentTime: 0,
      ended: false,
      paused: false,
      playbackRate: 1,
      readyState: 4,
      videoWidth: 1280,
      videoHeight: 720,
    });
  }
  setTestGlobals(t, {
    document, window, location, MutationObserver,
    HTMLVideoElement: videos[0]!.constructor,
    requestAnimationFrame: () => 0,
    IntersectionObserver: class {
      constructor(callback: IntersectionObserverCallback) {
        show = (target) => callback([{ target, intersectionRatio: 1 }] as unknown as IntersectionObserverEntry[], this as unknown as IntersectionObserver);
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
  const items: FeedItem[] = [];
  const frames: VideoFrames[] = [];
  stop = createScraper(platform).start({ onItem: (item) => items.push(item), onFrames: (result) => frames.push(result) });
  return {
    items, frames,
    get draws() { return draws; },
    play(id: string) {
      const video = document.querySelector<HTMLVideoElement>(`#${id}`)!;
      video.currentTime = 0;
      show(video);
      for (let tick = 0; tick < 32; tick++) {
        video.currentTime += 0.25;
        t.mock.timers.tick(250);
      }
    },
  };
}

function xFixture(t: TestContext, media?: object[]) {
  return frameFixture(t, "x", fixture, media ? [{
    kind: "x-tweet",
    tweet: { __typename: "Tweet", rest_id: "42", legacy: { full_text: "Mixed media", extended_entities: { media } } },
  }] : []);
}

test("X frames follow emitted GraphQL media order and dedupe each video independently", (t) => {
  const page = xFixture(t, [
    { type: "photo", media_url_https: "https://pbs.twimg.com/media/photo.jpg" },
    { type: "video", media_url_https: "https://pbs.twimg.com/first.jpg", video_info: { variants: [{ url: "https://video.twimg.com/first.mp4" }] } },
    { type: "video", video_info: { variants: [{ url: "https://video.twimg.com/second.mp4" }] } },
  ]);
  assert.deepEqual(page.items[0]?.media.map((ref) => ref.type), ["image", "video", "video"]);
  page.play("second");
  page.play("first");
  page.play("second");
  assert.deepEqual(page.frames.map(({ itemId, mediaIndex, t }) => ({ itemId, mediaIndex, t })), [
    { itemId: "x:42", mediaIndex: 2, t: [1, 3, 5, 8] },
    { itemId: "x:42", mediaIndex: 1, t: [1, 3, 5, 8] },
  ]);
  assert.equal(page.draws, 8);
});

test("X skips a playing video with no matching emitted attachment", (t) => {
  const page = xFixture(t, [
    { type: "photo", media_url_https: "https://pbs.twimg.com/media/photo.jpg" },
    { type: "video", video_info: { variants: [{ url: "https://video.twimg.com/second.mp4" }] } },
  ]);
  page.play("unknown");
  assert.deepEqual(page.frames, []);
  assert.equal(page.draws, 0);
});

test("X DOM fallback matches a video after a photo", (t) => {
  const page = xFixture(t);
  assert.deepEqual(page.items[0]?.media.map((ref) => ref.type), ["image", "video", "video", "video"]);
  page.play("second");
  assert.deepEqual(page.frames.map((frame) => frame.mediaIndex), [1]);
});

test("X skips a blob player whose poster matches more than one attachment", (t) => {
  const page = xFixture(t, ["first", "second"].map((id) => ({
    type: "video",
    media_url_https: "https://pbs.twimg.com/first.jpg",
    video_info: { variants: [{ url: `https://video.twimg.com/${id}.mp4` }] },
  })));
  page.play("first");
  assert.deepEqual(page.frames, []);
  assert.equal(page.draws, 0);
});

test("TikTok retains frames for the sole blob player paired to a bridge item", (t) => {
  const page = frameFixture(t, "tiktok", `<html><body>
    <article data-e2e="feed-video" data-fedo-tiktok-id="42">
      <video id="clip" src="blob:https://www.tiktok.com/clip"></video>
    </article>
  </body></html>`, [{
    kind: "tiktok-item",
    item: { id: "42", desc: "Example clip", author: { uniqueId: "example" }, video: { playAddr: "https://example.test/clip.mp4" } },
  }]);
  assert.deepEqual(page.items[0]?.media.map((ref) => ref.type), ["video"]);
  page.play("clip");
  assert.deepEqual(page.frames.map(({ itemId, mediaIndex }) => ({ itemId, mediaIndex })), [
    { itemId: "tiktok:42", mediaIndex: 0 },
  ]);
});
