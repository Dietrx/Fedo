/**
 * The reader's own content filter, ui side (ui/filter-cover.ts and its hooks in ui/index.ts `syncBlock`), in a fake DOM (linkedom,
 * no browser, no network): the pure rule `decideFilter`, the page-session memory `filterHits`, the timing counters, the words on
 * the cover, and the cover on a post: never derived from topics, Show, one cover per post (scam, filter, slop), calm mode, places,
 * a late match on screen, German, stored prefs, the keyboard facts. Only politics / conflict are used: they are live in every build.
 * Rule of this file: no DOM node, document or other large object is ever handed to an assert comparison (a failure would print all
 * of it); booleans, strings and numbers are compared.
 *   node --max-old-space-size=768 --import tsx --test ui/test/filter-cover.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { FIXTURE_RESULTS, type AnalysisResult, type FilterHit, type LinkVerdict, type OverlayState } from "@contracts";
import { boxOf, fakeLayer, installDom, layerBoxes, tabRoot } from "./dom-env";
import type { FilterInput } from "../filter-cover";

const { window, document } = installDom();
const g = globalThis as Record<string, unknown>;
g.CSS = { escape: (s: string) => s.replace(/["\\]/g, "\\$&") };
const { createOverlay } = await import("../index");
const {
  FILTER_GRACE_MS, decideFilter, filterAlsoHtml, filterCoverHtml, filterCoveredCount, filterFor, filterGone, filterHits, filterPlace, filterTiming,
  isFilterCovered, resetFilterMemory,
} = await import("../filter-cover");
const { DICTS, techniqueLabel } = await import("../i18n");

type Layout = "strip" | "hud" | "buddy" | "focus";
const loud = FIXTURE_RESULTS.find((r) => r.itemId === "x:1001")!;
let n = 0;
/** every test uses its own ids: the overlay and the filter keep page-session memory at module level */
const nextId = (prefix = "x:") => `${prefix}f${++n}`;
const POL: FilterHit[] = [{ key: "politics", provider: "rules" }];
const base = (id: string, p: Partial<AnalysisResult> = {}): AnalysisResult => ({ itemId: id, source: "local", latencyMs: 7, overall: { level: "none", score: 0 }, signals: [{ key: "fear_framing", score: 0.1 }], ...p });
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
function click(el: Element | null | undefined, trusted = true) {
  assert.ok(el, "element exists");
  const ev = new window.Event("click", { bubbles: true });
  if (trusted) Object.defineProperty(ev, "isTrusted", { value: true });
  el!.dispatchEvent(ev);
}
function post(tag = "article", html = `<div class="author">Name <span class="handle">@handle</span></div><div class="text">The Bundestag votes on the budget today.</div>`) {
  document.body.innerHTML = "";
  const a = document.createElement(tag);
  a.innerHTML = html;
  document.body.appendChild(a);
  return a as unknown as HTMLElement;
}
/** an overlay with the reader's Politics switch on (forced prefs: nothing is read from storage) */
const overlay = (layout: Layout = "strip", p: Parameters<typeof createOverlay>[0] = {}) =>
  createOverlay({ layout, theme: "dark", stats: false, lang: "en", prefs: { filters: { politics: true } }, ...p });
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const cover = (a: HTMLElement) => boxOf(a, "fedo-block");
const bar = (a: HTMLElement) => cover(a)?.shadowRoot?.querySelector(".block") ?? null;
const covered = (a: HTMLElement) => a.hasAttribute("data-fedo-collapsed");
const scam = (p: Partial<LinkVerdict> = {}): LinkVerdict => ({ action: "block", kind: "scam", reasons: ["wallet_connect"], provider: "rules", ...p });
const slopLink: LinkVerdict = { action: "block", kind: "slop", reasons: ["bait_with_link"], provider: "rules" };
/** Extension storage holding these saved prefs (copied from ui/test/contra-overlay.test.ts). Nothing is forced, so the overlay reads it. */
function prefStorage(saved: Record<string, unknown>) {
  const sets: Record<string, unknown>[] = [];
  let stored: Record<string, unknown> = { "fedo.ui.prefs": saved };
  g.chrome = {
    storage: {
      local: { get: async (key: string) => ({ [key]: stored[key] }), set: async (v: Record<string, unknown>) => { sets.push(v); stored = { ...stored, ...v }; } },
      onChanged: { addListener() {}, removeListener() {} },
    },
  };
  return { sets, last: () => (sets.at(-1)?.["fedo.ui.prefs"] ?? {}) as Record<string, unknown> };
}

// ── the pure rule ───────────────────────────────────────────────────────────────────────────────
const input = (p: Partial<FilterInput> = {}): FilterInput => ({ hits: POL, on: { politics: true }, eligible: true, opened: false, covered: false, onScreen: false, now: 0, ...p });

test("decideFilter: the first render with a match covers; no switch, not eligible, opened or no hits: no cover", () => {
  assert.equal(FILTER_GRACE_MS, 400);
  const first = decideFilter(input());
  assert.equal(first.cover, true);
  assert.equal(first.memo.matched, true);
  assert.equal(first.memo.sig, "politics");
  assert.equal(first.memo.first, 0);
  assert.deepEqual(first.keys, ["politics"]);
  const none = decideFilter(input({ on: {} }));
  assert.deepEqual(none.keys, [], "no switch on: nothing named");
  assert.equal(none.cover, false);
  assert.equal(none.memo.matched, false);
  const off = decideFilter(input({ on: { politics: false, conflict: true } }));
  assert.deepEqual(off.keys, [], "a switch that is false is off");
  assert.equal(off.cover, false);
  const place = decideFilter(input({ eligible: false }));
  assert.equal(place.cover, false, "not eligible: no cover");
  assert.deepEqual(place.keys, ["politics"], "the keys are still named (the line on a scam cover)");
  assert.equal(place.memo.matched, true);
  assert.equal(decideFilter(input({ opened: true })).cover, false, "the reader chose to see it");
  // covered stays covered, also on screen and long after the first render
  const stays = decideFilter(input({ covered: true, onScreen: true, now: 60_000, prev: first.memo }));
  assert.equal(stays.cover, true);
  assert.equal(stays.memo.first, 0, "the first render is kept");
  // the hits are gone (the model said no): the cover goes
  const gone = decideFilter(input({ hits: [], covered: true, onScreen: true, now: 61_000, prev: stays.memo }));
  assert.equal(gone.cover, false);
  assert.equal(gone.memo.matched, false);
});

test("decideFilter: before the saved switches are known nothing is covered; the loaded switches cover at once, also on screen and late", () => {
  const unknown = decideFilter(input({ on: undefined }));
  assert.equal(unknown.cover, false);
  assert.equal(unknown.memo.sig, "?");
  assert.deepEqual(unknown.keys, []);
  const loaded = decideFilter(input({ onScreen: true, now: 30_000, prev: unknown.memo }));
  assert.equal(loaded.cover, true, "the switches changed: the reader's own action applies everywhere");
  assert.equal(loaded.memo.spared, false);
});

test("decideFilter: a late match for a post on screen is spared for good; inside the grace time or off screen it covers; new switches cover again", () => {
  const before = decideFilter(input({ hits: [] }));
  assert.equal(before.memo.matched, false);
  for (const now of [1, 399, 400]) assert.equal(decideFilter(input({ now, onScreen: true, prev: before.memo })).cover, true, `${now} ms: inside the grace time`);
  assert.equal(decideFilter(input({ now: 401, onScreen: false, prev: before.memo })).cover, true, "401 ms, off screen: covered before the reader gets there");
  const late = decideFilter(input({ now: 401, onScreen: true, prev: before.memo }));
  assert.equal(late.cover, false, "401 ms, on screen: never dropped onto a post being read");
  assert.equal(late.memo.spared, true);
  assert.equal(late.memo.matched, true);
  let prev = late.memo;
  for (const [now, onScreen] of [[402, true], [5_000, false], [90_000, false], [90_001, true]] as const) {
    const again = decideFilter(input({ now, onScreen, prev }));
    assert.equal(again.cover, false, `stays uncovered at ${now} ms (on screen: ${onScreen})`);
    assert.equal(again.memo.spared, true);
    prev = again.memo;
  }
  // the reader changed the switches (another category added): the post is covered, on screen or not
  const changed = decideFilter(input({ on: { politics: true, conflict: true }, onScreen: true, now: 100_000, prev }));
  assert.equal(changed.cover, true);
  assert.equal(changed.memo.spared, false);
  assert.equal(changed.memo.sig, "politics,conflict");
});

test("decideFilter: `model` only when a NAMED key's hit comes from a model; keys in FILTER_KEYS order, only switched-on categories", () => {
  assert.equal(decideFilter(input({ hits: [{ key: "politics", provider: "model" }] })).model, true);
  assert.equal(decideFilter(input({ hits: POL })).model, false);
  const mixed: FilterHit[] = [{ key: "conflict", provider: "model" }, { key: "politics", provider: "rules" }];
  assert.equal(decideFilter(input({ hits: mixed })).model, false, "the model's hit is for a category that is off");
  assert.equal(decideFilter(input({ hits: mixed, on: { politics: true, conflict: true } })).model, true);
  assert.deepEqual(decideFilter(input({ hits: mixed, on: { conflict: true, politics: true } })).keys, ["politics", "conflict"], "FILTER_KEYS order, not the hits' order");
  assert.deepEqual(decideFilter(input({ hits: mixed, on: { conflict: true } })).keys, ["conflict"]);
  assert.deepEqual(decideFilter(input({ hits: [{ key: "sexual", provider: "rules" }], on: { politics: true } })).keys, []);
  assert.equal(filterPlace("x:1"), true);
  assert.equal(filterPlace("web:c12"), true);
  assert.equal(filterPlace("web:a12"), false);
  assert.equal(filterPlace("reddit:1"), false);
  assert.equal(filterPlace("tiktok:1"), false);
});

// ── page-session memory ───────────────────────────────────────────────────────────────────────────
test("filterHits: early hits until the finished result; the finished result wins (also with none); an error keeps what was known; garbage gives []", () => {
  resetFilterMemory();
  const a = nextId();
  assert.deepEqual(filterHits(a, { status: "pending", filter: POL }), POL);
  assert.deepEqual(filterHits(a, { status: "pending" }), POL, "a pending state without the field keeps the early hits");
  assert.deepEqual(filterHits(a, { status: "error", message: "x" }), POL, "an error keeps them too");
  const e = nextId();
  filterHits(e, { status: "pending", filter: POL });
  assert.equal(filterHits(e, { status: "pending", filter: [] }).length, 0, "an empty field replaces them: the glue read the item again and found none");
  const conflict: FilterHit[] = [{ key: "conflict", provider: "model" }];
  assert.deepEqual(filterHits(a, { status: "done", result: base(a, { filter: conflict }) }), conflict, "the finished result replaces the early hits");
  assert.deepEqual(filterHits(a, { status: "pending", filter: POL }), conflict, "later early hits do not override a finished result");
  assert.deepEqual(filterHits(a, { status: "error", message: "x" }), conflict);
  const b = nextId();
  filterHits(b, { status: "pending", filter: POL });
  assert.deepEqual(filterHits(b, { status: "done", result: base(b) }), [], "a finished result with no hits replaces them too");
  assert.deepEqual(filterHits(b, { status: "pending", filter: POL }), []);
  for (const junk of ["politics", 5, null, [{ key: "nope" }, null, 7, "politics"]]) {
    const c = nextId();
    assert.deepEqual(filterHits(c, { status: "done", result: base(c, { filter: junk as never }) }), [], JSON.stringify(junk));
  }
  const d = nextId();
  assert.deepEqual(filterHits(d, { status: "pending", filter: [{ key: "politics", provider: "oracle" }, { key: "politics", provider: "model" }] as never }), POL, "each key once; an unknown provider reads as rules");
  assert.deepEqual(filterHits(nextId(), { status: "error", message: "x" }), [], "nothing known: no hits");
});

test("filterTiming (REVIEW 4): covers added off screen / on screen and spared late matches, each id once per counter", (t) => {
  t.mock.method(console, "debug", () => {});
  resetFilterMemory();
  const ctx = (p: Partial<Parameters<typeof filterFor>[2]> = {}) => ({ on: { politics: true }, eligible: true, opened: false, scamCovers: false, onScreen: false, now: 0, ...p });
  const hit: OverlayState = { status: "pending", filter: POL };
  const a = nextId(), b = nextId(), c = nextId();
  assert.equal(filterFor(a, hit, ctx()).cover, true);
  assert.deepEqual(filterTiming(), { ahead: 1, onScreen: 0, spared: 0 });
  assert.equal(filterFor(a, hit, ctx({ now: 50 })).cover, true);
  assert.deepEqual(filterTiming(), { ahead: 1, onScreen: 0, spared: 0 }, "a cover that stays is not counted again");
  assert.equal(filterFor(b, hit, ctx({ onScreen: true })).cover, true);
  assert.deepEqual(filterTiming(), { ahead: 1, onScreen: 1, spared: 0 });
  assert.equal(filterCoveredCount(), 2);
  // a late match on screen: spared, counted once, also when the post renders again
  assert.equal(filterFor(c, { status: "pending" }, ctx({ onScreen: true })).cover, false);
  const done: OverlayState = { status: "done", result: base(c, { filter: POL }) };
  assert.equal(filterFor(c, done, ctx({ onScreen: true, now: 2_000 })).cover, false);
  assert.equal(filterFor(c, done, ctx({ onScreen: true, now: 3_000 })).cover, false);
  assert.equal(filterFor(c, done, ctx({ onScreen: false, now: 4_000 })).cover, false);
  assert.deepEqual(filterTiming(), { ahead: 1, onScreen: 1, spared: 1 });
  // covered, uncovered (a scam cover took over), covered again: counted once
  assert.equal(filterFor(a, hit, ctx({ scamCovers: true, now: 5_000 })).cover, false);
  assert.equal(isFilterCovered(a), false);
  assert.equal(filterFor(a, hit, ctx({ now: 6_000 })).cover, true);
  assert.equal(isFilterCovered(a), true);
  assert.deepEqual(filterTiming(), { ahead: 1, onScreen: 1, spared: 1 });
  filterGone(a);
  assert.equal(isFilterCovered(a), false, "a post that left the page no longer counts as covered");
  assert.equal(filterCoveredCount(), 1);
  resetFilterMemory();
  assert.deepEqual(filterTiming(), { ahead: 0, onScreen: 0, spared: 0 });
  assert.equal(filterCoveredCount(), 0);
});

// ── the words ─────────────────────────────────────────────────────────────────────────────────────
test("filterCoverHtml / filterAlsoHtml: the category names, one Show button, the note that names who decided, escaped, the glyph for colour-blind themes", () => {
  const box = document.createElement("div");
  box.innerHTML = filterCoverHtml({ keys: ["politics", "conflict"], model: false }, "en", false);
  assert.equal(text(box.querySelector(".bt")), "Covered by your filter: Politics, War and conflict");
  assert.equal(text(box.querySelector(".bn")), "A match from Contra's word lists. It can be wrong.");
  assert.equal(box.querySelectorAll("button[data-show]").length, 1);
  assert.equal(box.querySelectorAll("button").length, 1);
  assert.equal(text(box.querySelector("button[data-show]")), "Show");
  assert.equal(box.querySelector(".mk")?.getAttribute("data-group"), "other", "a neutral dot");
  assert.equal(box.querySelector(".mk")?.getAttribute("aria-hidden"), "true");
  assert.equal(text(box.querySelector(".mk")), "", "no glyph without a colour-blind theme");
  box.innerHTML = filterCoverHtml({ keys: ["politics"], model: true }, "en", true);
  assert.equal(text(box.querySelector(".bn")), "An AI model's reading of the text. It can be wrong.");
  assert.equal(text(box.querySelector(".mk")), "○", "colour-blind: the glyph of the neutral group");
  box.innerHTML = filterCoverHtml({ keys: ["politics"], model: false }, "de", false);
  assert.equal(text(box.querySelector(".bt")), "Von deinem Filter abgedeckt: Politik");
  assert.equal(text(box.querySelector("[data-show]")), "Anzeigen");
  assert.equal(text(box.querySelector(".bn")), "Ein Treffer aus Contras Wortlisten. Kann falsch sein.");
  box.innerHTML = filterCoverHtml({ keys: ["conflict"], model: true }, "de", false);
  assert.equal(text(box.querySelector(".bt")), "Von deinem Filter abgedeckt: Krieg und Konflikte");
  assert.equal(text(box.querySelector(".bn")), "So liest ein KI-Modell den Text. Kann falsch sein.");
  assert.equal(filterAlsoHtml([], "en"), "");
  box.innerHTML = filterAlsoHtml(["politics", "conflict"], "en");
  assert.equal(text(box.querySelector("p.bn")), "Also matches your filter: Politics, War and conflict.");
  box.innerHTML = filterAlsoHtml(["politics"], "de");
  assert.equal(text(box.querySelector("p.bn")), "Passt auch zu deinem Filter: Politik.");
  // a category name goes through `esc` like every other text
  const dict = DICTS.en as Record<string, string>;
  const was = dict["filter.cat.politics"]!;
  dict["filter.cat.politics"] = `<b>"P&o'l"</b>`;
  try {
    for (const h of [filterCoverHtml({ keys: ["politics"], model: false }, "en", false), filterAlsoHtml(["politics"], "en")]) {
      assert.ok(!h.includes("<b>"), "no markup from a string");
      assert.ok(h.includes("&#60;b&#62;&#34;P&#38;o&#39;l&#34;&#60;/b&#62;"), "escaped");
    }
  } finally { dict["filter.cat.politics"] = was; }
});

// ── the cover on a post (DOM) ─────────────────────────────────────────────────────────────────────────
test("(1) a pending X post with a politics hit: ONE cover box in the layer that names the category; only the marker attribute on the post; no tab; hidden 1 and filtered 1", () => {
  resetFilterMemory();
  const id = nextId();
  const layer = fakeLayer();
  const o = overlay("strip", { layer });
  const a = post();
  a.setAttribute("class", "css-1 r-2");
  a.setAttribute("style", "padding: 4px");
  const before = { style: a.getAttribute("style"), cls: a.getAttribute("class"), html: a.innerHTML, kids: a.childNodes.length, parentIsBody: a.parentNode === document.body };
  try {
    o.render(id, a, { status: "pending", filter: POL });
    assert.equal(layerBoxes("fedo-block", id).length, 1, "one cover box");
    const box = layer.boxes.get(`cover:${id}`);
    assert.ok(box, "the cover is a box in the layer");
    assert.equal(box!.spec.kind, "cover");
    assert.equal(box!.spec.owner, id);
    assert.ok(box!.spec.target === a, "it lies over this post");
    assert.equal(box!.node.tagName, "FEDO-BLOCK");
    assert.match(text(bar(a)), /Covered by your filter: Politics/);
    assert.equal(bar(a)?.getAttribute("data-kind"), "filter");
    assert.equal(bar(a)?.getAttribute("data-mode"), "collapsed");
    assert.equal(a.getAttribute("data-fedo-collapsed"), "", "the marker attribute");
    assert.equal(a.getAttribute("style"), before.style, "the post's own style is untouched");
    assert.equal(a.getAttribute("class"), before.cls, "the post's own class is untouched");
    assert.equal(a.innerHTML, before.html, "nothing is put into the post");
    assert.equal(a.childNodes.length, before.kids);
    assert.equal(a.parentNode === document.body, before.parentIsBody, "the post stays where it is");
    assert.equal(layerBoxes("fedo-overlay", id).length, 0, "no tab while covered");
    assert.ok(!layer.has(`tab:${id}`));
    assert.deepEqual([...layer.boxes.keys()], [`cover:${id}`], "one box, nothing else of Contra on a covered post");
    const c = o.counts!();
    assert.equal(c.hidden, 1, "a filter cover counts as hidden");
    assert.equal(c.filtered, 1);
    // the finished result with the same hit: still covered, the same box
    o.render(id, a, { status: "done", result: base(id, { filter: POL }) });
    assert.ok(covered(a));
    assert.ok(layer.boxes.get(`cover:${id}`)?.node === box!.node, "the same cover element");
    o.clear();
    assert.equal(covered(a), false, "clear() takes the marker off");
    assert.equal(o.counts!().filtered, 0);
    assert.equal(a.innerHTML, before.html);
  } finally { o.clear(); layer.destroy(); }
});

test("(2) never pre-covered: no hit on the state, a topic without `filter`, the category switched off, no switches, a category that is not live", () => {
  resetFilterMemory();
  const cases: { name: string; state: (id: string) => OverlayState; p?: Parameters<typeof createOverlay>[0] }[] = [
    { name: "pending without filter", state: () => ({ status: "pending" }) },
    { name: "a politics topic but no filter: the ui never derives a match", state: (id) => ({ status: "done", result: base(id, { topics: [{ key: "politics", score: 0.95 }] }) }) },
    { name: "the category is switched off", state: () => ({ status: "pending", filter: POL }), p: { prefs: { filters: { conflict: true } } } },
    { name: "no switches", state: () => ({ status: "pending", filter: POL }), p: { prefs: {} } },
    { name: "a stored switch of a category that is not live", state: () => ({ status: "pending", filter: [{ key: "sexual", provider: "rules" }] }), p: { prefs: { filters: { sexual: true } } } },
  ];
  for (const c of cases) {
    const id = nextId();
    const o = overlay("strip", c.p);
    const a = post();
    try {
      o.render(id, a, c.state(id));
      assert.equal(covered(a), false, c.name);
      assert.ok(cover(a) === null, `${c.name}: no cover box`);
      assert.equal(o.counts!().filtered, 0, c.name);
    } finally { o.clear(); }
  }
});

test("(3) Show: a script click does nothing; a real click shows the post, the tab comes back, nothing is counted; the choice holds after remove() and a new element", () => {
  resetFilterMemory();
  const id = nextId();
  const o = overlay("strip");
  const a = post();
  try {
    o.render(id, a, { status: "done", result: { ...loud, itemId: id, overall: { level: "medium", score: 0.6 }, filter: POL } });
    assert.ok(covered(a));
    assert.ok(tabRoot(a) === null, "no tab while covered");
    click(bar(a)?.querySelector("[data-show]"), false);
    assert.equal(covered(a), true, "a script click is ignored");
    assert.ok(cover(a) !== null);
    click(bar(a)?.querySelector("[data-show]"));
    assert.equal(covered(a), false, "the marker attribute is gone");
    assert.ok(cover(a) === null, "the cover box is gone");
    assert.ok(tabRoot(a) !== null, "the post's tab appears");
    const c = o.counts!();
    assert.equal(c.hidden, 0);
    assert.equal(c.filtered, 0);
    // the page rebuilds the post after the glue forgot it (X recycles rows): the reader's choice holds
    o.remove(id);
    assert.equal(layerBoxes("fedo-block", id).length + layerBoxes("fedo-overlay", id).length, 0);
    const b = post();
    o.render(id, b, { status: "pending", filter: POL });
    assert.equal(covered(b), false, "not covered again");
    assert.ok(cover(b) === null);
    o.render(id, b, { status: "done", result: base(id, { filter: POL }) });
    assert.equal(covered(b), false, "also not by the finished result");
  } finally { o.clear(); }
});

test("(4) one cover per post: scam first (with the filter line), then the filter, then slop; ONE Show for every reason; the scam cover is byte-identical without a filter match", () => {
  resetFilterMemory();
  // scam + filter: the scam cover with one extra line
  {
    const id = nextId();
    const o = overlay("strip");
    const a = post();
    try {
      o.render(id, a, { status: "pending", link: scam(), filter: POL });
      assert.equal(layerBoxes("fedo-block", id).length, 1, "one box");
      assert.equal(text(bar(a)?.querySelector(".bt")), "Possible scam link · covered");
      assert.equal(bar(a)?.getAttribute("data-kind"), "scam");
      assert.ok(text(bar(a)).includes("Also matches your filter: Politics."), "the filter line");
      assert.equal(bar(a)?.querySelectorAll("[data-show]").length, 1, "one Show button");
      const c = o.counts!();
      assert.equal(c.hidden, 1);
      assert.equal(c.filtered, 0, "covered for the scam link, not by the filter");
      click(bar(a)?.querySelector("[data-show]"));
      assert.equal(covered(a), false, "one click shows the post");
      assert.equal(layerBoxes("fedo-block", id).length, 0, "no second box appears");
      o.render(id, a, { status: "done", result: base(id, { link: scam(), filter: POL }) });
      assert.equal(covered(a), false, "still shown when the result is back");
      assert.equal(layerBoxes("fedo-block", id).length, 0);
    } finally { o.clear(); }
  }
  // the reader switched the scam cover off: the filter cover
  {
    const id = nextId();
    const o = overlay("strip", { prefs: { hideScam: false, filters: { politics: true } } });
    const a = post();
    try {
      o.render(id, a, { status: "pending", link: scam(), filter: POL });
      assert.equal(text(bar(a)?.querySelector(".bt")), "Covered by your filter: Politics");
      assert.equal(bar(a)?.getAttribute("data-kind"), "filter");
      assert.equal(o.counts!().filtered, 1);
    } finally { o.clear(); }
  }
  // a slop link push (slop mode "collapse", the default) plus the filter: the filter cover
  {
    const id = nextId();
    const o = overlay("strip");
    const a = post();
    try {
      o.render(id, a, { status: "done", result: base(id, { link: slopLink, filter: POL }) });
      assert.equal(layerBoxes("fedo-block", id).length, 1);
      assert.equal(text(bar(a)?.querySelector(".bt")), "Covered by your filter: Politics");
      click(bar(a)?.querySelector("[data-show]"));
      assert.equal(covered(a), false, "one click");
      assert.equal(layerBoxes("fedo-block", id).length, 0);
    } finally { o.clear(); }
  }
  // no filter match: the scam cover is exactly what it was before the filter existed
  const scamHtml = (p: Parameters<typeof createOverlay>[0]) => {
    const id = nextId();
    const o = overlay("strip", p);
    const a = post();
    try {
      o.render(id, a, { status: "pending", link: scam({ reasons: ["wallet_connect", "shortened_link"], domain: "bit.ly" }) });
      return bar(a)?.innerHTML ?? "(no cover)";
    } finally { o.clear(); }
  };
  const plain = scamHtml({ prefs: {} });
  assert.ok(plain.includes("Possible scam link"), "a scam cover");
  assert.equal(scamHtml({}), plain, "with the Politics switch on and no hit: byte-identical");
  assert.equal(scamHtml({ prefs: { filters: { politics: true, conflict: true } } }), plain);
});

test("(5) calm mode: a filter cover is never dimmed, and ONE Show leaves neither cover nor veil, also on a scam cover with the filter line; a pure scam cover keeps today's behaviour", () => {
  resetFilterMemory();
  const high = (id: string, p: Partial<AnalysisResult> = {}): OverlayState => ({ status: "done", result: { ...loud, itemId: id, overall: { level: "high", score: 0.9 }, ...p } });
  const veil = (a: HTMLElement) => boxOf(a, "fedo-veil") !== null;
  // (5) the filter alone
  {
    const id = nextId();
    const o = overlay("strip", { calmMode: true });
    const a = post();
    try {
      o.render(id, a, high(id, { filter: POL }));
      assert.ok(covered(a) && cover(a) !== null, "covered");
      assert.equal(veil(a), false, "covered, not dimmed");
      click(bar(a)?.querySelector("[data-show]"));
      assert.equal(covered(a), false);
      assert.equal(veil(a), false, "no second click: no veil after Show");
      o.render(id, a, high(id, { filter: POL }));
      assert.equal(veil(a), false, "and none on the next render");
    } finally { o.clear(); }
  }
  // (5b, REVIEW 6) scam + filter
  {
    const id = nextId();
    const o = overlay("strip", { calmMode: true });
    const a = post();
    try {
      o.render(id, a, high(id, { link: scam(), filter: POL }));
      assert.equal(text(bar(a)?.querySelector(".bt")), "Possible scam link · covered");
      assert.ok(text(bar(a)).includes("Also matches your filter: Politics."));
      assert.equal(veil(a), false);
      click(bar(a)?.querySelector("[data-show]"));
      assert.equal(covered(a), false);
      assert.ok(cover(a) === null);
      assert.equal(veil(a), false, "ONE Show is enough, also in calm mode");
    } finally { o.clear(); }
  }
  // (5c) a pure scam cover (no filter switch): as before this change, the veil comes after Show
  {
    const id = nextId();
    const o = overlay("strip", { calmMode: true, prefs: {} });
    const a = post();
    try {
      o.render(id, a, high(id, { link: scam() }));
      assert.ok(covered(a));
      assert.ok(!text(bar(a)).includes("Also matches"), "no filter line");
      assert.equal(veil(a), false, "covered, not dimmed");
      click(bar(a)?.querySelector("[data-show]"));
      assert.equal(covered(a), false);
      assert.equal(veil(a), true, "unchanged: calm mode still dims a shown high post");
    } finally { o.clear(); }
  }
});

test("(6) places: a news teaser card is covered; an article page, Reddit, TikTok and <body> are not", () => {
  resetFilterMemory();
  const card = nextId("web:c");
  {
    const o = overlay("strip");
    const a = post("div", `<a href="/news/1"><h3>Bundestag passes the budget</h3><img alt=""></a>`);
    try {
      o.render(card, a, { status: "pending", filter: POL });
      assert.ok(covered(a), "a teaser card is covered");
      assert.match(text(bar(a)?.querySelector(".bt")), /Covered by your filter: Politics/);
    } finally { o.clear(); }
  }
  for (const [id, tag] of [[nextId("web:a"), "article"], [nextId("reddit:"), "article"], [nextId("tiktok:"), "div"]] as const) {
    const o = overlay("strip");
    const a = post(tag);
    try {
      o.render(id, a, { status: "pending", filter: POL });
      o.render(id, a, { status: "done", result: base(id, { filter: POL }) });
      assert.equal(covered(a), false, id);
      assert.ok(cover(a) === null, `${id}: no cover`);
    } finally { o.clear(); }
  }
  const o = overlay("strip");
  const body = document.body as unknown as HTMLElement;
  const id = nextId();
  try {
    o.render(id, body, { status: "pending", filter: POL });
    assert.equal(covered(body), false, "never the whole page");
    assert.equal(layerBoxes("fedo-block", id).length, 0);
  } finally {
    o.clear();
    body.removeAttribute("data-fedo-id");
  }
});

test("(7) a late match for a post on screen is not covered (and not later); off screen, or inside the grace time, it is", (t) => {
  resetFilterMemory();
  let cb!: (recs: { target: Element; isIntersecting: boolean; intersectionRatio: number }[]) => void;
  g.IntersectionObserver = class { constructor(f: typeof cb) { cb = f; } observe() {} unobserve() {} disconnect() {} };
  let clock = 1_000_000;
  t.mock.method(Date, "now", () => clock);
  try {
    const run = (seen: boolean, after: number): string => {
      const id = nextId();
      const o = overlay("strip");
      const a = post();
      try {
        clock = 1_000_000;
        o.render(id, a, { status: "pending" });
        if (seen) cb([{ target: a, isIntersecting: true, intersectionRatio: 1 }]);
        clock += after;
        o.render(id, a, { status: "done", result: base(id, { filter: POL }) });
        const first = covered(a);
        clock += 5_000;
        o.render(id, a, { status: "done", result: base(id, { filter: POL }) });
        return `${first} ${covered(a)}`;
      } finally { o.clear(); }
    };
    assert.equal(run(true, 2_000), "false false", "on screen, 2 s after the first render: spared, also on the next render");
    assert.equal(filterTiming().spared, 1);
    assert.equal(run(false, 2_000), "true true", "the same, never reported on screen: covered");
    assert.equal(run(true, 200), "true true", "on screen, inside the grace time: covered");
    const timing = filterTiming();
    assert.equal(timing.spared, 1);
    assert.equal(timing.ahead, 1);
    assert.equal(timing.onScreen, 1);
  } finally {
    delete g.IntersectionObserver;
  }
});

test("(8) German: 'Von deinem Filter abgedeckt: Politik' and the button 'Anzeigen'", () => {
  resetFilterMemory();
  const id = nextId();
  const o = overlay("strip", { lang: "de" });
  const a = post();
  try {
    o.render(id, a, { status: "pending", filter: [{ key: "politics", provider: "rules" }, { key: "conflict", provider: "rules" }] });
    assert.equal(text(bar(a)?.querySelector(".bt")), "Von deinem Filter abgedeckt: Politik", "only the switched-on category is named");
    assert.equal(text(bar(a)?.querySelector("[data-show]")), "Anzeigen");
    assert.equal(text(bar(a)?.querySelector(".bn")), "Ein Treffer aus Contras Wortlisten. Kann falsch sein.");
  } finally { o.clear(); }
});

test("(9) stored prefs: old prefs and broken values cover nothing; a stored switch covers once the prefs are in, never before", async () => {
  resetFilterMemory();
  try {
    const cases: [Record<string, unknown>, boolean][] = [
      [{ theme: "dark" }, false],
      [{ filters: "yes" }, false],
      [{ filters: { politics: "true" } }, false],
      [{ filters: { politics: 1 } }, false],
      [{ filters: { politics: true } }, true],
    ];
    for (const [saved, want] of cases) {
      const store = prefStorage(saved);
      const id = nextId();
      const o = createOverlay({ layout: "strip", stats: false, lang: "en" });
      const a = post();
      try {
        o.render(id, a, { status: "pending", filter: POL });
        assert.equal(covered(a), false, `${JSON.stringify(saved)}: nothing before the saved switches are known`);
        await tick();
        assert.equal(covered(a), want, JSON.stringify(saved));
        assert.equal(store.sets.length, 0, "reading the switches writes nothing");
      } finally { o.clear(); }
    }
  } finally { delete g.chrome; }
});

test("(10) keyboard (REVIEW 3): Show is a real, focusable button with a text; the box keeps role=note; nothing is aria-hidden", () => {
  resetFilterMemory();
  const id = nextId();
  const o = overlay("strip");
  const a = post();
  try {
    o.render(id, a, { status: "pending", filter: POL });
    const host = cover(a);
    const box = bar(a);
    assert.ok(host !== null && box !== null, "a cover");
    const show = box!.querySelector("[data-show]");
    assert.equal(show?.tagName, "BUTTON");
    assert.equal(show?.hasAttribute("tabindex"), false, "no tabindex: in the tab order");
    assert.equal(show?.hasAttribute("disabled"), false);
    assert.ok(text(show).length > 0, "a text a screen reader can say");
    assert.equal(box!.getAttribute("role"), "note");
    assert.equal(host!.hasAttribute("aria-hidden"), false);
    assert.equal(box!.hasAttribute("aria-hidden"), false);
  } finally { o.clear(); }
});

test("(11) a covered post in view: the open card, the focus panel, the pinned card, the pill and the buddy say only the cover's line, never its author, words or techniques; Show brings them back", () => {
  resetFilterMemory();
  const LINE = "Covered by your filter: Politics";
  const label = techniqueLabel("fear_framing", "en");
  const leaks = (s: string) => s.includes(label) || s.includes("destroying our country") || s.includes("@handle");
  const fixed = (tag: string) => document.querySelector(tag)?.shadowRoot ?? null;
  const done = (id: string): OverlayState => ({ status: "done", result: { ...loud, itemId: id, filter: POL } });
  // the open card (layout "hud") and the card pinned under the pill (layout "strip")
  for (const [layout, p] of [["hud", { hudFolded: false }], ["strip", { topPinned: true, hudFolded: false }]] as const) {
    const id = nextId();
    const o = overlay(layout, { prefs: { filters: { politics: true }, ...p } });
    const a = post();
    try {
      o.render(id, a, done(id));
      assert.ok(covered(a), `${layout}: covered`);
      const card = fixed("fedo-hud");
      assert.ok(card !== null, `${layout}: the card`);
      const body = text(card!.querySelector("[data-who]")) + " | " + text(card!.querySelector(".view"));
      assert.equal(leaks(body), false, `${layout}: the card repeats the covered post: ${body.slice(0, 160)}`);
      assert.equal(text(card!.querySelector(".view")), LINE, `${layout}: the cover's own line`);
      if (layout === "strip") {
        const pill = fixed("fedo-top")!;
        assert.equal(text(pill.querySelector(".ls")), "", "the pill: a plain dot, no technique");
        assert.equal(pill.querySelector("[data-pill]")!.hasAttribute("data-group"), false);
        assert.ok(pill.querySelector("[data-pill]")!.getAttribute("aria-label")!.startsWith(LINE), "the pill's name is the cover's line");
      }
      click(bar(a)?.querySelector("[data-show]"));
      assert.equal(covered(a), false, `${layout}: shown`);
      assert.ok(text(fixed("fedo-hud")!.querySelector(".view")).includes(label), `${layout}: after Show the card talks about the post again`);
    } finally { o.clear(); }
  }
  // the focus panel
  {
    const id = nextId();
    const o = overlay("focus");
    const a = post();
    try {
      o.render(id, a, done(id));
      const root = fixed("fedo-focus")!;
      const body = text(root.querySelector("[data-who]")) + " | " + text(root.querySelector(".fbody"));
      assert.equal(leaks(body), false, `focus: ${body.slice(0, 160)}`);
      assert.equal(text(root.querySelector(".fbody")), LINE);
      click(bar(a)?.querySelector("[data-show]"));
      assert.ok(text(fixed("fedo-focus")!.querySelector(".fbody")).includes(label), "focus: after Show");
    } finally { o.clear(); }
  }
  // the buddy: it does not speak about a covered post; asked through the orb it says the cover's line and offers no "Why?"
  {
    const id = nextId();
    const o = overlay("buddy");
    const a = post();
    try {
      o.render(id, a, done(id));
      const root = fixed("fedo-buddy")!;
      assert.equal(text(root.querySelector(".bslot")), "", "no bubble by itself");
      click(root.querySelector("[data-orb]"));
      assert.equal(text(root.querySelector(".bubble .say")), LINE);
      assert.ok(root.querySelector("[data-bwhy]") === null, "no Why? for a covered post");
      assert.equal(leaks(text(root.querySelector(".bslot"))), false);
    } finally { o.clear(); }
  }
});
