/**
 * Review fixes (round 1): script clicks cannot start cloud checks, removed/cleared posts drop late answers,
 * clear() stops the ticker and the storage subscription, stats-only changes do not re-render, calm mode can be
 * revealed from the buddy, only the observer picks the post in view, invalid media indices and fact-check answers
 * are rejected, two pictures in one container get two badges (boxes in the page layer).
 *   node --import tsx --test ui/test/*.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_FEATURES, FIXTURE_RESULTS, type AnalysisResult, type FactCheckResult, type MediaVerdict } from "@contracts";
import { boxOf, fakeLayer, installDom, tabRoot } from "./dom-env";

const { window, document } = installDom();
const g = globalThis as Record<string, unknown>;
g.CSS = { escape: (s: string) => s.replace(/["\\]/g, "\\$&") };
const { createOverlay } = await import("../index");
const { bannerVerdicts } = await import("../media-banner");
const { runCheck, validResult } = await import("../factcheck-card");

const loud = FIXTURE_RESULTS.find((r) => r.itemId === "x:1001")!;
const withClaim: AnalysisResult = { ...loud, claims: [{ id: "x:1001#0", text: "Crime is up 300%", score: 0.9 }] };
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
/** A click as the page's own script would send it (isTrusted false) or, for the test only, as a real reader would. */
function click(el: Element | null | undefined, trusted = false) {
  assert.ok(el, "element exists");
  const ev = new window.Event("click", { bubbles: true });
  if (trusted) Object.defineProperty(ev, "isTrusted", { value: true });
  el!.dispatchEvent(ev);
}
function post(html = `<div class="author">Name <span class="handle">@handle</span></div><div class="text">post text</div>`) {
  document.body.innerHTML = "";
  const a = document.createElement("article");
  a.innerHTML = html;
  document.body.appendChild(a);
  return a as unknown as HTMLElement;
}
const shadow = (sel: string) => document.querySelector(sel)?.shadowRoot ?? null;
const ok = (p: Partial<FactCheckResult> = {}): FactCheckResult => ({ claim: "c", verdict: "supported", confidence: 0.8, summary: "s", sources: [], checkedAt: 0, latencyMs: 1, status: "web", ...p });

test("1 · a script click on Check / Check claim never starts a cloud request; a real click does", () => {
  let calls = 0;
  const factCheck = async () => { calls++; return ok(); };
  const o = createOverlay({ layout: "hud", theme: "dark", stats: false, lang: "en", cloud: true, actions: { factCheck }, prefs: { hudFolded: false } });
  o.render("x:1001", post(), { status: "done", result: withClaim });
  click(shadow("fedo-hud")!.querySelector("[data-fc-check]"));
  assert.equal(calls, 0);
  assert.equal(shadow("fedo-hud")!.querySelector(".fc"), null);
  click(shadow("fedo-hud")!.querySelector("[data-fc-check]"), true);
  assert.equal(calls, 1);
  o.clear();

  const b = createOverlay({ layout: "buddy", theme: "dark", stats: false, lang: "en", cloud: true, actions: { factCheck } });
  b.render("x:1001", post(), { status: "done", result: withClaim });
  click(shadow("fedo-buddy")!.querySelector("[data-bclaim]"));
  assert.equal(calls, 1, "the buddy's Check claim is guarded too");
  b.clear();
});

test("3 · removing a post forgets its check; an answer that lands afterwards is dropped", async () => {
  let answer!: (r: FactCheckResult) => void;
  const o = createOverlay({ layout: "strip", theme: "dark", stats: false, lang: "en", cloud: true, actions: { factCheck: () => new Promise((r) => (answer = r)) } });
  const a = post();
  o.render("x:1001", a, { status: "done", result: withClaim });
  const root = tabRoot(a)!;
  click(root.querySelector("[data-toggle]"));
  click(root.querySelector("[data-fc-check]"), true);
  assert.ok(root.querySelector(".fc-pending"));
  o.remove("x:1001");
  answer(ok());
  await tick(100);
  assert.equal(document.querySelector("fedo-live"), null, "nothing announced for a removed post");
  assert.equal(tabRoot(a), null, "the removed tab is not recreated");
  assert.equal(document.querySelector("fedo-overlay"), null);
  o.render("x:1001", a, { status: "done", result: withClaim });
  const again = tabRoot(a)!;
  click(again.querySelector("[data-toggle]"));
  assert.ok(again.querySelector("[data-fc-check]"), "back to the Check button, the old state is gone");
  o.clear();
});

test("3 · clear() stops the 1 s ticker and the storage subscription; a late answer after clear() is dropped", async () => {
  const intervals = new Set<number>();
  let next = 1;
  const [si, ci] = [g.setInterval, g.clearInterval];
  g.setInterval = (() => { const id = next++; intervals.add(id); return id; }) as unknown as typeof setInterval;
  g.clearInterval = ((id: number) => intervals.delete(id)) as unknown as typeof clearInterval;
  const listeners = new Set<unknown>();
  g.chrome = { storage: { local: { get: async () => ({}), set: async () => {} }, onChanged: { addListener: (f: unknown) => listeners.add(f), removeListener: (f: unknown) => listeners.delete(f) } } };
  try {
    let answer!: (r: FactCheckResult) => void;
    const o = createOverlay({ layout: "hud", theme: "dark", stats: false, lang: "en", cloud: true, actions: { factCheck: () => new Promise((r) => (answer = r)) } });
    assert.equal(intervals.size, 1);
    assert.equal(listeners.size, 1);
    o.showFactCheck!({ claim: "x" });
    o.clear();
    assert.equal(intervals.size, 0, "ticker stopped");
    assert.equal(listeners.size, 0, "storage listener removed");
    answer(ok());
    await tick(100);
    assert.equal(document.querySelector("fedo-factcheck"), null);
    assert.equal(document.querySelector("fedo-live"), null);
  } finally {
    g.setInterval = si; g.clearInterval = ci; delete g.chrome;
  }
});

test("4 · a stats-only storage change re-renders nothing; a prefs change does", () => {
  const listeners: ((c: Record<string, chrome.storage.StorageChange>, area: string) => void)[] = [];
  g.chrome = { storage: { local: { get: async () => ({}), set: async () => {} }, onChanged: { addListener: (f: (typeof listeners)[number]) => listeners.push(f), removeListener() {} } } };
  try {
    const o = createOverlay({ layout: "strip", theme: "dark", stats: false, lang: "en" });
    const a = post();
    o.render("x:1001", a, { status: "done", result: loud });
    const before = tabRoot(a)!.querySelector(".view")!.firstElementChild;
    for (const l of listeners) l({ "fedo.ui.stats": { newValue: { analyzed: 9 } } }, "local");
    assert.equal(tabRoot(a)!.querySelector(".view")!.firstElementChild, before, "same DOM node: not re-rendered");
    for (const l of listeners) l({ "fedo.ui.prefs": { newValue: { colorBlind: true } } }, "local");
    assert.notEqual(tabRoot(a)!.querySelector(".view")!.firstElementChild, before);
    o.clear();
  } finally {
    delete g.chrome;
  }
});

test("5 · calm mode: the buddy offers Show for a dimmed post, also after Why?", () => {
  const o = createOverlay({ layout: "buddy", theme: "dark", stats: false, lang: "en", calmMode: true });
  const a = post();
  o.render("x:1001", a, { status: "done", result: loud });
  // round 2: the post is dimmed by a veil in the page layer; its own style is never written
  assert.ok(boxOf(a, "fedo-veil"), "dimmed: a veil box over the post");
  assert.equal(a.getAttribute("style"), null);
  const root = shadow("fedo-buddy")!;
  click(root.querySelector("[data-bwhy]"));
  click(root.querySelector(".acts [data-reveal]"));
  assert.equal(boxOf(a, "fedo-veil"), null, "revealed: the veil is gone");
  assert.equal(a.getAttribute("style"), null);
  assert.equal(root.querySelector("[data-reveal]"), null);
  o.clear();
});

test("7 · with an IntersectionObserver, only the observer picks the post in view", () => {
  let cb!: (recs: { target: Element; isIntersecting: boolean; intersectionRatio: number }[]) => void;
  g.IntersectionObserver = class { constructor(f: typeof cb) { cb = f; } observe() {} unobserve() {} };
  try {
    const o = createOverlay({ layout: "buddy", theme: "dark", stats: false, lang: "en" });
    const a = post();
    o.render("x:1001", a, { status: "done", result: loud });
    assert.equal(shadow("fedo-buddy")!.querySelector(".bubble"), null, "a result for a post nobody sees stays quiet");
    cb([{ target: a, isIntersecting: true, intersectionRatio: 1 }]);
    assert.ok(shadow("fedo-buddy")!.querySelector(".bubble .say"));
    o.clear();
  } finally {
    delete g.IntersectionObserver;
  }
});

test("2 · media verdicts with an index that cannot point into the post are dropped", () => {
  // the platform's label: the one verdict that always gets a badge (a single model estimate no longer does)
  const v = (mediaIndex: unknown): MediaVerdict => ({ mediaIndex: mediaIndex as number, type: "image", aiScore: 1, label: "likely_ai", provider: "platform-label" });
  assert.deepEqual(bannerVerdicts([v(-1), v(1.5), v(Number.NaN), v("0\" onclick=\"x"), v(2 ** 60), v(0)]).map((x) => x.mediaIndex), [0]);
});

test("6 · two pictures in one container get two badges, each a layer box on its own picture; nothing is put into the container", async () => {
  const raf = g.requestAnimationFrame;
  g.requestAnimationFrame = (f: () => void) => { f(); return 0; };
  const layer = fakeLayer();
  try {
    const a = post(`<div class="text">x</div><div class="grid"><img id="i0"><img id="i1"></div>`);
    const rect = (top: number, left: number, w: number, h: number) => () => ({ top, left, width: w, height: h, right: left + w, bottom: top + h, x: left, y: top });
    (a.querySelector(".grid") as unknown as { getBoundingClientRect: unknown }).getBoundingClientRect = rect(100, 10, 600, 200);
    (a.querySelector("#i0") as unknown as { getBoundingClientRect: unknown }).getBoundingClientRect = rect(100, 10, 295, 200);
    (a.querySelector("#i1") as unknown as { getBoundingClientRect: unknown }).getBoundingClientRect = rect(100, 315, 295, 200);
    const grid = a.querySelector(".grid")!.outerHTML;
    const o = createOverlay({ layout: "hud", theme: "dark", stats: false, lang: "en", features: DEFAULT_FEATURES, layer });
    o.render("x:7", a, { status: "done", result: { itemId: "x:7", source: "local", latencyMs: 1, signals: [], media: [
      { mediaIndex: 0, type: "image", aiScore: 1, label: "likely_ai", provider: "platform-label" },
      { mediaIndex: 1, type: "image", aiScore: 0, label: "unknown", provider: "vision", said: { by: "author", quote: "#AIart" } },
    ] } });
    assert.deepEqual([...layer.boxes.keys()].filter((k) => k.startsWith("badge:")).sort(), ["badge:x:7#0", "badge:x:7#1"]);
    assert.equal(layer.boxes.get("badge:x:7#0")!.spec.target, a.querySelector("#i0"));
    assert.equal(layer.boxes.get("badge:x:7#1")!.spec.target, a.querySelector("#i1"));
    assert.equal(a.querySelector(".grid")!.outerHTML, grid, "no element and no style in the pictures' container");
    o.clear();
  } finally {
    g.requestAnimationFrame = raf;
    layer.destroy();
  }
});

test("9 · fact-check answers: unknown verdict/status or broken sources become the error state", async () => {
  assert.equal(validResult({ ...ok(), verdict: "true" }), undefined);
  assert.equal(validResult({ ...ok(), status: "cached" }), undefined);
  assert.equal(validResult({ ...ok(), sources: "https://x" }), undefined);
  assert.equal(validResult({ ...ok(), confidence: Number.NaN }), undefined);
  const r = validResult({ ...ok(), confidence: 7, sources: [{ url: 5, title: "x" }, null, { url: "https://a.example", title: 3 }] })!;
  assert.deepEqual([r.confidence, r.sources], [1, [{ url: "https://a.example", title: "" }]]);
  const bad = await runCheck(async () => ({ ...ok(), verdict: "lie" }) as unknown as FactCheckResult, { claim: "c" });
  assert.deepEqual([bad.status, bad.verdict], ["error", "unverifiable"]);
});
