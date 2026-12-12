import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseHTML } from "linkedom";
import type { FeedItem, ScraperSink, VideoFrames } from "@contracts";
import { BRIDGE_NS, MAIN_WORLD_FLAG, type BridgeRecord } from "../bridge";
import { createScraper } from "../index";
import { adoptVideoRoot, emitPost } from "../platforms/media";
import { watchVideos } from "../video";
import { setTestGlobals } from "./test-globals";

const fixture = readFileSync(new URL("./fixtures/x-mixed-media.html", import.meta.url), "utf8");

/** `platform`: a feed scraper as the glue starts it, or (Contra) a function that plays the page scraper's part on the parsed page. */
function frameFixture(t: TestContext, platform: "x" | "tiktok" | ((sink: ScraperSink) => () => void), html: string, records: BridgeRecord[]) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let stop = () => {};
  t.after(() => stop());
  const { document, MutationObserver } = parseHTML(html);
  const location = new URL(platform === "x" ? "https://x.com/" : platform === "tiktok" ? "https://www.tiktok.com/" : "https://news.example/");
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
  const sink: ScraperSink = { onItem: (item) => items.push(item), onFrames: (result) => frames.push(result) };
  stop = typeof platform === "function" ? platform(sink) : createScraper(platform).start(sink);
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

// ── Contra: one player per post next to photos, and a second root for the videos of a news article ───────────

test("X: text, a photo and ONE video: the blob player matches the video's place in the media list", (t) => {
  const page = frameFixture(t, "x", `<html><body>
    <article data-testid="tweet">
      <a href="/example/status/42"><time datetime="2026-09-21"></time></a>
      <div data-testid="tweetText">Words, a photo and a clip.</div>
      <div data-testid="tweetPhoto"><img src="https://pbs.twimg.com/media/photo.jpg"></div>
      <video id="clip" src="blob:https://x.com/clip"></video>
    </article>
  </body></html>`, [{
    kind: "x-tweet",
    tweet: { __typename: "Tweet", rest_id: "42", legacy: { full_text: "Words, a photo and a clip.", extended_entities: { media: [
      { type: "photo", media_url_https: "https://pbs.twimg.com/media/photo.jpg" },
      { type: "video", media_url_https: "https://pbs.twimg.com/poster-from-the-record.jpg", video_info: { variants: [{ url: "https://video.twimg.com/clip.mp4" }] } },
    ] } } },
  }]);
  assert.deepEqual(page.items[0]?.media.map((ref) => ref.type), ["image", "video"]);
  page.play("clip"); // neither its address (a blob) nor its poster (none) equals what the record reports
  assert.deepEqual(page.frames.map(({ itemId, mediaIndex, t }) => ({ itemId, mediaIndex, t })), [
    { itemId: "x:42", mediaIndex: 1, t: [1, 3, 5, 8] },
  ]);
});

test("X: a post that reports one video but shows two players is not guessed at", (t) => {
  const page = frameFixture(t, "x", `<html><body>
    <article data-testid="tweet">
      <a href="/example/status/42"><time datetime="2026-09-21"></time></a>
      <video id="clip" src="blob:https://x.com/clip"></video>
      <video id="other" src="blob:https://x.com/other"></video>
    </article>
  </body></html>`, [{
    kind: "x-tweet",
    tweet: { __typename: "Tweet", rest_id: "42", legacy: { full_text: "One clip", extended_entities: { media: [
      { type: "video", video_info: { variants: [{ url: "https://video.twimg.com/clip.mp4" }] } },
    ] } } },
  }]);
  page.play("clip");
  assert.deepEqual(page.frames, []);
  assert.equal(page.draws, 0);
});

const NEWS_PAGE = `<html><body><main>
  <header id="head"><h1>Headline</h1></header>
  <div id="body">
    <p>First paragraph.</p>
    <video id="clip" src="blob:https://news.example/clip"></video>
    <div class="advert-wrapper"><video id="ad" src="https://ads.example/spot.mp4"></video></div>
  </div>
  <aside><video id="elsewhere" src="https://news.example/elsewhere.mp4"></video></aside>
</main></body></html>`;

function newsPage(t: TestContext, media: FeedItem["media"]) {
  return frameFixture(t, (sink) => {
    const head = document.querySelector<HTMLElement>("#head")!;
    const body = document.querySelector<HTMLElement>("#body")!;
    adoptVideoRoot(body, head); // before the item exists: nothing happens
    assert.equal(body.getAttribute("data-fedo-root"), null);
    emitPost(sink, { id: "web:abc", platform: "web", author: { handle: "" }, text: "Headline", hashtags: [], media, scrapedAt: 0 }, head);
    adoptVideoRoot(body, head);
    assert.equal(body.getAttribute("data-fedo-root"), "web:abc");
    return watchVideos(sink);
  }, NEWS_PAGE, []);
}

test("adoptVideoRoot: a video in the article body belongs to the item whose anchor is the headline", (t) => {
  const page = newsPage(t, [
    { type: "image", url: "https://news.example/lead.jpg" },
    { type: "video", url: "https://cdn.news.example/clip-720.mp4" },
  ]);
  page.play("clip"); // one video ref, one player in the body (the ad player does not count)
  assert.deepEqual(page.frames.map(({ itemId, mediaIndex, t }) => ({ itemId, mediaIndex, t })), [
    { itemId: "web:abc", mediaIndex: 1, t: [1, 3, 5, 8] },
  ]);
});

test("adoptVideoRoot: an ad video in the body and a video outside every root yield no frames", (t) => {
  const page = newsPage(t, [{ type: "video", url: "https://ads.example/spot.mp4" }]);
  page.play("ad"); // even with an address that equals the item's media ref
  page.play("elsewhere");
  assert.deepEqual(page.frames, []);
  assert.equal(page.draws, 0);
});
