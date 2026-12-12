/**
 * The page layer (ui/layer.ts) in a fake DOM (linkedom): geometry, where the host and the boxes live, the read budget, the light sync
 * on a document scroll, the occlusion probe and its clip, re-append of a removed host. No browser, no layout engine: every rectangle
 * is a stub, the observers and `elementsFromPoint` are fakes, the clock is a fake.
 *   node --import tsx --test ui/test/layer.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { installDom } from "./dom-env";

let { window, document } = installDom();
const g = globalThis as Record<string, unknown>;
g.requestAnimationFrame = ((cb: () => void) => { cb(); return 0; }) as unknown as typeof requestAnimationFrame;

// ── fakes ────────────────────────────────────────────────────────────────────────────────
class FakeRO { static all: FakeRO[] = []; seen = new Set<Element>(); constructor(public cb: () => void) { FakeRO.all.push(this); } observe(el: Element) { this.seen.add(el); } unobserve(el: Element) { this.seen.delete(el); } disconnect() { this.seen.clear(); } }
class FakeIO {
  static all: FakeIO[] = [];
  seen = new Set<Element>();
  constructor(public cb: (recs: { target: Element; isIntersecting: boolean }[]) => void, public opts?: { rootMargin?: string }) { FakeIO.all.push(this); }
  observe(el: Element) { this.seen.add(el); }
  unobserve(el: Element) { this.seen.delete(el); }
  disconnect() { this.seen.clear(); }
}
g.ResizeObserver = FakeRO;
g.IntersectionObserver = FakeIO;

/** A fake clock: Date.now and the timers the layer uses for its scroll throttle. */
let now = 1_000_000;
let timers: { at: number; fn: () => void; id: number }[] = [];
let timerId = 0;
const realNow = Date.now;
Date.now = () => now;
g.setTimeout = ((fn: () => void, ms = 0) => { timers.push({ at: now + ms, fn, id: ++timerId }); return timerId; }) as unknown as typeof setTimeout;
g.clearTimeout = ((id: number) => { timers = timers.filter((x) => x.id !== id); }) as unknown as typeof clearTimeout;
function advance(ms: number) {
  const end = now + ms;
  for (;;) {
    const x = timers.filter((y) => y.at <= end).sort((a, b) => a.at - b.at)[0];
    if (!x) break;
    timers = timers.filter((y) => y !== x);
    now = Math.max(now, x.at);
    x.fn();
  }
  now = end;
}
process.on("exit", () => { Date.now = realNow; });

const { getLayer, boxRect, TAB } = await import("../layer");

interface R { left: number; top: number; width: number; height: number }
let rectCalls = new Map<Element, number>();
/** An element whose rectangle is `r` (mutable); every read is counted. */
function el(tag: string, r: R, parent: Element = document.body): HTMLElement & { r: R } {
  const e = document.createElement(tag) as unknown as HTMLElement & { r: R };
  e.r = r;
  (e as unknown as { getBoundingClientRect: () => unknown }).getBoundingClientRect = () => {
    rectCalls.set(e, (rectCalls.get(e) ?? 0) + 1);
    return { ...e.r, right: e.r.left + e.r.width, bottom: e.r.top + e.r.height, x: e.r.left, y: e.r.top };
  };
  parent.appendChild(e);
  return e;
}
const node = (tag = "fedo-overlay") => document.createElement(tag) as unknown as HTMLElement;
const css = (n: HTMLElement, name: string) => n.style.getPropertyValue(name) ?? "";
/** Counts style writes on a node (the node's `style` is replaced by a counting stand-in in front of the real one). */
function spy(n: HTMLElement) {
  const c = { n: 0 };
  const real = n.style;
  Object.defineProperty(n, "style", { configurable: true, value: {
    setProperty: (name: string, value: string, prio?: string) => { c.n++; real.setProperty(name, value, prio); },
    removeProperty: (name: string) => { c.n++; return real.removeProperty(name); },
    getPropertyValue: (name: string) => real.getPropertyValue(name),
  } });
  return c;
}
/** What `document.elementsFromPoint` answers; undefined = the API is missing. */
let hitAt: ((x: number, y: number) => Element[]) | undefined;
let hitCalls = 0;
function setHits(fn: typeof hitAt) {
  hitAt = fn;
  if (fn) (document as unknown as Record<string, unknown>).elementsFromPoint = (x: number, y: number) => { hitCalls++; return hitAt!(x, y); };
  else delete (document as unknown as Record<string, unknown>).elementsFromPoint;
}
function fresh() {
  getLayer().destroy();
  document.body.innerHTML = "";
  rectCalls = new Map();
  hitCalls = 0;
  timers = [];
  FakeIO.all = [];
  FakeRO.all = [];
  setHits(undefined);
  (window as unknown as Record<string, unknown>).innerWidth = 1200;
  (window as unknown as Record<string, unknown>).innerHeight = 800;
  return getLayer();
}
const fire = (target: { dispatchEvent(e: Event): boolean }, type: string, init: Record<string, unknown> = {}, props: Record<string, unknown> = {}) => {
  const ev = new window.Event(type, init);
  Object.assign(ev, props);
  target.dispatchEvent(ev as unknown as Event);
};

// ── 1 ────────────────────────────────────────────────────────────────────────────────────
test("boxRect: the four kinds, a scrolled page (origin top -1200), the compact tab", () => {
  const t = { left: 100, top: 300, width: 600, height: 200 };
  const origin = { left: 0, top: -1200 };
  assert.deepEqual(boxRect("tab", t, origin), { left: 100 + TAB.inset, top: 300 + 1200 + 200 - TAB.inside, width: 600 - 2 * TAB.inset });
  assert.deepEqual(boxRect("tab", t, origin, true), { left: 100 + TAB.insetCompact, top: 1700 - TAB.inside, width: 600 - 2 * TAB.insetCompact });
  assert.deepEqual(boxRect("cover", t, origin), { left: 100, top: 1500, width: 600, height: 200 });
  assert.deepEqual(boxRect("veil", t, { left: 10, top: 5 }), { left: 90, top: 295, width: 600, height: 200 });
  assert.deepEqual(boxRect("badge", t, origin), { left: 108, top: 1508, maxWidth: 584 });
  assert.equal(boxRect("tab", { left: 0, top: 0, width: 10, height: 10 }, { left: 0, top: 0 }).width, 0, "never a negative width");
  assert.equal(boxRect("badge", { left: 0, top: 0, width: 10, height: 10 }, { left: 0, top: 0 }).maxWidth, 0);
});

// ── 2 ────────────────────────────────────────────────────────────────────────────────────
test("put: the host hangs on <html> (not on <body>), the node is a child of the host, the target is untouched", () => {
  const layer = fresh();
  const post = el("article", { left: 100, top: 50, width: 600, height: 200 });
  post.innerHTML = `<p class="t">text</p>`;
  const before = post.outerHTML;
  const n = node();
  layer.put("tab:a", n, { kind: "tab", target: post, owner: "a" });
  assert.equal(layer.host.tagName, "FEDO-LAYER");
  assert.equal(layer.host.parentElement, document.documentElement);
  assert.equal(document.body.querySelector("fedo-layer"), null);
  assert.equal(n.parentElement, layer.host);
  assert.equal(post.outerHTML, before);
  assert.ok(layer.has("tab:a") && !layer.has("tab:b"));
  assert.equal(css(layer.host, "position"), "absolute");
  assert.equal(css(layer.host, "pointer-events"), "none");
  assert.match(css(layer.host, "contain"), /layout/);
  // placed: left = post.left + inset, top = post.bottom - inside, width = post.width - 2 * inset
  assert.equal(css(n, "position"), "absolute");
  assert.equal(css(n, "left"), "112px");
  assert.equal(css(n, "top"), `${250 - TAB.inside}px`);
  assert.equal(css(n, "width"), "576px");
  assert.equal(css(n, "display"), "block");
  assert.equal(css(n, "z-index"), "2");
  layer.put("tab:a", n, { kind: "tab", target: post, owner: "a", z: 3, compact: true });
  assert.equal(css(n, "z-index"), "3");
  assert.equal(css(n, "left"), "104px", "the compact inset");
  assert.equal(layer.host.children.length, 1, "the same key and node: still one box");
});

test("a target of 0 x 0 (no layout, hidden by the page) keeps its box hidden", () => {
  const layer = fresh();
  const post = el("article", { left: 0, top: 0, width: 0, height: 0 });
  const n = node();
  layer.put("tab:z", n, { kind: "tab", target: post, owner: "z" });
  assert.equal(css(n, "display"), "none");
  post.r = { left: 0, top: 0, width: 300, height: 100 };
  layer.flush();
  assert.equal(css(n, "display"), "block");
});

// ── 3 ────────────────────────────────────────────────────────────────────────────────────
test("read budget: 50 owners, 8 near the screen; a document scroll reads no target; the scroll throttle; an inner scroll is a full sync", () => {
  const layer = fresh();
  setHits((x, y) => posts.filter((p) => y >= p.r.top && y < p.r.top + p.r.height));
  const posts = Array.from({ length: 50 }, (_, i) => el("article", { left: 100, top: i * 100, width: 600, height: 90 }));
  const nodes = posts.map(() => node());
  // the observer answers before the first sync of each owner would matter: only the first 8 are near the screen
  posts.forEach((p, i) => layer.setOnScreen(`o${i}`, i < 8));
  posts.forEach((p, i) => layer.put(`tab:o${i}`, nodes[i]!, { kind: "tab", target: p, owner: `o${i}` }));
  rectCalls = new Map(); hitCalls = 0;
  layer.flush();
  // per near tab: one rectangle and up to three probes along the pill (review finding: one point missed a popup over its middle)
  assert.ok(layer.lastReads <= 1 + 8 + 24, `full sync reads ${layer.lastReads}`);
  assert.equal(layer.lastReads, 1 + posts.reduce((s, p) => s + (rectCalls.get(p) ?? 0), 0) + hitCalls, "lastReads counts every rect and probe");
  for (let i = 8; i < 50; i++) { assert.equal(css(nodes[i]!, "display"), "none", `o${i} hidden`); assert.equal(rectCalls.get(posts[i]!) ?? 0, 0, `o${i} not measured`); }
  for (let i = 0; i < 8; i++) { assert.equal(css(nodes[i]!, "display"), "block"); assert.equal(rectCalls.get(posts[i]!), 1, "one read per target"); }

  // a scroll of the document: boxes do not move in document coordinates → no target rect, only the origin and the probes
  rectCalls = new Map(); hitCalls = 0;
  fire(document, "scroll");
  assert.equal(posts.reduce((s, p) => s + (rectCalls.get(p) ?? 0), 0), 0, "no target rect read");
  assert.equal(layer.lastReads, 1 + hitCalls);
  assert.ok(hitCalls >= 1 && hitCalls <= 24);

  // ten scroll events within 100 ms → one light sync now (the 120 ms throttle), one more 150 ms after the last event
  advance(1000);
  let syncs = 0;
  const hostRect = layer.host.getBoundingClientRect.bind(layer.host);
  (layer.host as unknown as { getBoundingClientRect: () => unknown }).getBoundingClientRect = () => { syncs++; return hostRect(); };
  for (let i = 0; i < 10; i++) { fire(document, "scroll"); advance(10); }
  assert.equal(syncs, 1, "one light sync while the events arrive");
  advance(200);
  assert.equal(syncs, 2, "and one after the pause");
  advance(1000);
  assert.equal(syncs, 2);

  // a scroll of an inner container moves posts in document coordinates: a full sync (targets are measured again)
  rectCalls = new Map();
  fire(posts[0]!, "scroll", { bubbles: true });
  assert.equal(rectCalls.get(posts[0]!), 1);
  assert.equal(posts.slice(0, 8).reduce((s, p) => s + (rectCalls.get(p) ?? 0), 0), 8);
});

test("the layer's own observer: 300 px margin; an owner that leaves is hidden without a read, one that comes near is placed", () => {
  const layer = fresh();
  const a = el("article", { left: 0, top: 0, width: 500, height: 100 }), b = el("article", { left: 0, top: 5000, width: 500, height: 100 });
  const na = node(), nb = node();
  layer.put("tab:a", na, { kind: "tab", target: a, owner: "a" });
  layer.put("tab:b", nb, { kind: "tab", target: b, owner: "b" });
  const io = FakeIO.all[0]!;
  assert.equal(io.opts?.rootMargin, "300px 0px");
  assert.ok(io.seen.has(a) && io.seen.has(b));
  io.cb([{ target: a, isIntersecting: true }, { target: b, isIntersecting: false }]);
  assert.equal(css(na, "display"), "block");
  assert.equal(css(nb, "display"), "none");
  rectCalls = new Map();
  layer.flush();
  assert.equal(rectCalls.get(b) ?? 0, 0, "the far post is not measured");
  io.cb([{ target: b, isIntersecting: true }]);
  assert.equal(css(nb, "display"), "block", "placed as soon as it comes near");
  assert.equal(css(nb, "top"), `${5100 - TAB.inside}px`);
  layer.dropOwner("b");
  assert.ok(!io.seen.has(b), "an owner without boxes is no longer observed");
});

// ── 4 ────────────────────────────────────────────────────────────────────────────────────
test("a target that moved is followed; an unchanged rectangle writes nothing", () => {
  const layer = fresh();
  const post = el("article", { left: 100, top: 50, width: 600, height: 200 });
  const n = node();
  layer.put("cover:a", n, { kind: "cover", target: post, owner: "a" });
  assert.deepEqual([css(n, "left"), css(n, "top"), css(n, "width"), css(n, "height")], ["100px", "50px", "600px", "200px"]);
  const writes = spy(n);
  layer.flush();
  layer.sync();
  assert.equal(writes.n, 0, "same rectangle: no style write");
  post.r = { left: 100, top: 400.4, width: 600, height: 260 };
  layer.sync();
  assert.deepEqual([css(n, "left"), css(n, "top"), css(n, "height")], ["100px", "400px", "260px"]);
  assert.equal(writes.n, 2, "only the two values that changed");
});

test("the origin is the host's own rectangle: a scrolled page or an offset <html> needs no assumption", () => {
  const layer = fresh();
  (layer.host as unknown as { getBoundingClientRect: () => unknown }).getBoundingClientRect = () => ({ left: 20, top: -1200, width: 0, height: 0 });
  const post = el("article", { left: 100, top: 300, width: 600, height: 200 });
  const n = node();
  layer.put("veil:a", n, { kind: "veil", target: post, owner: "a" });
  assert.deepEqual([css(n, "left"), css(n, "top")], ["80px", "1500px"]);
});

// ── 5 ────────────────────────────────────────────────────────────────────────────────────
test("a disconnected target drops its box at the next sync; dropOwner; destroy", () => {
  const layer = fresh();
  const post = el("article", { left: 0, top: 0, width: 500, height: 100 }), img = el("img", { left: 10, top: 10, width: 200, height: 80 }, post);
  const other = el("article", { left: 0, top: 200, width: 500, height: 100 });
  layer.put("tab:a", node(), { kind: "tab", target: post, owner: "a" });
  layer.put("badge:a#0", node("fedo-media"), { kind: "badge", target: img, owner: "a", post });
  layer.put("tab:b", node(), { kind: "tab", target: other, owner: "b" });
  assert.equal(layer.host.children.length, 3);
  img.remove();
  layer.flush();
  assert.ok(!layer.has("badge:a#0") && layer.has("tab:a"), "the badge of the replaced picture is gone, the tab stays");
  assert.equal(layer.host.children.length, 2);
  layer.dropOwner("a");
  assert.ok(!layer.has("tab:a") && layer.has("tab:b"));
  layer.drop("tab:nope");
  const host = layer.host;
  layer.destroy();
  assert.equal(document.querySelector("fedo-layer"), null);
  assert.equal(host.children.length, 0);
  assert.notEqual(getLayer().host, host, "a destroyed layer is replaced by a new one");
});

// ── 6 ────────────────────────────────────────────────────────────────────────────────────
test("occlusion, small boxes: a foreign element on top hides; our own nodes are skipped; the post or its ancestor is not foreign", () => {
  const layer = fresh();
  const wrap = el("div", { left: 0, top: 0, width: 800, height: 400 });
  const post = el("article", { left: 100, top: 100, width: 600, height: 200 }, wrap);
  const inner = el("p", { left: 100, top: 100, width: 600, height: 50 }, post);
  const img = el("img", { left: 120, top: 160, width: 300, height: 120 }, post);
  const header = el("header", { left: 0, top: 0, width: 1200, height: 53 });
  const tab = node(), badge = node("fedo-media");
  const points: [number, number][] = [];
  setHits((x, y) => { points.push([x, y]); return [header, post]; });
  layer.put("tab:a", tab, { kind: "tab", target: post, owner: "a" });
  layer.put("badge:a#0", badge, { kind: "badge", target: img, owner: "a", post });
  assert.equal(css(tab, "visibility"), "hidden");
  assert.equal(css(badge, "visibility"), "hidden");
  assert.equal(css(tab, "display"), "block", "hidden = visibility, the box keeps its place");
  // the first foreign point ends the tab's probe (no second and third read for a pill that is hidden anyway)
  assert.deepEqual(points.slice(-2), [[100 + TAB.inset + 6, 297], [132, 172]], "tab: box left + 6, post bottom - 3 · badge: picture + 12");
  // a free pill is probed at three points on the same line: left end, + 114, + 228
  points.length = 0;
  setHits((x, y) => { points.push([x, y]); return [post]; });
  layer.flush();
  assert.deepEqual(points.filter(([, y]) => y === 297), [[118, 297], [232, 297], [346, 297]]);
  assert.equal(css(tab, "visibility"), "");
  // our own node first, then an element inside the post
  setHits(() => [tab, layer.host, badge, inner, post, wrap]);
  layer.flush();
  assert.equal(css(tab, "visibility"), "");
  assert.equal(css(badge, "visibility"), "");
  // an ancestor of the post (the point lies in the post's own padding of a wrapper)
  setHits(() => [wrap]);
  layer.flush();
  assert.equal(css(tab, "visibility"), "");
  // nothing at the point at all
  setHits(() => []);
  layer.flush();
  assert.equal(css(tab, "visibility"), "hidden");
  // a point outside the viewport is not probed and counts as hidden
  post.r = { left: 100, top: 700, width: 600, height: 200 };
  hitCalls = 0;
  setHits(() => [post]);
  layer.put("tab:a", tab, { kind: "tab", target: post, owner: "a" });
  layer.dropOwner("zz");
  layer.drop("badge:a#0");
  hitCalls = 0;
  layer.flush();
  assert.equal(css(tab, "visibility"), "hidden");
  assert.equal(hitCalls, 0);
  // no elementsFromPoint in this browser: no probe, everything shows
  setHits(undefined);
  layer.flush();
  assert.equal(css(tab, "visibility"), "");
});

test("occlusion, tab: a page popup over the MIDDLE of the pill hides it (three probe points); a narrow post is probed once", () => {
  const layer = fresh();
  const post = el("article", { left: 100, top: 100, width: 600, height: 200 });
  const popup = el("div", { left: 250, top: 250, width: 300, height: 100 });
  const tab = node();
  // the popup covers x 250–550 across the post's bottom edge; the pill's left end (x 118) is free
  setHits((x) => (x >= 250 && x < 550 ? [popup, post] : [post]));
  layer.put("tab:a", tab, { kind: "tab", target: post, owner: "a" });
  assert.equal(css(tab, "display"), "block");
  assert.equal(css(tab, "visibility"), "hidden", "foreign at the second point");
  popup.remove();
  setHits(() => [post]);
  layer.flush();
  assert.equal(css(tab, "visibility"), "");
  // a post narrower than the pill's insets: all three points clamp to ONE
  const small = el("article", { left: 0, top: 400, width: 20, height: 40 });
  const st = node();
  const points: number[] = [];
  setHits((x, y) => { if (y === 437) points.push(x); return [small]; });
  layer.put("tab:s", st, { kind: "tab", target: small, owner: "s", compact: true });
  assert.deepEqual(points, [10], "one probe");
  assert.equal(css(st, "visibility"), "");
});

test("a badge on a picture OUTSIDE its owner's post (article: the post is the headline block) shows, follows its own place, and still hides under a sticky header", () => {
  const layer = fresh();
  const article = el("article", { left: 0, top: 0, width: 800, height: 1200 });
  const header = el("header", { left: 0, top: 0, width: 800, height: 200 }, article);
  const body = el("div", { left: 0, top: 200, width: 800, height: 1000 }, article);
  const figure = el("figure", { left: 0, top: 400, width: 800, height: 300 }, body);
  const img = el("img", { left: 0, top: 400, width: 800, height: 300 }, figure);
  const badge = node("fedo-media");
  setHits(() => [img, figure, body, article]);
  layer.put("badge:w#0", badge, { kind: "badge", target: img, owner: "w", post: header });
  layer.flush();
  assert.equal(css(badge, "display"), "block");
  assert.equal(css(badge, "visibility"), "", "the picture itself is not foreign to its own badge");
  assert.deepEqual([css(badge, "left"), css(badge, "top")], ["8px", "408px"]);
  // the headline block scrolls far away: the picture's badge does not follow the post's observer
  const io = FakeIO.all[0]!;
  assert.ok(io.seen.has(header));
  io.cb([{ target: header, isIntersecting: false }]);
  layer.flush();
  assert.equal(css(badge, "display"), "block", "still placed while the headline is off screen");
  assert.equal(css(badge, "visibility"), "");
  // a caption overlay inside the same figure is not foreign
  const cap = el("figcaption", { left: 0, top: 400, width: 800, height: 40 }, figure);
  setHits(() => [cap, figure, body, article]);
  layer.flush();
  assert.equal(css(badge, "visibility"), "");
  // a sticky header of the page over the picture's corner still hides it
  const sticky = el("nav", { left: 0, top: 0, width: 1200, height: 500 });
  setHits(() => [sticky, img, figure, body, article]);
  layer.flush();
  assert.equal(css(badge, "visibility"), "hidden");
  // an explicit override (pages without an observer) still wins
  setHits(() => [img]);
  layer.setOnScreen("w", false);
  layer.flush();
  assert.equal(css(badge, "display"), "none");
  // a badge INSIDE the post keeps following the post
  const inner = el("img", { left: 10, top: 10, width: 100, height: 100 }, header);
  const b2 = node("fedo-media");
  layer.setOnScreen("w", true);
  io.cb([{ target: header, isIntersecting: true }]);
  layer.put("badge:w#1", b2, { kind: "badge", target: inner, owner: "w", post: header });
  layer.flush();
  assert.equal(css(b2, "display"), "block");
  layer.setOnScreen("w", false);
  layer.flush();
  assert.equal(css(b2, "display"), "none");
});

test("a target in a sticky container: the sync after the scroll came to rest measures it again (the light syncs cannot see it moved)", () => {
  const layer = fresh();
  let scrollY = 0;
  (layer.host as unknown as { getBoundingClientRect: () => unknown }).getBoundingClientRect = () => ({ left: 0, top: -scrollY, width: 0, height: 0 });
  // the card keeps its place in the viewport (position: sticky), so it moves in document coordinates
  const card = el("article", { left: 100, top: 100, width: 600, height: 120 });
  const tab = node();
  setHits(() => [card]);
  layer.put("tab:s", tab, { kind: "tab", target: card, owner: "s" });
  assert.equal(css(tab, "top"), `${100 + 120 - TAB.inside}px`);
  advance(1000);
  rectCalls = new Map();
  for (let i = 1; i <= 10; i++) { scrollY = i * 60; fire(document, "scroll"); advance(10); }
  assert.equal(rectCalls.get(card) ?? 0, 0, "while the page scrolls no target is read");
  advance(200);
  assert.equal(rectCalls.get(card), 1, "one read after the last scroll event");
  assert.equal(css(tab, "top"), `${100 + 120 - TAB.inside + 600}px`);
  assert.equal(css(tab, "visibility"), "");
});

// ── 7 ────────────────────────────────────────────────────────────────────────────────────
test("occlusion, cover: clipped under a page header (never unclipped, never hidden), clipped at the bottom, hidden at the middle", () => {
  const layer = fresh();
  const post = el("article", { left: 100, top: 0, width: 600, height: 400 });
  const header = el("header", { left: 0, top: 0, width: 1200, height: 53 });
  const barEl = el("footer", { left: 0, top: 340, width: 1200, height: 60 });
  const cover = node("fedo-block");
  setHits((_x, y) => (y < 53 ? [cover, header, post] : [cover, post]));
  layer.put("cover:a", cover, { kind: "cover", target: post, owner: "a" });
  const top = /^inset\((\d+)px 0 0px 0\)$/.exec(css(cover, "clip-path"));
  assert.ok(top, `clip-path is "${css(cover, "clip-path")}"`);
  assert.ok(Number(top![1]) >= 53 && Number(top![1]) <= 57, `top clip ${top![1]}`);
  assert.equal(css(cover, "visibility"), "");
  assert.equal(css(cover, "display"), "block");
  // the post's top is above the viewport: the clip is measured from the BOX's top, the header still ends at viewport y 53
  post.r = { left: 100, top: -100, width: 600, height: 400 };
  layer.flush();
  const up = /^inset\((\d+)px 0 0px 0\)$/.exec(css(cover, "clip-path"));
  assert.ok(up && Number(up[1]) >= 153 && Number(up[1]) <= 157, `clip ${css(cover, "clip-path")}`);
  // foreign at the bottom
  post.r = { left: 100, top: 0, width: 600, height: 400 };
  setHits((_x, y) => (y >= 340 ? [barEl, post] : [post]));
  layer.flush();
  const bottom = /^inset\(0px 0 (\d+)px 0\)$/.exec(css(cover, "clip-path"));
  assert.ok(bottom && Number(bottom[1]) >= 60 && Number(bottom[1]) <= 64, `bottom clip ${css(cover, "clip-path")}`);
  // nothing foreign: no clip at all
  setHits(() => [post]);
  layer.flush();
  assert.equal(css(cover, "clip-path"), "");
  assert.equal(css(cover, "visibility"), "");
  assert.equal(layer.lastReads, 1 + 1 + 3, "origin + target + three probes");
  // foreign at the middle (a dialog over the post): hidden
  setHits(() => [header]);
  layer.flush();
  assert.equal(css(cover, "visibility"), "hidden");
  assert.equal(css(cover, "clip-path"), "");
  // a light sync (document scroll) updates the clip without measuring the post
  setHits((_x, y) => (y < 53 ? [header] : [post]));
  advance(1000);
  rectCalls = new Map();
  fire(document, "scroll");
  assert.match(css(cover, "clip-path"), /^inset\(5\dpx 0 0px 0\)$/);
  assert.equal(css(cover, "visibility"), "");
  assert.equal(rectCalls.get(post) ?? 0, 0);
  // a veil behaves the same; a cover that is not on screen at all is neither probed nor hidden
  const veil = node("fedo-veil");
  post.r = { left: 100, top: 2000, width: 600, height: 400 };
  layer.put("veil:a", veil, { kind: "veil", target: post, owner: "a" });
  assert.equal(css(veil, "visibility"), "");
  assert.equal(css(cover, "visibility"), "");
  assert.equal(css(veil, "z-index"), "0");
  assert.equal(css(cover, "z-index"), "1");
});

// ── 8 ────────────────────────────────────────────────────────────────────────────────────
test("a resize of one post re-measures the others too (what grows above shifts what is below); the page body is observed", () => {
  const layer = fresh();
  const a = el("article", { left: 0, top: 0, width: 500, height: 100 }), b = el("article", { left: 0, top: 100, width: 500, height: 100 });
  const nb = node();
  layer.put("tab:a", node(), { kind: "tab", target: a, owner: "a" });
  layer.put("tab:b", nb, { kind: "tab", target: b, owner: "b" });
  const ro = FakeRO.all[0]!;
  assert.ok(ro.seen.has(a) && ro.seen.has(b) && ro.seen.has(document.body as unknown as Element));
  a.r = { left: 0, top: 0, width: 500, height: 180 };
  b.r = { left: 0, top: 180, width: 500, height: 100 };
  rectCalls = new Map();
  ro.cb();
  assert.equal(rectCalls.get(b), 1);
  assert.equal(css(nb, "top"), `${280 - TAB.inside}px`);
  // a window resize is a full sync too
  rectCalls = new Map();
  fire(window as unknown as { dispatchEvent(e: Event): boolean }, "resize");
  assert.equal(rectCalls.get(a), 1);
});

// ── 9 ────────────────────────────────────────────────────────────────────────────────────
test("the page removed the host: THE SAME element comes back at the next sync, with its boxes and with a child others appended", () => {
  const layer = fresh();
  const post = el("article", { left: 0, top: 0, width: 500, height: 100 });
  const n = node();
  layer.put("tab:a", n, { kind: "tab", target: post, owner: "a" });
  const tip = document.createElement("fedo-tip");
  layer.host.appendChild(tip);
  const host = layer.host;
  host.remove();
  assert.equal(document.querySelector("fedo-layer"), null);
  layer.sync();
  assert.equal(document.querySelector("fedo-layer"), host);
  assert.equal(layer.host, host);
  assert.equal(host.parentElement, document.documentElement);
  assert.equal(n.parentElement, host);
  assert.equal(tip.parentElement, host);
  assert.equal(document.querySelectorAll("fedo-layer").length, 1);
});

// ── 10 ───────────────────────────────────────────────────────────────────────────────────
test("keys: typing books nothing, Escape books a sync now and one 300 ms later; a click does the same", () => {
  const layer = fresh();
  const post = el("article", { left: 0, top: 0, width: 500, height: 100 });
  layer.put("tab:a", node(), { kind: "tab", target: post, owner: "a" });
  const count = () => rectCalls.get(post) ?? 0;
  rectCalls = new Map();
  fire(document.body, "keydown", { bubbles: true }, { key: "a" });
  advance(400);
  assert.equal(count(), 0, "typing costs nothing");
  fire(document.body, "keydown", { bubbles: true }, { key: "Escape" });
  assert.equal(count(), 1);
  advance(300);
  assert.equal(count(), 2, "once more after a page transition");
  fire(document.body, "click", { bubbles: true });
  assert.equal(count(), 3);
  advance(300);
  assert.equal(count(), 4);
  layer.destroy();
  fire(document.body, "click", { bubbles: true });
  advance(300);
  assert.equal(count(), 4, "a destroyed layer listens to nothing");
});

test("a throwing page API hides the box and never throws into the caller", () => {
  const layer = fresh();
  const post = el("article", { left: 0, top: 0, width: 500, height: 100 });
  (post as unknown as { getBoundingClientRect: () => unknown }).getBoundingClientRect = () => { throw new Error("detached frame"); };
  const n = node();
  assert.doesNotThrow(() => { layer.put("tab:a", n, { kind: "tab", target: post, owner: "a" }); layer.flush(); });
  assert.equal(css(n, "display"), "none");
  const ok = el("article", { left: 0, top: 0, width: 500, height: 100 });
  const m = node();
  setHits(() => { throw new Error("no hit testing"); });
  assert.doesNotThrow(() => layer.put("tab:b", m, { kind: "tab", target: ok, owner: "b" }));
  assert.equal(css(m, "visibility"), "hidden");
});

test("the resting chip: its numbers keep it small and off the post's action row; the box stays as wide as the post", () => {
  assert.ok(TAB.rest <= 16, "at most 16 px high");
  assert.ok(TAB.restMax <= 182, "at most 182 px wide (140 + 30 %)");
  assert.equal(TAB.restMaxCompact, 140, "teaser cards keep the old cap");
  assert.equal(TAB.inside, 2, "no deeper on the post than the pill was (5 covered the lower edge of the reply / repost counts on X)");
  assert.ok(TAB.rest - TAB.inside <= 12, "what lies below the post's edge fits the next post's top padding on X");
  // the layer places the tab's box as before: the chip sits at its left end, and the full line needs the post's width
  assert.deepEqual(boxRect("tab", { left: 100, top: 300, width: 600, height: 200 }, { left: 0, top: 0 }), { left: 100 + TAB.inset, top: 500 - TAB.inside, width: 600 - 2 * TAB.inset });
});

test("getLayer: one layer per page; a new document gets a new layer whose host belongs to it", () => {
  const layer = fresh();
  assert.equal(getLayer(), layer);
  const oldHost = layer.host;
  ({ window, document } = installDom());
  g.requestAnimationFrame = ((cb: () => void) => { cb(); return 0; }) as unknown as typeof requestAnimationFrame;
  const next = getLayer();
  assert.notEqual(next, layer);
  assert.equal(next.host.ownerDocument, document);
  assert.equal(next.host.parentElement, document.documentElement);
  assert.equal(oldHost.isConnected, false, "the old layer was destroyed");
  next.destroy();
});
