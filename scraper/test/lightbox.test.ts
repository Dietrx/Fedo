/**
 * scraper/lightbox.ts (which picture the reader has in front of them) and `pictureCopy` (scraper/pictures.ts) on linkedom.
 * linkedom lays nothing out: every rectangle is stubbed per element, `document.elementsFromPoint` is a fake, and the window
 * size and the address path are passed in. X's viewer markup in x-lightbox.html is hand-written and UNVERIFIED.
 */
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseHTML } from "linkedom";
import { DOM_MARKS } from "@contracts";
import { HOVER_MIN, LIGHTBOX_MIN, inTopLayer, lightboxPicture, mediaIndexOf, pictureAt, pictureKey, pictureOwner, uncovered } from "../lightbox";
import { pictureCopy, type PictureDeps } from "../pictures";
import { setTestGlobals } from "./test-globals";

const LIGHTBOX = readFileSync(new URL("./fixtures/x-lightbox.html", import.meta.url), "utf8");
const CELL = readFileSync(new URL("./fixtures/x-cell.html", import.meta.url), "utf8");

/** 1,500,000 px²: 12 % = 180,000 px². */
const VIEW = { width: 1500, height: 1000 };
const PHOTO_PATH = "/harbour_news/status/5001/photo/1";
const JPEG = "data:image/jpeg;base64,AAAA";
const restored = new WeakSet<TestContext>();

function page(t: TestContext, html: string, url = "https://x.com/home"): Document {
  const { document } = parseHTML(html.includes("<html") ? html : `<!doctype html><html><body>${html}</body></html>`);
  const globals = { document, location: new URL(url) };
  // A test may open several pages: the globals are restored once, to what they were before the test.
  if (!restored.has(t)) setTestGlobals(t, globals);
  else for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  restored.add(t);
  return document as unknown as Document;
}

type Rect = { left: number; top: number; width: number; height: number };

/** The element's viewport rectangle, as a browser would report it after layout. */
function place(el: Element | null, rect: Rect): HTMLImageElement {
  assert.ok(el, "element exists");
  const value = () => ({ ...rect, x: rect.left, y: rect.top, right: rect.left + rect.width, bottom: rect.top + rect.height });
  Object.defineProperty(el, "getBoundingClientRect", { configurable: true, value });
  return el as HTMLImageElement;
}

/** What `doc.elementsFromPoint` answers; `null` = the browser has no such API. */
function hits(doc: Document, answer: ((x: number, y: number) => Element[]) | null) {
  if (answer) Object.defineProperty(doc, "elementsFromPoint", { configurable: true, value: answer });
  else Object.defineProperty(doc, "elementsFromPoint", { configurable: true, value: undefined });
}

/** `el.matches` answers these selectors as given ("throw" = an engine that does not know it); every other selector as before. */
function states(el: Element | null, answers: Record<string, boolean | "throw">) {
  assert.ok(el, "element exists");
  const own = el.matches.bind(el);
  Object.defineProperty(el, "matches", {
    configurable: true,
    value: (selector: string) => {
      const answer = answers[selector];
      if (answer === "throw") throw new SyntaxError(`unknown pseudo-class ${selector}`);
      return answer ?? own(selector);
    },
  });
}

/** The fixture laid out in a 1500 × 1000 window: the photo area left, the side column (350 px) right. */
function viewerPage(t: TestContext) {
  const doc = page(t, LIGHTBOX, `https://x.com${PHOTO_PATH}`);
  const large = place(doc.getElementById("viewer-photo"), { left: 125, top: 200, width: 900, height: 600 });
  const reply = place(doc.getElementById("reply-photo"), { left: 1175, top: 300, width: 300, height: 200 });
  const avatar = place(doc.getElementById("avatar"), { left: 1175, top: 220, width: 40, height: 40 });
  // The feed photo still lies under the viewer's backdrop.
  const feed = place(doc.getElementById("feed-photo"), { left: 300, top: 400, width: 500, height: 280 });
  return { doc, large, reply, avatar, feed };
}

test("The limits are the plan's", () => {
  assert.deepEqual({ ...LIGHTBOX_MIN }, { width: 240, height: 180, viewShare: 0.12 });
  assert.deepEqual({ ...HOVER_MIN }, { width: 300, height: 200 });
});

test("x-lightbox.html: the viewer's large picture is found, not the reply photo (4 % of the window) and not the avatar", (t) => {
  const { doc, large, reply, avatar } = viewerPage(t);
  assert.equal(lightboxPicture(doc, VIEW, PHOTO_PATH), large);
  assert.equal(large.getAttribute("src"), "https://pbs.twimg.com/media/AAA?format=jpg&name=large");
  assert.equal((reply.getBoundingClientRect().width * reply.getBoundingClientRect().height) / (VIEW.width * VIEW.height), 0.04);

  // Without the large picture: the reply photo is under the 12 % floor, and an avatar drawn large is still no candidate.
  place(avatar, { left: 300, top: 200, width: 600, height: 600 });
  large.remove();
  assert.equal(lightboxPicture(doc, VIEW, "/home"), undefined);
});

test("The viewer closed (dialog removed): nothing", (t) => {
  const { doc } = viewerPage(t);
  doc.getElementById("layers")!.remove();
  assert.equal(lightboxPicture(doc, VIEW, "/home"), undefined);
});

test("x-cell.html alone (no viewer open): nothing, however large its photo is drawn", (t) => {
  const doc = page(t, CELL);
  for (const img of doc.querySelectorAll("img")) place(img, { left: 100, top: 100, width: 900, height: 600 });
  assert.equal(lightboxPicture(doc, VIEW, "/home"), undefined);
});

test("Two large pictures side by side, one mostly outside the window: the one with the larger visible part", (t) => {
  const doc = page(t, `<div role="dialog" aria-modal="true">
    <img id="outside" src="https://pbs.twimg.com/media/P1?format=jpg&name=large">
    <img id="inside" src="https://pbs.twimg.com/media/P2?format=jpg&name=large">
    <img id="narrow" src="https://pbs.twimg.com/media/P3?format=jpg&name=large">
  </div>`);
  // 900 × 600 rendered each; visible: 300 × 600 (12 %, enough on its own) against 900 × 600.
  place(doc.getElementById("outside"), { left: -600, top: 200, width: 900, height: 600 });
  const inside = place(doc.getElementById("inside"), { left: 300, top: 200, width: 900, height: 600 });
  // rendered narrower than 240 px: never a viewer picture, however tall
  place(doc.getElementById("narrow"), { left: 0, top: 0, width: 230, height: 1000 });
  assert.equal(lightboxPicture(doc, VIEW, "/home"), inside);

  // the visible one moved out of the window too: the other one is still 12 % of the window
  place(inside, { left: 1500, top: 200, width: 900, height: 600 });
  assert.equal(lightboxPicture(doc, VIEW, "/home")?.id, "outside");
  // and with less than 12 % visible: nothing
  place(doc.getElementById("outside"), { left: -700, top: 200, width: 900, height: 600 });
  assert.equal(lightboxPicture(doc, VIEW, "/home"), undefined);
});

test("No dialog role on X's photo route: the largest uncovered pbs.twimg.com/media picture; on /home nothing", (t) => {
  const doc = page(t, `<main><article><img id="feed" src="https://pbs.twimg.com/media/AAA?format=jpg&name=small"></article></main>
    <div id="viewer"><img id="big" src="https://pbs.twimg.com/media/AAA?format=jpg&name=large"><img id="other" src="https://img.example/photos/big.jpg"></div>`);
  const big = place(doc.getElementById("big"), { left: 300, top: 200, width: 900, height: 600 });
  // the feed photo is drawn even larger, but lies under the viewer; a picture of another host is never taken by this rule
  place(doc.getElementById("feed"), { left: 250, top: 150, width: 1000, height: 700 });
  place(doc.getElementById("other"), { left: 0, top: 0, width: 1500, height: 1000 });
  const viewer = doc.getElementById("viewer")!;
  hits(doc, (x, y) => (x >= 300 && x < 1200 && y >= 200 && y < 800 ? [big, viewer, doc.body] : [viewer, doc.body]));

  assert.equal(lightboxPicture(doc, VIEW, "/harbour_news/status/5001/photo/1"), big);
  assert.equal(lightboxPicture(doc, VIEW, "/home"), undefined);
  assert.equal(lightboxPicture(doc, VIEW, "/harbour_news/status/5001"), undefined, "the post's own page is no viewer");
});

test("inTopLayer: a modal native dialog or an open popover; such a picture is never returned", (t) => {
  const doc = page(t, `<dialog id="modal" open><div><img id="in-modal" src="https://pbs.twimg.com/media/D1?format=jpg&name=large"></div></dialog>
    <div id="pop" popover><img id="in-pop" src="https://pbs.twimg.com/media/D2?format=jpg&name=large"></div>
    <img id="plain" src="https://pbs.twimg.com/media/D3?format=jpg&name=large">`);
  const inModal = place(doc.getElementById("in-modal"), { left: 300, top: 200, width: 900, height: 600 });
  const inPop = place(doc.getElementById("in-pop"), { left: 300, top: 200, width: 900, height: 600 });
  const plain = place(doc.getElementById("plain"), { left: 300, top: 200, width: 900, height: 600 });

  states(doc.getElementById("modal"), { ":modal": true });
  states(doc.getElementById("pop"), { ":popover-open": true });
  assert.equal(inTopLayer(inModal), true);
  assert.equal(inTopLayer(inPop), true);
  assert.equal(inTopLayer(plain), false);
  assert.equal(lightboxPicture(doc, VIEW, "/home"), undefined);
  hits(doc, () => [inModal, inPop, plain, doc.body]);
  assert.equal(pictureAt(750, 500, doc), plain, "the pictures in the top layer are passed over");

  // a dialog[open] that is not modal: its picture is the viewer's picture
  states(doc.getElementById("modal"), { ":modal": false });
  assert.equal(inTopLayer(inModal), false);
  assert.equal(lightboxPicture(doc, VIEW, "/home"), inModal);
  assert.equal(pictureAt(750, 500, doc), inModal);

  // an engine that does not know the pseudo-classes: false
  states(doc.getElementById("modal"), { ":modal": "throw" });
  states(doc.getElementById("pop"), { ":popover-open": "throw" });
  assert.equal(inTopLayer(inModal), false);
  assert.equal(inTopLayer(inPop), false);
});

test("inTopLayer: a non-modal dialog inside a modal one is still in the top layer", (t) => {
  const doc = page(t, `<dialog id="outer" open><dialog id="inner" open><img id="p" src="https://pbs.twimg.com/media/D4?format=jpg&name=large"></dialog></dialog>`);
  states(doc.getElementById("outer"), { ":modal": true });
  states(doc.getElementById("inner"), { ":modal": false });
  assert.equal(inTopLayer(doc.getElementById("p")!), true);
});

test("pictureOwner: the scraper's mark (split at the last #), else X's photo route, else nothing", (t) => {
  const doc = page(t, `<img id="marked" ${DOM_MARKS.media}="web:article-1#2" src="https://img.example/a.jpg">
    <img id="hash" ${DOM_MARKS.media}="web:https://example.org/story#top#1" src="https://img.example/b.jpg">
    <img id="plain" src="https://pbs.twimg.com/media/AAA?format=jpg&name=large">
    <img id="broken" ${DOM_MARKS.media}="web:article-1#" src="https://img.example/c.jpg">`);
  const el = (id: string) => doc.getElementById(id) as unknown as HTMLImageElement;
  assert.deepEqual(pictureOwner(el("marked"), "/home"), { itemId: "web:article-1", mediaIndex: 2 });
  assert.deepEqual(pictureOwner(el("hash"), "/home"), { itemId: "web:https://example.org/story#top", mediaIndex: 1 });
  assert.deepEqual(pictureOwner(el("marked"), "/harbour_news/status/5001/photo/2"), { itemId: "web:article-1", mediaIndex: 2 }, "the mark wins");
  assert.deepEqual(pictureOwner(el("plain"), "/harbour_news/status/5001/photo/2"), { itemId: "x:5001", photo: 2 });
  assert.deepEqual(pictureOwner(el("plain"), "/home"), {});
  assert.deepEqual(pictureOwner(el("broken"), "/home"), {}, "a mark without an index says nothing");
});

test("mediaIndexOf: the same picture by address, else photo - 1 when that is an image, else the only image", (t) => {
  const doc = page(t, `<img id="large" src="https://pbs.twimg.com/media/AAA?format=jpg&name=large"><img id="none">`);
  const large = doc.getElementById("large") as unknown as HTMLImageElement;
  const image = (name: string) => ({ type: "image", url: `https://pbs.twimg.com/media/${name}?format=jpg&name=small` });
  const video = { type: "video", url: "https://video.twimg.com/v.mp4" };

  assert.equal(mediaIndexOf(large, [image("BBB"), image("AAA")]), 1, "name=large against name=small of the same picture");
  assert.equal(mediaIndexOf(large, [{ type: "image", url: "https://pbs.twimg.com/media/AAA.jpg" }, image("BBB")], 2), 0, "the address beats the photo number");
  assert.equal(mediaIndexOf(large, [image("X1"), image("X2"), image("X3")], 2), 1);
  assert.equal(mediaIndexOf(large, [image("X1"), video, image("X3")], 2), undefined, "a video at that place");
  assert.equal(mediaIndexOf(large, [video, image("X1")]), 1, "exactly one image entry");
  assert.equal(mediaIndexOf(large, [image("X1"), image("X2")]), undefined);
  // no address at all: an entry without an address is never "the same picture"
  assert.equal(mediaIndexOf(doc.getElementById("none") as unknown as HTMLImageElement, [{ type: "image" }, image("X1")]), undefined);
});

test("pictureKey: one key per picture, whatever size it is shown in", (t) => {
  const doc = page(t, `<img id="a" src="https://pbs.twimg.com/media/AAA?format=jpg&name=large"><img id="b" src="https://pbs.twimg.com/media/AAA.jpg"><img id="c">`);
  const el = (id: string) => doc.getElementById(id) as unknown as HTMLImageElement;
  assert.equal(pictureKey(el("a")), "https://pbs.twimg.com/media/AAA");
  assert.equal(pictureKey(el("b")), pictureKey(el("a")));
  assert.equal(pictureKey(el("c")), "");
});

test("pictureAt and uncovered with a stubbed elementsFromPoint", (t) => {
  const doc = page(t, `<fedo-picture id="ours"></fedo-picture><div id="popup"></div>
    <a id="link" href="/story"><img id="tiny" src="https://img.example/photos/tiny.jpg"></a>
    <a href="/teaser"><img id="teaser" src="https://img.example/photos/teaser.jpg"></a>
    <a id="article-link" href="/article"><img id="article" src="https://img.example/photos/article.jpg"></a>`);
  const ours = doc.getElementById("ours")!;
  const popup = doc.getElementById("popup")!;
  const link = doc.getElementById("article-link")!;
  const tiny = place(doc.getElementById("tiny"), { left: 0, top: 0, width: 150, height: 100 });
  const teaser = place(doc.getElementById("teaser"), { left: 0, top: 200, width: 286, height: 191 });
  const article = place(doc.getElementById("article"), { left: 100, top: 500, width: 620, height: 400 });
  assert.equal(ours.tagName, "FEDO-PICTURE");

  let stack: Element[] = [];
  hits(doc, () => stack);

  stack = [ours, article, link, doc.body];
  assert.equal(pictureAt(410, 700, doc), article, "Contra's own element on top is passed over");
  assert.equal(uncovered(article, doc), true);

  stack = [link, article, doc.body];
  assert.equal(uncovered(article, doc), true, "the picture's own link above it");
  assert.equal(pictureAt(410, 700, doc, HOVER_MIN), article, "620 × 400 passes the hover floor");

  stack = [popup, article, link, doc.body];
  assert.equal(uncovered(article, doc), false, "a foreign element at the centre");

  stack = [tiny, doc.body];
  assert.equal(pictureAt(75, 50, doc), undefined, "150 × 100 does not qualify");

  stack = [teaser, doc.body];
  assert.equal(pictureAt(143, 295, doc), teaser, "286 × 191 qualifies as such");
  assert.equal(pictureAt(143, 295, doc, HOVER_MIN), undefined, "but not for the hover rule");

  stack = [popup, doc.body];
  assert.equal(pictureAt(10, 10, doc), undefined);

  // a centre outside the window
  place(article, { left: -900, top: 500, width: 620, height: 400 });
  stack = [article, doc.body];
  assert.equal(uncovered(article, doc), false);

  // a browser without elementsFromPoint
  hits(doc, null);
  assert.equal(pictureAt(410, 700, doc), undefined);
  assert.equal(uncovered(teaser, doc), false);
});

test("lightbox.ts writes nothing into the page", (t) => {
  const { doc } = viewerPage(t);
  // linkedom adds a <head> the first time `document.body` is read (a browser's parsed page always has one): the stub's own
  // read of the body happens here, before the snapshot.
  const body = doc.body;
  hits(doc, () => [doc.getElementById("viewer-photo")!, body]);
  const before = doc.documentElement.outerHTML;
  lightboxPicture(doc, VIEW, PHOTO_PATH);
  lightboxPicture(doc, VIEW, "/home");
  const large = doc.getElementById("viewer-photo") as unknown as HTMLImageElement;
  pictureAt(575, 500, doc, HOVER_MIN);
  uncovered(large, doc);
  pictureOwner(large, PHOTO_PATH);
  pictureKey(large);
  inTopLayer(large);
  assert.equal(doc.documentElement.outerHTML, before);
});

/** Fakes for the fetch and the reducer of `pictureCopy`. */
function copier(options: { fail?: boolean; blob?: Blob } = {}) {
  const fetched: string[] = [];
  const deps: Pick<PictureDeps, "fetchBlob" | "toJpeg"> = {
    async fetchBlob(url) {
      fetched.push(url);
      if (options.fail) throw new TypeError("Failed to fetch");
      return options.blob ?? new Blob(["picture"], { type: "image/jpeg" });
    },
    toJpeg: async () => JPEG,
  };
  return { deps, fetched };
}

const imgOf = (doc: Document) => doc.querySelector("img") as unknown as HTMLImageElement;

test("pictureCopy: a reduced copy, else the https address, else nothing", async (t) => {
  const photo = "https://pbs.twimg.com/media/AAA?format=jpg&name=large";
  let doc = page(t, `<img src="${photo}">`);

  const working = copier();
  assert.equal(await pictureCopy(imgOf(doc), working.deps), JPEG);
  assert.deepEqual(working.fetched, [photo]);

  // 13 MB: over the ceiling of 12 MB
  const big = copier({ blob: new Blob([new Uint8Array(13_000_000)], { type: "image/jpeg" }) });
  assert.equal(await pictureCopy(imgOf(doc), big.deps), photo);
  // not a picture at all
  const html = copier({ blob: new Blob(["<html>"], { type: "text/html" }) });
  assert.equal(await pictureCopy(imgOf(doc), html.deps), photo);

  // a fetch that fails on a feed (x.com): the address, unlike the automatic watcher
  const failing = copier({ fail: true });
  assert.equal(await pictureCopy(imgOf(doc), failing.deps), photo);

  // an http address after a failed fetch: nothing
  doc = page(t, `<img src="http://img.example/photos/old.jpg">`, "https://example.org/");
  assert.equal(await pictureCopy(imgOf(doc), copier({ fail: true }).deps), undefined);

  // an address longer than 2,000 characters after a failed fetch: nothing
  const long = `https://img.example/photos/p.jpg?sig=${"a".repeat(2_000)}`;
  doc = page(t, `<img src="${long}">`, "https://example.org/");
  assert.equal(await pictureCopy(imgOf(doc), copier({ fail: true }).deps), undefined);
});

test("pictureCopy on a news host: the adapter's small copy only for its own host; a slideshow host falls back to the address", async (t) => {
  const sunPicture = "https://www.thesun.co.uk/wp-content/uploads/2026/12/storm-wall.jpg";
  let doc = page(t, `<img src="${sunPicture}?w=940">`, "https://www.thesun.co.uk/news/1/");
  const own = copier();
  assert.equal(await pictureCopy(imgOf(doc), own.deps), JPEG);
  assert.deepEqual(own.fetched, [`${sunPicture}?w=512&quality=75&strip=all`]);

  // a picture of the site's slideshow on another host that sends no CORS header
  const slide = "https://cdn.slides.example/gallery/storm-wall-1600.jpg";
  doc = page(t, `<img src="${slide}">`, "https://www.thesun.co.uk/news/1/");
  const failing = copier({ fail: true });
  assert.equal(await pictureCopy(imgOf(doc), failing.deps), slide);
  assert.deepEqual(failing.fetched, [slide], "the address itself was fetched, not an adapter copy");
});

test("pictureCopy: a data: picture is reduced, a javascript: source gives nothing and is never fetched", async (t) => {
  const png = "data:image/png;base64,iVBORw0KGgo=";
  let doc = page(t, `<img src="${png}">`);
  const reduced = copier();
  assert.equal(await pictureCopy(imgOf(doc), reduced.deps), JPEG);
  assert.deepEqual(reduced.fetched, [png]);

  doc = page(t, `<img src="javascript:alert(1)">`);
  const none = copier();
  assert.equal(await pictureCopy(imgOf(doc), none.deps), undefined);
  assert.deepEqual(none.fetched, []);

  doc = page(t, `<img>`);
  assert.equal(await pictureCopy(imgOf(doc), copier().deps), undefined, "no address at all");
});
