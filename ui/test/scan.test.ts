/**
 * The outline on a post (ui/scan.ts and its wiring in ui/index.ts), with a stubbed `element.animate` (no browser):
 * never by itself (no pulse while pending, no flash for a result, also not when the post scrolls into view); one flash when the
 * reader opens Details or taps a technique row, in the colour of what was found; nothing left behind.
 *   node --import tsx --test ui/test/scan.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { FIXTURE_RESULTS, type AnalysisResult } from "@contracts";
import { installDom, tabRoot } from "./dom-env";

const { window, document } = installDom();
const g = globalThis as Record<string, unknown>;
g.CSS = { escape: (s: string) => s.replace(/["\\]/g, "\\$&") };
const { createOverlay } = await import("../index");
const { scanFlash, scanPending, scanStop } = await import("../scan");
const { catColor, cleanColor, mutedColor } = await import("../theme");

interface Call { el: unknown; frames: Record<string, string>[]; opts: { duration: number; iterations?: number; easing?: string; direction?: string }; cancelled: boolean }
const calls: Call[] = [];
const proto = window.HTMLElement.prototype as unknown as { animate?: unknown };
function stubAnimate() {
  calls.length = 0;
  proto.animate = function (this: unknown, frames: Record<string, string>[], opts: Call["opts"]) {
    const call: Call = { el: this, frames, opts, cancelled: false };
    calls.push(call);
    return { cancel() { call.cancelled = true; }, onfinish: null, oncancel: null };
  };
}
const flashes = () => calls.filter((c) => c.opts.iterations !== Infinity);
const pulses = () => calls.filter((c) => c.opts.iterations === Infinity);
const colorOf = (c: Call) => c.frames[0]!.outlineColor;

const loud = FIXTURE_RESULTS.find((r) => r.itemId === "x:1001")!; // fear_framing 0.91 → group "rhetoric"
const quiet = (id: string): AnalysisResult => ({ itemId: id, source: "local", latencyMs: 1, overall: { level: "none", score: 0 }, signals: [{ key: "fear_framing", score: 0.1 }] });
let n = 0;
const nextId = () => `x:scan${++n}`;
function post() {
  document.body.innerHTML = "";
  const a = document.createElement("article");
  a.innerHTML = `<div class="author">Name <span class="handle">@handle</span></div><div class="text">post text</div>`;
  document.body.appendChild(a);
  return a as unknown as HTMLElement;
}
const overlay = (layout: "strip" | "hud" | "buddy" | "focus" = "strip") => createOverlay({ layout, theme: "dark", stats: false, lang: "en" });

test("no outline by itself: pending then a result (clean or loud), on screen or reported later by the observer, never animates the post", () => {
  let cb: ((recs: { target: Element; isIntersecting: boolean; intersectionRatio: number }[]) => void) | undefined;
  for (const observed of [false, true]) {
    if (observed) g.IntersectionObserver = class { constructor(f: NonNullable<typeof cb>) { cb = f; } observe() {} unobserve() {} };
    try {
      for (const make of [(id: string) => quiet(id), (id: string): AnalysisResult => ({ ...loud, itemId: id })]) {
        stubAnimate();
        const o = overlay(), a = post(), id = nextId();
        o.render(id, a, { status: "pending" });
        o.render(id, a, { status: "pending", progress: { phase: "listening", coveredSec: 0 } });
        // off screen: the observer reports the post only after its result is in
        if (observed) cb!([{ target: a, isIntersecting: false, intersectionRatio: 0 }]);
        o.render(id, a, { status: "done", result: { ...make(id), partial: true } });
        o.render(id, a, { status: "done", result: make(id) });
        if (observed) {
          cb!([{ target: a, isIntersecting: true, intersectionRatio: 1 }]);
          cb!([{ target: a, isIntersecting: false, intersectionRatio: 0 }]);
          cb!([{ target: a, isIntersecting: true, intersectionRatio: 0.5 }]);
        }
        o.configure!({ minScore: 0.4 });
        const label = `${observed ? "reported by the observer" : "on screen"}, ${make(id).signals[0]!.score > 0.5 ? "loud" : "clean"}`;
        assert.equal(calls.filter((c) => c.el === a).length, 0, `${label}: no animate call on the post`);
        o.clear();
      }
    } finally {
      delete g.IntersectionObserver;
    }
  }
});

test("the flash a reader starts by opening Details has the colour of what was found: the strongest group (3 px), clean (2 px), too little text (grey)", () => {
  // a line with too little text has no Details: there the reader asks with the buddy's orb (the same flash)
  const open = (r: (id: string) => AnalysisResult, layout: "strip" | "buddy" = "strip") => {
    stubAnimate();
    const o = overlay(layout), a = post(), id = nextId();
    o.render(id, a, { status: "done", result: r(id) });
    assert.equal(calls.length, 0, "nothing before the click");
    const button = layout === "strip" ? tabRoot(a)!.querySelector("[data-toggle]") : document.querySelector("fedo-buddy")!.shadowRoot!.querySelector("[data-orb]");
    button!.dispatchEvent(new window.Event("click", { bubbles: true }));
    assert.equal(flashes().length, 1);
    const f = flashes()[0]!;
    assert.equal(f.el, a, "on the post the reader opened");
    o.clear();
    return f;
  };
  const top = open((id) => ({ ...loud, itemId: id }));
  assert.equal(colorOf(top), catColor("dark", "rhetoric"));
  assert.equal(top.frames[0]!.outlineWidth, "3px");
  assert.equal(top.frames[0]!.outlineOffset, "-3px", "drawn inside the post, so no ancestor can clip it");
  assert.equal(top.frames[1]!.outlineColor, "transparent", "fades out, nothing stays");
  assert.equal(top.opts.duration, 1000);
  const clean = open(quiet);
  assert.equal(colorOf(clean), cleanColor("dark"));
  assert.equal(clean.frames[0]!.outlineWidth, "2px");
  // too little text to assess is not "clean": the quiet grey, not the green
  assert.equal(colorOf(open((id) => ({ ...quiet(id), coverage: "insufficient" }), "buddy")), mutedColor("dark"));
});

test("remove(), clear() and an error cancel a flash the reader started", () => {
  const opened = () => {
    const o = overlay(), a = post(), id = nextId();
    o.render(id, a, { status: "done", result: { ...loud, itemId: id } });
    tabRoot(a)!.querySelector("[data-toggle]")!.dispatchEvent(new window.Event("click", { bubbles: true }));
    return { o, a, id, flash: flashes()[flashes().length - 1]! };
  };
  stubAnimate();
  const one = opened();
  one.o.remove(one.id);
  assert.equal(one.flash.cancelled, true, "remove() cancels the flash");
  one.o.clear();
  const two = opened();
  two.o.clear();
  assert.equal(two.flash.cancelled, true, "clear() cancels the flash");
  const three = opened();
  three.o.render(three.id, three.a, { status: "error", message: "x" });
  assert.equal(three.flash.cancelled, true, "an error stops the flash");
  assert.equal(flashes().length, 3, "and does not start another one");
  three.o.clear();
});

test("no outline on body, and none (and no error) where element.animate is missing", () => {
  stubAnimate();
  const o = overlay("hud");
  document.body.innerHTML = "<p>page text</p>";
  o.render("web:scanbody", document.body as unknown as HTMLElement, { status: "pending" });
  o.render("web:scanbody", document.body as unknown as HTMLElement, { status: "done", result: { ...loud, itemId: "web:scanbody" } });
  assert.equal(calls.length, 0);
  o.clear();
  delete proto.animate;
  const o2 = overlay(), a = post(), id = nextId();
  assert.doesNotThrow(() => {
    o2.render(id, a, { status: "pending" });
    o2.render(id, a, { status: "done", result: { ...loud, itemId: id } });
    o2.remove(id);
  });
  o2.clear();
});

test("opening a result and tapping a technique row each flash the post once (which post is this about); nothing else does", () => {
  stubAnimate();
  const o = overlay(), a = post(), id = nextId();
  o.render(id, a, { status: "done", result: { ...loud, itemId: id } });
  assert.equal(calls.length, 0, "the result alone draws nothing");
  // the tab is a box in the page layer, not a child of the post
  assert.equal(a.querySelector("fedo-overlay"), null);
  const root = tabRoot(a)!;
  root.querySelector("[data-toggle]")!.dispatchEvent(new window.Event("click", { bubbles: true }));
  assert.equal(flashes().length, 1, "opening the panel");
  root.querySelector('[data-why="us_vs_them"]')!.dispatchEvent(new window.Event("click", { bubbles: true }));
  assert.equal(flashes().length, 2, "tapping a technique row");
  assert.equal(colorOf(flashes()[1]!), catColor("dark", "rhetoric"));
  root.querySelector("[data-toggle]")!.dispatchEvent(new window.Event("click", { bubbles: true }));
  assert.equal(flashes().length, 2, "closing does not flash");
  assert.equal(pulses().length, 0, "never a pulse");
  assert.ok(flashes().every((f) => f.opts.iterations !== Infinity && f.opts.duration === 1000), "each one is finite");
  o.clear();
});

test("reduced motion: a standing dashed ring instead of the pulse, and a ring that stands for a second instead of fading", () => {
  stubAnimate();
  const mm = g.matchMedia;
  g.matchMedia = (() => ({ matches: true, addEventListener() {}, removeEventListener() {} })) as unknown as typeof matchMedia;
  try {
    const el = document.createElement("article") as unknown as HTMLElement;
    document.body.appendChild(el);
    const s = {};
    scanPending(el, s, "#123456");
    assert.equal(calls[0]!.frames[0]!.outlineStyle, "dashed");
    assert.equal(calls[0]!.frames[0]!.outlineColor, calls[0]!.frames[1]!.outlineColor, "no pulse: both frames are the same");
    scanFlash(el, s, "#123456");
    assert.equal(calls[1]!.opts.easing, "steps(1, end)");
    assert.equal(calls[0]!.cancelled, true);
    scanStop(s);
    assert.equal(calls[1]!.cancelled, true);
  } finally {
    g.matchMedia = mm;
  }
});

test("scan.ts: nothing on a collapsed post", () => {
  stubAnimate();
  const el = document.createElement("article") as unknown as HTMLElement;
  document.body.appendChild(el);
  el.setAttribute("data-fedo-collapsed", "");
  const s = {};
  scanPending(el, s, "#123456");
  scanFlash(el, s, "#123456");
  assert.equal(calls.length, 0);
});
