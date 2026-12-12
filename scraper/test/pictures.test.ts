import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { parseHTML } from "linkedom";
import { DOM_MARKS, type FeedItem, type MediaRef, type PictureBytes, type Platform, type ScraperSink } from "@contracts";
import { createScraper } from "../index";
import { createPictureWatcher, qualifies, type PictureDeps } from "../pictures";
import { setTestGlobals } from "./test-globals";

const JPEG = "data:image/jpeg;base64,AAAA";
const tick = () => new Promise((resolve) => setImmediate(resolve));
const restored = new WeakSet<TestContext>();

function page(t: TestContext, body: string, url = "https://x.com/home") {
  const { document, MutationObserver } = parseHTML(`<!doctype html><html><body>${body}</body></html>`);
  const globals = { document, location: new URL(url), MutationObserver };
  // A test may open several pages: the globals are restored once, to what they were before the test.
  if (!restored.has(t)) setTestGlobals(t, globals);
  else for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  restored.add(t);
  return document;
}

function itemOf(platform: Platform, id: string, urls: string[], kind?: FeedItem["kind"]): FeedItem {
  const media: MediaRef[] = urls.map((url) => ({ type: "image", url }));
  return { id, platform, kind, author: { handle: "example" }, text: "A post with pictures.", hashtags: [], media, scrapedAt: 0 };
}

/** Fakes for everything the watcher would ask the browser for. */
function rig(options: { sink?: Partial<ScraperSink>; fail?: boolean; blob?: Blob; hold?: boolean } = {}) {
  const fetched: string[] = [];
  const pictures: PictureBytes[] = [];
  const timers: { fn: () => void; ms: number; cancelled: boolean }[] = [];
  const views: (() => void)[] = [];
  const deps: PictureDeps = {
    async fetchBlob(url) {
      fetched.push(url);
      if (options.fail) throw new TypeError("Failed to fetch");
      return options.blob ?? new Blob(["picture"], { type: "image/jpeg" });
    },
    toJpeg: async () => JPEG,
    inView(_el, cb) {
      if (!options.hold) cb();
      else views.push(cb);
      return () => {
        const at = views.indexOf(cb);
        if (at >= 0) views.splice(at, 1);
      };
    },
    now: () => 0,
    later(fn, ms) {
      const timer = { fn, ms, cancelled: false };
      timers.push(timer);
      return () => { timer.cancelled = true; };
    },
  };
  const sink: ScraperSink = { onItem() {}, onPicture: (picture) => pictures.push(picture), wantsPicture: () => true, ...options.sink };
  /** Runs the timers that are due now, in the order they were set. */
  const runTimers = () => {
    for (const timer of timers.splice(0)) if (!timer.cancelled) timer.fn();
  };
  return { watcher: createPictureWatcher(sink, deps), fetched, pictures, timers, views, runTimers };
}

const img = (name: string, width: number, height: number, extra = "") =>
  `<img src="https://pbs.twimg.com/media/${name}?format=jpg&name=small" width="${width}" height="${height}" ${extra}>`;
const media = (...names: string[]) => names.map((name) => `https://pbs.twimg.com/media/${name}.jpg`);

test("The four largest of six pictures are fetched, largest first, and each is sent once", async (t) => {
  const document = page(t, `<article>${img("a", 300, 200)}${img("b", 800, 600)}${img("c", 400, 300)}${img("d", 250, 160)}${img("e", 700, 500)}${img("f", 600, 400)}</article>`);
  const { watcher, fetched, pictures } = rig();
  const item = itemOf("x", "x:1", media("a", "b", "c", "d", "e", "f"));
  const anchor = document.querySelector("article")!;
  watcher.watch(item, anchor);
  await tick();
  assert.deepEqual(fetched.map((url) => url.match(/media\/(\w)/)![1]), ["b", "e", "f", "c"]);
  assert.deepEqual(pictures, [1, 4, 5, 2].map((mediaIndex) => ({ itemId: "x:1", mediaIndex, image: JPEG })));

  // The feed reports the same post again (a recycled list row): nothing is fetched twice.
  watcher.watch(item, anchor);
  await tick();
  assert.equal(fetched.length, 4);
});

test("A fetch that is under way survives a second report of the same post", async (t) => {
  const document = page(t, `<article>${img("a", 500, 400)}</article>`);
  const { watcher, fetched, pictures } = rig();
  const item = itemOf("x", "x:20", media("a"));
  watcher.watch(item, document.querySelector("article")!);
  watcher.watch(item, document.querySelector("article")!);
  await tick();
  assert.equal(fetched.length, 1);
  assert.deepEqual(pictures, [{ itemId: "x:20", mediaIndex: 0, image: JPEG }]);
});

// Pin for the glue (extension/src/content.ts onPicture): bytes that arrive after a post was swept into the post memory are
// kept there, because the watcher never asks for or fetches the same picture a second time, also after forget + watch.
test("A picture that was fetched once is never asked for or fetched again, also after the post was forgotten and came back", async (t) => {
  const document = page(t, `<article>${img("a", 500, 400)}</article>`);
  const asks: string[] = [];
  const { watcher, fetched, pictures, timers, runTimers } = rig({ sink: { wantsPicture: (itemId, mediaIndex) => (asks.push(`${itemId}#${mediaIndex}`), true) } });
  const item = itemOf("x", "x:21", media("a"));
  const anchor = document.querySelector("article")!;
  watcher.watch(item, anchor);
  await tick();
  assert.deepEqual(asks, ["x:21#0"]);
  assert.equal(fetched.length, 1);
  assert.equal(pictures.length, 1);

  watcher.forget("x:21");
  watcher.watch(item, anchor);
  await tick();
  // the late looks find nothing new either
  for (let i = 0; i < 4 && timers.length; i++) { runTimers(); await tick(); }
  assert.deepEqual(asks, ["x:21#0"], "wantsPicture is not asked again for the same picture");
  assert.equal(fetched.length, 1, "and nothing is fetched twice");
  assert.equal(pictures.length, 1);
});

test("An X picture address matches its media entry without query string and extension, and gets the mark", async (t) => {
  const document = page(t, `<article>${img("other", 500, 400)}${img("ABC", 500, 400)}</article>`);
  const { watcher, pictures } = rig();
  watcher.watch(itemOf("x", "x:2", media("first", "ABC")), document.querySelector("article")!);
  await tick();
  assert.deepEqual(pictures, [{ itemId: "x:2", mediaIndex: 1, image: JPEG }]);
  const [other, abc] = Array.from(document.querySelectorAll("img"));
  assert.equal(abc!.getAttribute(DOM_MARKS.media), "x:2#1");
  assert.equal(other!.hasAttribute(DOM_MARKS.media), false);
});

test("Avatars, logos, ad containers, tiny and banner-shaped pictures do not qualify", async (t) => {
  const picture = (attrs: string) => `<img width="600" height="400" ${attrs}>`;
  const document = page(t, `<article id="post">
    ${picture('id="photo" src="https://cdn.example/photos/harbour.jpg"')}
    ${picture('id="lazy" src="https://cdn.example/photos/lazyloaded.jpg"')}
    <figure class="lead lazyloaded">${picture('id="lead" src="https://cdn.example/photos/lead.jpg"')}</figure>
    <img id="tiny" src="https://cdn.example/photos/tiny.jpg" width="120" height="90">
    <img id="speck" src="https://cdn.example/photos/speck.jpg" width="100" height="80">
    <img id="banner" src="https://cdn.example/photos/banner.jpg" width="900" height="200">
    <img id="unsized" src="https://cdn.example/photos/unsized.jpg">
    ${picture('id="avatar" src="https://pbs.twimg.com/profile_images/1/face.jpg"')}
    ${picture('id="logo" src="https://cdn.example/site-logo.png"')}
    ${picture('id="gif" src="https://cdn.example/photos/dance.gif?x=1"')}
    <div class="advert-wrapper">${picture('id="advert" src="https://cdn.example/photos/chairs.jpg"')}</div>
    <div class="sponsored-box">${picture('id="sponsor" src="https://cdn.example/photos/boots.jpg"')}</div>
    <div id="ad-slot-3">${picture('id="adid" src="https://cdn.example/photos/car.jpg"')}</div>
    <figure class="inline-ad">${picture('id="adfigure" src="https://cdn.example/photos/phone.jpg"')}</figure>
    <aside>${picture('id="aside" src="https://cdn.example/photos/related.jpg"')}</aside>
    <header>${picture('id="header" src="https://cdn.example/photos/top.jpg"')}</header>
  </article>`, "https://example.org/a");
  const pick = (id: string) => document.getElementById(id) as HTMLImageElement;
  const post = document.getElementById("post")!;
  for (const id of ["photo", "lazy", "lead"]) assert.equal(qualifies(pick(id), post), true, id);
  for (const id of ["tiny", "speck", "banner", "unsized", "avatar", "logo", "gif", "advert", "sponsor", "adid", "adfigure", "aside", "header"]) {
    assert.equal(qualifies(pick(id), post), false, id);
  }
  // Inside a header a picture only counts when that header is the item's anchor (a news article's headline block).
  assert.equal(qualifies(pick("header"), post.querySelector("header")!), true);

  const { watcher, fetched } = rig();
  // "speck", not "tiny": since round 2 a 120 × 90 picture that IS a media entry of the post passes (see the test below).
  const ids = ["avatar", "logo", "speck", "advert", "photo"];
  watcher.watch(itemOf("facebook", "facebook:1", ids.map((id) => pick(id).getAttribute("src")!)), post);
  await tick();
  assert.deepEqual(fetched, ["https://cdn.example/photos/harbour.jpg"]);
});

test("Local mode fetches nothing, and nothing is fetched without wantsPicture", async (t) => {
  const document = page(t, `<article>${img("a", 500, 400)}</article>`);
  const anchor = document.querySelector("article")!;
  const local = rig({ sink: { networkAllowed: () => false } });
  local.watcher.watch(itemOf("x", "x:3", media("a")), anchor);
  await tick();
  assert.deepEqual(local.fetched, []);
  assert.deepEqual(local.timers, []);

  const unasked = rig({ sink: { wantsPicture: undefined } });
  unasked.watcher.watch(itemOf("x", "x:3", media("a")), anchor);
  await tick();
  assert.deepEqual(unasked.fetched, []);
  assert.deepEqual(unasked.timers, []);

  // Drafts, marked text and posts without a picture are not looked at.
  const skipped = rig();
  skipped.watcher.watch(itemOf("x", "x:4", media("a"), "draft"), anchor);
  skipped.watcher.watch(itemOf("x", "x:5", media("a"), "selection"), anchor);
  skipped.watcher.watch({ ...itemOf("x", "x:6", []), media: [{ type: "video", url: "https://video.twimg.com/a.mp4" }] }, anchor);
  await tick();
  assert.deepEqual(skipped.fetched, []);
});

test("Local mode: watch() does no picture work at all: no candidate search (no rectangle read), no late look, wantsPicture never asked", async (t) => {
  const document = page(t, `<article id="with">${img("a", 500, 400)}</article><article id="late"><div data-testid="tweetPhoto"></div></article>`);
  const picture = document.querySelector("img")!;
  let rects = 0;
  const real = picture.getBoundingClientRect?.bind(picture);
  Object.defineProperty(picture, "getBoundingClientRect", { configurable: true, value: () => { rects++; return real ? real() : { width: 500, height: 400 }; } });
  const asks: string[] = [];
  let allowed = false;
  const local = rig({ sink: { networkAllowed: () => allowed, wantsPicture: (itemId, mediaIndex) => (asks.push(`${itemId}#${mediaIndex}`), true) } });
  local.watcher.watch(itemOf("x", "x:30", media("a")), document.getElementById("with")!);
  local.watcher.watch(itemOf("x", "x:31", media("late")), document.getElementById("late")!);
  await tick();
  assert.equal(rects, 0, "the picture's rectangle is not read");
  assert.deepEqual(local.timers, [], "no late look is scheduled");
  assert.deepEqual(asks, []);
  assert.deepEqual(local.fetched, []);
  // the same post reported again after the switch to Cloud is looked at as usual
  allowed = true;
  local.watcher.watch(itemOf("x", "x:30", media("a")), document.getElementById("with")!);
  await tick();
  assert.ok(rects > 0);
  assert.deepEqual(asks, ["x:30#0"]);
  assert.equal(local.fetched.length, 1);
});

test("Local mode after Cloud: a second watch of the same post lets the first one go (its late looks are cancelled)", (t) => {
  const document = page(t, `<article id="late"></article>`);
  let allowed = true;
  const { watcher, timers } = rig({ sink: { networkAllowed: () => allowed } });
  const item = itemOf("x", "x:32", media("late"));
  watcher.watch(item, document.getElementById("late")!);
  assert.equal(timers.length, 1, "Cloud: a late look is due");
  allowed = false;
  watcher.watch(item, document.getElementById("late")!);
  assert.equal(timers[0]!.cancelled, true);
  assert.equal(timers.length, 1, "and no new one");
});

test("wantsPicture is asked again after 3 s and 8 s, then never again", async (t) => {
  const document = page(t, `<article>${img("a", 500, 400)}</article>`);
  const anchor = document.querySelector("article")!;
  const answers = [false, false, true];
  const asked: [string, number][] = [];
  const { watcher, fetched, pictures, timers, runTimers } = rig({
    sink: { wantsPicture: (itemId, mediaIndex) => (asked.push([itemId, mediaIndex]), answers.shift() ?? false) },
  });
  watcher.watch(itemOf("x", "x:7", media("a")), anchor);
  assert.deepEqual(timers.map((timer) => timer.ms), [3_000]);
  runTimers();
  assert.deepEqual(timers.map((timer) => timer.ms), [8_000]);
  assert.deepEqual(fetched, []);
  runTimers();
  await tick();
  assert.deepEqual(asked, [["x:7", 0], ["x:7", 0], ["x:7", 0]]);
  assert.equal(fetched.length, 1);
  assert.equal(pictures.length, 1);
  assert.deepEqual(timers, []);

  const never = rig({ sink: { wantsPicture: () => false } });
  never.watcher.watch(itemOf("x", "x:8", media("a")), anchor);
  never.runTimers();
  never.runTimers();
  never.runTimers();
  await tick();
  assert.deepEqual(never.fetched, []);
  assert.deepEqual(never.timers, []);
});

const webPage = (count: number) => Array.from({ length: count }, (_, i) =>
  `<div class="story" id="card${i}"><img src="https://img.example/photos/p${i}.jpg?w=600" width="600" height="400"></div>`).join("");

test("A web page gets at most four pictures in total", async (t) => {
  const document = page(t, webPage(5), "https://example.org/");
  const { watcher, fetched, pictures } = rig();
  for (let i = 0; i < 5; i++) {
    watcher.watch(itemOf("web", `web:c${i}`, [`https://img.example/photos/p${i}.jpg?w=300`]), document.getElementById(`card${i}`)!);
  }
  await tick();
  assert.equal(fetched.length, 4);
  assert.deepEqual(pictures.map((picture) => picture.itemId), ["web:c0", "web:c1", "web:c2", "web:c3"]);
});

test("A blob over 1 MB or of another type is refused", async (t) => {
  const document = page(t, `<article>${img("a", 500, 400)}${img("b", 500, 400)}</article>`);
  const anchor = document.querySelector("article")!;
  const large = rig({ blob: new Blob([new Uint8Array(1_000_001)], { type: "image/jpeg" }) });
  large.watcher.watch(itemOf("x", "x:9", media("a")), anchor);
  await tick();
  assert.equal(large.fetched.length, 1);
  assert.deepEqual(large.pictures, []);

  const page404 = rig({ blob: new Blob(["<html>"], { type: "text/html" }) });
  page404.watcher.watch(itemOf("x", "x:10", media("b")), anchor);
  await tick();
  assert.equal(page404.fetched.length, 1);
  assert.deepEqual(page404.pictures, []);
});

test("A picture that cannot be read on a feed is dropped, without a second try", async (t) => {
  const document = page(t, `<article>${img("a", 500, 400)}</article>`);
  const anchor = document.querySelector("article")!;
  const item = itemOf("x", "x:11", media("a"));
  const { watcher, fetched, pictures } = rig({ fail: true });
  watcher.watch(item, anchor);
  await tick();
  watcher.watch(item, anchor);
  await tick();
  assert.equal(fetched.length, 1);
  assert.deepEqual(pictures, []);
});

test("A web page without an adapter falls back to the picture's https address, inside the page budget", async (t) => {
  const document = page(t, webPage(5), "https://example.org/story");
  const { watcher, fetched, pictures } = rig({ fail: true });
  for (let i = 0; i < 5; i++) {
    watcher.watch(itemOf("web", `web:c${i}`, [`https://img.example/photos/p${i}.jpg`]), document.getElementById(`card${i}`)!);
  }
  await tick();
  assert.equal(fetched.length, 4);
  assert.deepEqual(pictures, [0, 1, 2, 3].map((i) => ({ itemId: `web:c${i}`, mediaIndex: 0, image: `https://img.example/photos/p${i}.jpg?w=600` })));
});

test("No fallback by address on a host with an adapter, and none for an http address", async (t) => {
  const sunPicture = "https://www.thesun.co.uk/wp-content/uploads/2026/12/storm-wall.jpg";
  const sun = page(t, `<div class="story"><img src="${sunPicture}?w=940" width="940" height="627"></div>`, "https://www.thesun.co.uk/");
  const failing = rig({ fail: true });
  failing.watcher.watch(itemOf("web", "web:c1", [sunPicture]), sun.querySelector<HTMLElement>(".story")!);
  await tick();
  // The adapter's reduced copy is asked for, not the full picture.
  assert.deepEqual(failing.fetched, [`${sunPicture}?w=512&quality=75&strip=all`]);
  assert.deepEqual(failing.pictures, []);

  const working = rig();
  working.watcher.watch(itemOf("web", "web:c1", [sunPicture]), sun.querySelector<HTMLElement>(".story")!);
  await tick();
  assert.deepEqual(working.pictures, [{ itemId: "web:c1", mediaIndex: 0, image: JPEG }]);

  const plain = page(t, '<div class="story"><img src="http://img.example/photos/old.jpg" width="600" height="400"></div>', "https://example.org/");
  const http = rig({ fail: true });
  http.watcher.watch(itemOf("web", "web:c2", ["http://img.example/photos/old.jpg"]), plain.querySelector<HTMLElement>(".story")!);
  await tick();
  assert.equal(http.fetched.length, 1);
  assert.deepEqual(http.pictures, []);
});

test("forget and stop drop pictures that are still waiting", async (t) => {
  const document = page(t, `<article id="one">${img("a", 500, 400)}</article><article id="two">${img("b", 500, 400)}</article><article id="three">${img("c", 500, 400)}</article>`);
  const waiting = rig({ hold: true });
  waiting.watcher.watch(itemOf("x", "x:12", media("a")), document.getElementById("one")!);
  waiting.watcher.watch(itemOf("x", "x:13", media("b")), document.getElementById("two")!);
  assert.equal(waiting.views.length, 2);
  waiting.watcher.forget("x:12");
  assert.equal(waiting.views.length, 1);
  waiting.views[0]!();
  await tick();
  assert.deepEqual(waiting.pictures.map((picture) => picture.itemId), ["x:13"]);

  // A pending second ask is cancelled, and an answer that arrives after forget is not passed on.
  const asking = rig({ sink: { wantsPicture: () => false } });
  asking.watcher.watch(itemOf("x", "x:14", media("c")), document.getElementById("three")!);
  assert.equal(asking.timers.length, 1);
  asking.watcher.stop();
  assert.equal(asking.timers[0]!.cancelled, true);

  const late = rig();
  late.watcher.watch(itemOf("x", "x:15", media("c")), document.getElementById("three")!);
  late.watcher.forget("x:15");
  await tick();
  assert.equal(late.fetched.length, 1);
  assert.deepEqual(late.pictures, []);
});

test("createScraper hands every item to the picture watcher only when the glue takes pictures", async (t) => {
  const html = `<article><h1>A headline for the picture test page</h1>
    <p>The first paragraph of the page is long enough.</p><p>The second paragraph of the page is long enough.</p><p>The third paragraph of the page is long enough.</p>
    <figure><img src="/photos/one.jpg" width="600" height="400"></figure></article>`;
  page(t, html, "https://example.org/story");
  const asked: [string, number][] = [];
  const items: FeedItem[] = [];
  const stop = createScraper("web").start({
    onItem: (item) => items.push(item),
    onPicture() {},
    networkAllowed: () => true,
    wantsPicture: (itemId, mediaIndex) => (asked.push([itemId, mediaIndex]), false),
  });
  assert.equal(items.length, 1);
  assert.deepEqual(asked, [[items[0]!.id, 0]]);
  stop();

  page(t, html, "https://example.org/story");
  const quiet: [string, number][] = [];
  createScraper("web").start({ onItem() {}, wantsPicture: (itemId, mediaIndex) => (quiet.push([itemId, mediaIndex]), false) })();
  assert.deepEqual(quiet, []);
});

// ── Round 2 ──────────────────────────────────────────────────────────────────────────────────────────

test("A small picture that IS a media entry of the post passes at 120 × 90; an unmatched one keeps the floor of 200 × 150", async (t) => {
  const lines: unknown[][] = [];
  t.mock.method(console, "debug", (...args: unknown[]) => void lines.push(args.slice(2)));
  const skipped = () => lines.splice(0).filter((line) => line[0] === "PICTURE skipped").map((line) => line[1]);
  // A four-photo grid as the layout map describes it: every cell about 257 × 144.
  const document = page(t, `<article>${["g1", "g2", "g3", "g4"].map((name) => img(name, 257, 144)).join("")}
    ${img("stranger", 257, 144)}${img("speck", 100, 80)}${img("banner", 600, 150)}${img("edge", 120, 90)}</article>`);
  const anchor = document.querySelector("article")!;
  const pick = (name: string) => document.querySelector<HTMLImageElement>(`img[src*="/${name}?"]`)!;

  assert.equal(qualifies(pick("g3"), anchor), false, "the exported two-parameter check keeps the old floor");
  assert.deepEqual(skipped(), ["small"]);

  const grid = rig();
  grid.watcher.watch(itemOf("x", "x:30", media("g1", "g2", "g3", "g4")), anchor);
  await tick();
  assert.deepEqual(grid.pictures.map((picture) => picture.mediaIndex), [0, 1, 2, 3], "all four cells, pictures 3 and 4 for the first time");
  assert.equal(pick("stranger").hasAttribute(DOM_MARKS.media), false, "the same size, but no media entry of the post: not looked at");
  assert.deepEqual(skipped(), []);

  const small = rig();
  small.watcher.watch(itemOf("x", "x:31", media("speck", "banner", "edge")), anchor);
  await tick();
  assert.deepEqual(small.pictures.map((picture) => picture.mediaIndex), [2], "exactly 120 × 90 passes");
  assert.deepEqual(skipped(), ["small", "shape"], "100 × 80 is too small also when matched; a banner (ratio 4) keeps its rule");
  assert.deepEqual(small.fetched.map((url) => url.match(/media\/(\w+)/)![1]), ["edge"]);
});

test("A matched picture whose size is only the file's own: the floor is 200 × 150 instead of 300 × 200", async (t) => {
  const document = page(t, `<article><img id="file" src="https://pbs.twimg.com/media/file?format=jpg"><img id="thumb" src="https://pbs.twimg.com/media/thumb?format=jpg"></article>`);
  const natural = (id: string, naturalWidth: number, naturalHeight: number) => Object.assign(document.getElementById(id) as HTMLImageElement, { naturalWidth, naturalHeight });
  const file = natural("file", 240, 160);
  natural("thumb", 180, 120);
  assert.equal(qualifies(file, document.querySelector("article")!), false);
  const { watcher, pictures } = rig();
  watcher.watch(itemOf("x", "x:32", media("file", "thumb")), document.querySelector("article")!);
  await tick();
  assert.deepEqual(pictures.map((picture) => picture.mediaIndex), [0]);
});

test("A picture inside a marked text root is no candidate unless it is a media entry: an emoji in an X post, an icon in a card's headline", async (t) => {
  const emoji = '<img id="emoji" src="https://abs-0.twimg.com/emoji/v2/72x72/1f35e.png" width="600" height="400" alt="🍞">';
  const x = page(t, `<article><div ${DOM_MARKS.part}="x:40">Fresh bread ${emoji}</div>${img("loaf", 500, 400)}</article>`);
  const post = rig();
  post.watcher.watch(itemOf("x", "x:40", media("loaf")), x.querySelector("article")!);
  await tick();
  assert.deepEqual(post.fetched, ["https://pbs.twimg.com/media/loaf?format=jpg&name=small"]);
  assert.equal(x.getElementById("emoji")!.hasAttribute(DOM_MARKS.media), false);
  assert.equal(x.querySelectorAll(`[${DOM_MARKS.media}]`).length, 1);

  // A teaser card: the headline (a text root since round 2) holds an icon, the card's own picture carries the scraper's mark.
  const teaser = "https://img.example/photos/storm.jpg";
  const web = page(t, `<div class="story"><img id="teaser" src="${teaser}?w=600" width="600" height="400" ${DOM_MARKS.media}="web:c9#0">
    <a href="/news/9/"><h3 ${DOM_MARKS.part}="web:c9"><img id="live" src="https://img.example/photos/live-dot.jpg" width="600" height="400"> Storm hits the pier</h3></a>
    <p ${DOM_MARKS.part}="web:c9">The lead of the card.</p></div>`, "https://example.org/");
  const card = rig();
  card.watcher.watch(itemOf("web", "web:c9", [teaser]), web.querySelector<HTMLElement>(".story")!);
  await tick();
  assert.deepEqual(card.fetched, [`${teaser}?w=600`]);
  assert.equal(web.getElementById("live")!.hasAttribute(DOM_MARKS.media), false);
  assert.equal(web.getElementById("teaser")!.getAttribute(DOM_MARKS.media), "web:c9#0");
});

// ── picture-filter-substring-and-outside-item ────────────────────────────────────────────────────────────
test("The address rule looks at whole name parts: 'iconic' is no icon and a 'badger' no badge", (t) => {
  const picture = (id: string, src: string) => `<img id="${id}" width="620" height="413" src="${src}">`;
  const document = page(t, `<div class="story" id="card">
    ${picture("iconic", "https://cdn.example/photos/iconic-harbour-photo.jpg")}
    ${picture("badger", "https://cdn.example/photos/badger-cull.jpg")}
    ${picture("pixelated", "https://cdn.example/photos/pixelated-screens.jpg")}
    ${picture("logo", "https://cdn.example/site-logo.png")}
    ${picture("logos", "https://cdn.example/logos/paper.png")}
    ${picture("icons", "https://cdn.example/icons/x.png")}
    ${picture("icon", "https://cdn.example/img/icon_share.png")}
    ${picture("avatar", "https://cdn.example/avatar/42.jpg")}
    ${picture("emoji", "https://abs-0.twimg.com/emoji/v2/72x72/26f4.png")}
    ${picture("svg", "https://cdn.example/photos/harbour.svg?v=2")}
    ${picture("profile", "https://pbs.twimg.com/profile_images/1/face.jpg")}
  </div>`, "https://www.thesun.co.uk/");
  const card = document.getElementById("card")!;
  const pick = (id: string) => document.getElementById(id) as HTMLImageElement;
  for (const id of ["iconic", "badger", "pixelated"]) assert.equal(qualifies(pick(id), card), true, id);
  for (const id of ["logo", "logos", "icons", "icon", "avatar", "emoji", "svg", "profile"]) assert.equal(qualifies(pick(id), card), false, id);
});

test("An ad-like name on something AROUND the item says nothing about its picture; inside the item it still does", (t) => {
  const picture = (id: string) => `<img id="${id}" width="620" height="413" src="https://cdn.example/photos/${id}.jpg">`;
  const card = (id: string, inner = "") => `<div class="story" id="card-${id}">${inner || picture(id)}</div>`;
  const document = page(t, `
    <section class="promo-rail">${card("rail")}</section>
    <div class="advertorial-page">${card("page")}</div>
    <div id="ad-free-layout"><div>${card("layout")}</div></div>
    <aside>${card("aside")}</aside>
    ${card("plain")}
    <div class="promo-rail">${card("inner", `<div class="advert-wrapper">${picture("inner")}</div>`)}</div>
    ${card("adid", `<div id="ad-slot-3">${picture("adid")}</div>`)}
    ${card("figure", `<figure class="inline-ad">${picture("figure")}</figure>`)}
    <div class="sponsored-layout"><article id="story">
      <header id="head"><h1>Headline</h1>${picture("lead")}</header>
      <div id="content"><figure>${picture("body")}</figure><div class="promo-box">${picture("promo")}</div><div id="ad_mid">${picture("mid")}</div></div>
    </article></div>`, "https://www.thesun.co.uk/");
  const pick = (id: string) => document.getElementById(id) as HTMLImageElement;
  for (const id of ["rail", "page", "layout", "aside", "plain"]) assert.equal(qualifies(pick(id), document.getElementById(`card-${id}`)!), true, id);
  for (const id of ["inner", "adid", "figure"]) assert.equal(qualifies(pick(id), document.getElementById(`card-${id}`)!), false, id);
  // An article: the anchor is the headline block, the pictures of the body sit beside it.
  const head = document.getElementById("head")!;
  for (const id of ["lead", "body"]) assert.equal(qualifies(pick(id), head), true, id);
  for (const id of ["promo", "mid"]) assert.equal(qualifies(pick(id), head), false, id);
  // Without an anchor nothing bounds the look upwards: as before.
  assert.equal(qualifies(pick("rail")), false);
});

// ── x-late-picture-never-checked ─────────────────────────────────────────────────────────────────────────
test("A picture that appears after its post is looked for three more times (1.5 s, 4 s, 10 s), and fetched once", async (t) => {
  const document = page(t, `<article id="slow"><div data-testid="tweetPhoto"></div></article><article id="never"></article>`);
  const { watcher, fetched, timers, runTimers } = rig();
  const anchor = document.getElementById("slow")!;
  watcher.watch(itemOf("x", "x:41", media("late")), anchor);
  assert.deepEqual(timers.map((timer) => timer.ms), [1_500]);
  runTimers(); // 1.5 s: still nothing
  await tick();
  assert.deepEqual(fetched, []);
  assert.deepEqual(timers.map((timer) => timer.ms), [2_500], "the next look, 4 s after the post");
  anchor.querySelector("div")!.innerHTML = img("late", 500, 400); // X inserts the <img> 2 s after the article
  runTimers();
  await tick();
  assert.equal(fetched.length, 1);
  assert.equal(anchor.querySelector("img")!.getAttribute(DOM_MARKS.media), "x:41#0");
  assert.equal(timers.length, 0, "found: no further look");
  runTimers();
  await tick();
  assert.equal(fetched.length, 1, "once");

  // A picture that never comes: three looks, then nothing.
  const none = rig();
  none.watcher.watch(itemOf("x", "x:42", media("never")), document.getElementById("never")!);
  const waits: number[] = [];
  while (none.timers.length) {
    waits.push(...none.timers.map((timer) => timer.ms));
    none.runTimers();
  }
  assert.deepEqual(waits, [1_500, 2_500, 6_000]);
  assert.deepEqual(none.fetched, []);
});

test("No further look once the post left the page or was forgotten", (t) => {
  const document = page(t, `<article id="gone"></article><article id="forgotten"></article>`);
  const { watcher, timers, runTimers } = rig();
  const gone = document.getElementById("gone")!;
  watcher.watch(itemOf("x", "x:43", media("a")), gone);
  runTimers();
  assert.equal(timers.length, 1);
  gone.remove();
  runTimers();
  assert.equal(timers.length, 0, "the anchor is not in the page anymore");

  watcher.watch(itemOf("x", "x:44", media("b")), document.getElementById("forgotten")!);
  runTimers();
  assert.equal(timers.length, 1);
  watcher.forget("x:44");
  assert.equal(timers[0]!.cancelled, true);
  runTimers();
  assert.equal(timers.length, 0);
});

test("The reduced copy: longest edge 1024 px, never upscaled, JPEG quality 0.85", async (t) => {
  const document = page(t, `<article>${img("wide", 600, 400)}${img("tall", 500, 400)}${img("little", 400, 300)}</article>`);
  // file sizes of the three pictures, by address
  const sizes: Record<string, [number, number]> = { wide: [4096, 2048], tall: [1500, 3000], little: [680, 453] };
  const drawn: { name: string; width: number; height: number; type: string; quality: number; closed: boolean }[] = [];
  setTestGlobals(t, {
    createImageBitmap: async (blob: Blob) => {
      const name = await blob.text();
      const [width, height] = sizes[name]!;
      const bitmap = { name, width, height, closed: false, close() { bitmap.closed = true; } };
      return bitmap;
    },
  });
  const createElement = document.createElement.bind(document);
  document.createElement = ((tag: string) => {
    if (tag !== "canvas") return createElement(tag);
    const canvas = {
      width: 0,
      height: 0,
      bitmap: undefined as { name: string; closed: boolean } | undefined,
      getContext: () => ({ drawImage: (bitmap: { name: string; closed: boolean }) => void (canvas.bitmap = bitmap) }),
      toDataURL(type: string, quality: number) {
        drawn.push({ name: canvas.bitmap!.name, width: canvas.width, height: canvas.height, type, quality, closed: canvas.bitmap!.closed });
        return `data:image/jpeg;base64,${canvas.bitmap!.name}`;
      },
    };
    return canvas;
  }) as typeof document.createElement;

  const pictures: PictureBytes[] = [];
  const sink: ScraperSink = { onItem() {}, onPicture: (picture) => pictures.push(picture), wantsPicture: () => true };
  // no `toJpeg` in the deps: the watcher's own reducer runs
  const watcher = createPictureWatcher(sink, {
    fetchBlob: async (url) => new Blob([url.match(/media\/(\w+)/)![1]!], { type: "image/jpeg" }),
    inView: (_el, cb) => (cb(), () => {}),
    now: () => 0,
    later: () => () => {},
  });
  watcher.watch(itemOf("x", "x:60", media("wide", "tall", "little")), document.querySelector("article")!);
  for (let i = 0; i < 5; i++) await tick();

  const byName = Object.fromEntries(drawn.map((d) => [d.name, d]));
  assert.deepEqual([byName.wide!.width, byName.wide!.height], [1024, 512]);
  assert.deepEqual([byName.tall!.width, byName.tall!.height], [512, 1024]);
  assert.deepEqual([byName.little!.width, byName.little!.height], [680, 453], "a smaller file keeps its size");
  for (const d of drawn) assert.deepEqual([d.type, d.quality, d.closed], ["image/jpeg", 0.85, false]);
  assert.deepEqual(pictures.map((p) => p.image).sort(), ["little", "tall", "wide"].map((name) => `data:image/jpeg;base64,${name}`));
});
