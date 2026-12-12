/**
 * The resting chip of a result line and the listening countdown, in a fake DOM (linkedom, no browser, no network).
 * Layout "strip": a result rests as a small chip; the full line (the pill) shows while the pointer is on the chip or the unfolded line
 * (never merely on the post), while the keyboard focus is in the tab, and while something is open under it. linkedom has no layout and no CSS engine, so "which form
 * shows" is read from the ONE attribute the overlay writes on its own host (`data-rest`), and sizes are read from the style rules.
 * NOT covered here (needs a real browser): how the chip looks on x.com, and whether it clears the next post's first line there.
 *   node --import tsx --test ui/test/rest-chip.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { FIXTURE_RESULTS, LANGS, type AnalysisResult, type LinkVerdict, type MediaVerdict, type OverlayState, type SlopNotice, type VideoProgress, type VideoUnavailableReason } from "@contracts";
import { boxOf, fakeLayer, installDom, tabRoot } from "./dom-env";
import { pageHtml } from "./untouched";

const { window, document } = installDom();
const g = globalThis as Record<string, unknown>;
g.CSS = { escape: (s: string) => s.replace(/["\\]/g, "\\$&") };
/** the overlay's 1 s ticker, run by hand */
const ticks: (() => void)[] = [];
g.setInterval = ((fn: () => void) => { ticks.push(fn); return ticks.length; }) as unknown as typeof setInterval;

const { createOverlay, HOVER_INTENT_MS, nextShort, nextText, restCount, restNames, videoNote, videoShort } = await import("../index");
const { resetFilterMemory } = await import("../filter-cover");
const { TAB } = await import("../layer");
const { OVERLAY_CSS } = await import("../styles");
const { DEFAULT_PREFS } = await import("../prefs");
const { t } = await import("../i18n");

type Opts = NonNullable<Parameters<typeof createOverlay>[0]>;
const loud = FIXTURE_RESULTS.find((r) => r.itemId === "x:1001")!;
let n = 0;
const nextId = () => `x:${77000 + ++n}`;
const base = (id: string, p: Partial<AnalysisResult> = {}): AnalysisResult => ({ itemId: id, source: "local", latencyMs: 7, overall: { level: "none", score: 0 }, signals: [{ key: "fear_framing", score: 0.1 }], ...p });
const scam = (p: Partial<LinkVerdict> = {}): LinkVerdict => ({ action: "hint", kind: "scam", reasons: ["wallet_connect", "shortened_link"], domain: "bit.ly", provider: "rules", ...p });
const notice = (p: Partial<SlopNotice> = {}): SlopNotice => ({ level: "label", ai: false, reasons: ["stock_hook", "list_scaffold"], provider: "rules", ...p });
const media = (p: Partial<MediaVerdict>): MediaVerdict => ({ mediaIndex: 0, type: "image", aiScore: 0.8, label: "possible_ai", provider: "vision", ...p });
const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const settle = () => wait(HOVER_INTENT_MS + 30);
function post(): HTMLElement {
  document.body.innerHTML = "";
  const a = document.createElement("article");
  a.innerHTML = `<div class="author">Name <span class="handle">@handle</span></div><div class="text">They are destroying our country, wake up.</div><div class="actions"><span>12</span></div>`;
  document.body.appendChild(a);
  return a as unknown as HTMLElement;
}
const overlay = (p: Opts = {}) => createOverlay({ layout: "strip", theme: "dark", stats: false, lang: "en", ...p });
const host = (a: HTMLElement) => boxOf(a, "fedo-overlay")!;
const chip = (a: HTMLElement) => tabRoot(a)!.querySelector<HTMLElement>("[data-rest-chip]")!;
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const resting = (a: HTMLElement) => host(a).hasAttribute("data-rest");
function fire(el: Element | Document, type: string, props: Record<string, unknown> = {}) {
  const ev = new window.Event(type, { bubbles: true });
  for (const [k, v] of Object.entries(props)) Object.defineProperty(ev, k, { value: v });
  el.dispatchEvent(ev);
}
const click = (el: Element | null | undefined) => { assert.ok(el, "element exists"); fire(el!, "click", { isTrusted: true }); };
/**
 * linkedom has no focus model. A stand-in: the tab's `activeElement` is `el` while it is in the tab, and `el` matches `:focus-visible`
 * only for a keyboard focus (a browser shows no focus ring on a button that got the focus from a mouse press). Fires `focusin` like a browser.
 */
function focusOn(a: HTMLElement, el: Element, by: "keyboard" | "mouse") {
  const root = tabRoot(a)!;
  Object.defineProperty(root, "activeElement", { configurable: true, get: () => (root.contains(el) ? el : null) });
  const matches = el.matches.bind(el);
  (el as unknown as { matches: (s: string) => boolean }).matches = (s) => (s === ":focus-visible" ? by === "keyboard" : matches(s));
  fire(el, "focusin");
}
/** the focus left the tab: `focusout` with nothing of ours as the next target */
function blur(a: HTMLElement, el: Element) {
  Object.defineProperty(tabRoot(a)!, "activeElement", { configurable: true, get: () => null });
  fire(el, "focusout", { relatedTarget: null });
}
const pressOutside = () => fire(document.body, "pointerdown");
/** one rule of the overlay's style sheet, by its selector */
const rule = (selector: string): string => {
  const at = OVERLAY_CSS.indexOf(`${selector} {`);
  assert.ok(at >= 0, `rule ${selector}`);
  return OVERLAY_CSS.slice(at, OVERLAY_CSS.indexOf("}", at));
};

// ── A: the resting form ──────────────────────────────────────────────────────────────────
test("rest: the chip is one <button> in the tab; analysing = a pulsing dot and no text; nothing found = a plain muted dot, no check, no word", () => {
  const o = overlay();
  const a = post();
  const id = nextId();
  o.render(id, a, { status: "pending" });
  const c = chip(a);
  assert.equal(c.tagName, "BUTTON", "focusable, Enter and Space arrive as a click");
  assert.equal(c.getAttribute("type"), "button");
  assert.ok(!c.hasAttribute("hidden") && !c.hasAttribute("disabled") && c.getAttribute("tabindex") !== "-1");
  assert.ok(resting(a), "the tab rests");
  assert.ok(c.querySelector(".qd.busy"));
  assert.equal(text(c), "", "no text while analysing");
  assert.match(c.getAttribute("aria-label")!, /analyzing/);

  o.render(id, a, { status: "done", result: base(id) });
  assert.equal(chip(a), c, "the same button for the life of the tab (it keeps the keyboard focus across renders)");
  assert.equal(c.querySelector(".qd")!.className, "qd", "a plain dot");
  assert.equal(c.querySelector("svg"), null, "no check mark: it would read as “verified”");
  assert.equal(c.querySelector(".qw"), null, "no word");
  assert.equal(text(c), "");
  assert.match(c.getAttribute("aria-label")!, /analyzed, no strong signals/);
  assert.equal(c.getAttribute("aria-expanded"), "false");
  // the full line is still in the tab (hidden by the style sheet while the host says `data-rest`), with its check and its words
  const line = tabRoot(a)!.querySelector(".view [data-toggle]")!;
  assert.ok(line.querySelector("svg"), "the unfolded line keeps the check");
  assert.equal(text(line.querySelector(".labs")), "No strong signals");
  o.clear();
});

test("rest: signals = a dot in the group of the strongest technique, its name and “+N” for the others (2026-12-10); colour-blind themes show the group's glyph", () => {
  const o = overlay({ minScore: 0.5 });
  const a = post();
  const id = nextId();
  o.render(id, a, { status: "done", result: { ...loud, itemId: id } });
  const c = chip(a);
  assert.equal(c.getAttribute("data-group"), "rhetoric", "fear framing is the strongest");
  assert.ok(c.querySelector(".qd.on"));
  assert.equal(text(c.querySelector(".qw")), "Fear framing", "the strongest technique by name");
  assert.equal(text(c.querySelector(".qn")), "+4", "the four others");
  assert.equal(text(c), "Fear framing+4", "ONE word and a number");
  assert.match(c.getAttribute("aria-label")!, /analyzed, signals: 5 \(Fear framing, Us vs\. them, Unsupported factual claim\)/);
  o.clear();

  const cb = overlay({ theme: "dark-cb", minScore: 0.5 });
  const b = post();
  const id2 = nextId();
  cb.render(id2, b, { status: "done", result: { ...loud, itemId: id2 } });
  assert.ok(chip(b).querySelector(".glyph"), "a glyph, not colour alone");
  assert.equal(chip(b).querySelector(".qd.on"), null);
  assert.ok(text(chip(b)).endsWith("Fear framing+4"));
  cb.clear();
});

test("rest: an error, too little text and a weak signal get a hollow dot (never the plain dot of a clean result); a live result without findings keeps pulsing", () => {
  const o = overlay({ minScore: 0.5 });
  const a = post();
  const id = nextId();
  o.render(id, a, { status: "error", message: "x" });
  assert.ok(chip(a).querySelector(".qd.none"));
  assert.match(chip(a).getAttribute("aria-label")!, /Analysis unavailable/);
  o.render(id, a, { status: "done", result: base(id, { coverage: "insufficient" }) });
  assert.ok(chip(a).querySelector(".qd.none") && chip(a).querySelectorAll(".qd").length === 1);
  assert.match(chip(a).getAttribute("aria-label")!, /Not enough text to assess/);
  o.render(id, a, { status: "done", result: base(id, { weakSignal: { key: "fear_framing", score: 0.3, evidence: "wake up" } }) });
  assert.ok(chip(a).querySelector(".qd.none") && chip(a).querySelectorAll(".qd").length === 1);
  assert.match(chip(a).getAttribute("aria-label")!, /Weak signal: Fear framing/);
  o.render(id, a, { status: "done", result: base(id, { partial: true }) });
  assert.ok(chip(a).querySelector(".qd.busy") && chip(a).querySelectorAll(".qd").length === 1, "not clean while the video is still heard");
  assert.match(chip(a).getAttribute("aria-label")!, /LIVE/);
  o.clear();
});

test("rest: a notice shows as ONE short word, the most important first (link · hidden advertising · pattern · AI picture · advertising · opinion)", () => {
  const word = (p: Partial<AnalysisResult>, opts: Opts = {}, lang: "en" | "de" = "en") => {
    const o = overlay({ minScore: 0.5, lang, prefs: { slopMode: "label" }, ...opts });
    const a = post();
    const id = nextId();
    o.render(id, a, { status: "done", result: base(id, p) });
    const c = chip(a);
    const out = { words: [...c.querySelectorAll(".qw")].map((w) => text(w)), label: c.getAttribute("aria-label")!, group: c.getAttribute("data-group"), clean: c.querySelector(".qd")?.className === "qd", count: text(c.querySelector(".qn")) };
    o.clear();
    return out;
  };
  const hidden = { kind: "hidden", pattern: "personal_recommendation", evidence: "Use my code GLOW20", provider: "rules" } as const;
  const fact = media({ label: "likely_ai", provider: "platform-label", aiScore: 1 });
  const all = word({ link: scam(), ad: hidden, slop: notice(), media: [fact], postKind: { key: "opinion", confidence: 0.9 } as never });
  assert.deepEqual(all.words, ["Link?"], "exactly one word");
  assert.equal(all.group, "credibility");
  assert.equal(all.clean, false, "a finding never stands next to the plain dot of a clean result");
  assert.match(all.label, /Possible scam link/, "the accessible name says it in full");
  assert.deepEqual(word({ ad: hidden, slop: notice(), media: [fact] }).words, ["Ad?"]);
  assert.deepEqual(word({ slop: notice(), media: [fact] }).words, ["Pattern"]);
  assert.equal(word({ slop: notice() }).group, "synthetic");
  assert.deepEqual(word({ media: [fact], ad: { kind: "labelled", by: "platform", provider: "rules" } as never }).words, ["AI"]);
  assert.deepEqual(word({ media: [media({ looks: 2, second: "vision" })] }, { prefs: { aiEstimateBadge: true } }).words, ["AI?"], "an estimate keeps its question mark");
  assert.deepEqual(word({ media: [media({ looks: 2, second: "vision" })] }).words, [], "no badge on the picture, no word on the chip");
  const labelled = word({ ad: { kind: "labelled", by: "platform", provider: "rules" } as never, postKind: { key: "opinion", confidence: 0.9 } as never });
  assert.deepEqual(labelled.words, ["Ad"], "the advertising word stays: a stated fact");
  assert.equal(labelled.clean, true, "labelled advertising says what kind of post this is: no finding");
  assert.deepEqual(word({ ad: { kind: "open" } as never }).words, ["Ad"]);
  assert.deepEqual(word({ postKind: { key: "opinion", confidence: 0.9 } as never }).words, ["Opinion"], "a personal opinion keeps its label");
  // the other kinds come from unmeasured rules: no word at rest, the accessible name still says it
  for (const key of ["claim", "news", "humour", "question", "advertising"]) {
    const k = word({ postKind: { key, confidence: 0.9 } as never });
    assert.deepEqual(k.words, [], `${key}: no word at rest`);
    assert.equal(k.clean, true, `${key}: the plain dot`);
    assert.match(k.label, new RegExp(t("en", "tab.rest.clean")), `${key}: still analysed, no strong signals`);
  }
  // with findings: the number and the word
  const both = word({ signals: [{ key: "fear_framing", score: 0.9 }], slop: notice() });
  assert.deepEqual([both.count, both.words, both.group], ["1", ["Pattern"], "rhetoric"]);
  // the reader switched the pattern label off: no word, and the pattern is not counted
  const off = word({ signals: [{ key: "possible_ai_slop", score: 0.9 }], slop: notice() }, { prefs: { slopMode: "off" } });
  assert.deepEqual([off.words, off.count, off.clean], [[], "", true]);
  assert.deepEqual(word({ link: scam(), slop: notice() }, {}, "de").words, ["Link?"]);
  assert.deepEqual(word({ ad: hidden }, {}, "de").words, ["Werbung?"]);
  assert.deepEqual(word({ slop: notice() }, {}, "de").words, ["Muster"]);
});

test("rest: an early link verdict shows its word while the post is still analysed", () => {
  const o = overlay();
  const a = post();
  const id = nextId();
  o.render(id, a, { status: "pending", link: scam() });
  assert.ok(chip(a).querySelector(".qd.busy"));
  assert.equal(text(chip(a)), "Link?");
  o.clear();
});

test("rest: the word of a remembered link verdict stays on the chip when the analysis failed", () => {
  const o = overlay();
  const a = post();
  const id = nextId();
  o.render(id, a, { status: "pending", link: scam() });
  o.render(id, a, { status: "error", message: "x" });
  const c = chip(a);
  assert.ok(c.querySelector(".qd.none"), "the hollow dot of a failed analysis");
  assert.deepEqual([...c.querySelectorAll(".qw")].map((w) => text(w)), ["Link?"]);
  assert.equal(c.getAttribute("data-group"), "credibility");
  assert.match(c.getAttribute("aria-label")!, /Analysis unavailable\. Possible scam link/);
  assert.ok(tabRoot(a)!.querySelector('.view [data-chip="link"]'), "the full line carries the chip, as before");
  o.clear();
});

test("rest: only a personal opinion keeps its kind word (“Opinion” / “Meinung”); the other kinds leave the chip and stay in the name, the unfolded line and Details", () => {
  const kind = (key: string, lang: "en" | "de") => {
    const o = overlay({ lang });
    const a = post();
    const id = nextId();
    o.render(id, a, { status: "done", result: base(id, { postKind: { key, confidence: 0.9 } as never }) });
    const out = {
      words: [...chip(a).querySelectorAll(".qw")].map((w) => text(w)), label: chip(a).getAttribute("aria-label")!,
      line: text(tabRoot(a)!.querySelector(".view .bar .chip.kind")),
    };
    click(tabRoot(a)!.querySelector("[data-toggle]"));
    const details = text(tabRoot(a)!.querySelector(".panel .chips .chip.kind"));
    o.clear();
    return { ...out, details };
  };
  assert.deepEqual(kind("opinion", "en").words, ["Opinion"]);
  assert.deepEqual(kind("opinion", "de").words, ["Meinung"]);
  const full: Record<string, [string, string]> = {
    claim: ["Claim", "Behauptung"], news: ["News report", "Nachricht"], humour: ["Humour or satire", "Humor oder Satire"],
    question: ["Question", "Frage"], advertising: ["Advertising", "Werbung"],
  };
  for (const [key, [en, de]] of Object.entries(full)) {
    for (const [lang, said] of [["en", en], ["de", de]] as const) {
      const k = kind(key, lang);
      assert.deepEqual(k.words, [], `${lang} ${key}: no word at rest`);
      assert.ok(k.label.includes(said), `${lang} ${key}: the accessible name keeps the kind's full label`);
      assert.equal(k.line, said, `${lang} ${key}: the unfolded line shows it`);
      assert.equal(k.details, said, `${lang} ${key}: Details show it`);
    }
  }
  assert.ok(kind("opinion", "de").label.includes("Meinung"));
});

// ── A: rest or full ──────────────────────────────────────────────────────────────────────
test("full line: only the pointer on our own tab (chip or line) shows it after a short rest, never the pointer on the post; leaving folds it; touch has no hover", async () => {
  const o = overlay({ minScore: 0.5 });
  const a = post();
  const id = nextId();
  o.render(id, a, { status: "done", result: { ...loud, itemId: id } });
  const other = document.createElement("div");
  document.body.appendChild(other);
  assert.ok(resting(a));

  // resting on the post's text or on the post itself unfolds nothing (the line would lie over the next post's name and avatar)
  fire(a.querySelector(".text")!, "pointerover", { pointerType: "mouse" });
  await settle();
  assert.ok(resting(a), "the post's text: still the chip");
  fire(a, "pointerover", { pointerType: "mouse" });
  await settle();
  assert.ok(resting(a), "the post itself: still the chip");
  // onto the tab (the chip; in a browser an event from inside its shadow root reaches the document as the host)
  fire(host(a), "pointerover", { pointerType: "mouse" });
  assert.ok(resting(a), "not at once: the pointer may only be crossing");
  await settle();
  assert.ok(!resting(a), "the full line shows");
  // a quick trip away and back folds nothing
  fire(other, "pointerover", { pointerType: "mouse" });
  fire(host(a), "pointerover", { pointerType: "mouse" });
  await settle();
  assert.ok(!resting(a));
  // from the line onto the post: that is leaving the tab
  fire(a, "pointerover", { pointerType: "mouse" });
  await settle();
  assert.ok(resting(a), "the pointer left the tab: the chip again");

  fire(host(a), "pointerover", { pointerType: "mouse" });
  await settle();
  assert.ok(!resting(a));
  fire(other, "pointerover", { pointerType: "mouse" });
  await settle();
  assert.ok(resting(a), "another element folds it");

  fire(host(a), "pointerover", { pointerType: "mouse" });
  await settle();
  assert.ok(!resting(a));
  fire(host(a), "pointerout", { pointerType: "mouse", relatedTarget: null });
  await settle();
  assert.ok(resting(a), "the pointer left the window");

  fire(host(a), "pointerover", { pointerType: "touch" });
  await settle();
  assert.ok(resting(a), "a touch is no hover");
  o.clear();
});

test("full line: a picture badge of the post (a box in the layer, owned by the post) does not unfold it either", async () => {
  // the badge is a box of the post in the layer, yet pointing at it is not asking for the line
  const layer = fakeLayer();
  const o = overlay({ minScore: 0.5, layer });
  try {
    const a = post();
    const id = nextId();
    o.render(id, a, { status: "done", result: { ...loud, itemId: id } });
    const badge = document.createElement("fedo-media") as unknown as HTMLElement;
    badge.dataset.layer = "badge";
    layer.put(`badge:${id}#0`, badge, { kind: "badge", target: a, owner: id, post: a });
    fire(badge, "pointerover", { pointerType: "mouse" });
    await settle();
    assert.ok(resting(a), "the badge: still the chip");
    fire(host(a), "pointerover", { pointerType: "mouse" });
    await settle();
    assert.ok(!resting(a), "the chip: the full line");
  } finally { o.clear(); layer.destroy(); }
});

test("full line: only the tab under the pointer shows it; a removed post is forgotten", async () => {
  const o = overlay();
  document.body.innerHTML = "";
  const [a, b] = [document.createElement("article"), document.createElement("article")].map((el) => { el.innerHTML = `<div class="text">t</div>`; document.body.appendChild(el); return el as unknown as HTMLElement; });
  const [ida, idb] = [nextId(), nextId()];
  o.render(ida, a!, { status: "done", result: base(ida) });
  o.render(idb, b!, { status: "done", result: base(idb) });
  fire(host(a!), "pointerover", { pointerType: "mouse" });
  await settle();
  assert.deepEqual([resting(a!), resting(b!)], [false, true]);
  fire(host(b!), "pointerover", { pointerType: "mouse" });
  await settle();
  assert.deepEqual([resting(a!), resting(b!)], [true, false]);
  o.remove(idb);
  o.render(idb, b!, { status: "done", result: base(idb) });
  assert.ok(resting(b!), "a post that was removed and came back rests");
  o.clear();
});

test("full line: the keyboard focus in the tab shows it, leaving folds it", async () => {
  const o = overlay();
  const a = post();
  const id = nextId();
  o.render(id, a, { status: "done", result: base(id) });
  focusOn(a, chip(a), "keyboard");
  assert.ok(!resting(a), "focus on the chip: the full line");
  // a re-render while focused keeps it
  o.render(id, a, { status: "done", result: base(id, { coverage: "text_only" }) });
  assert.ok(!resting(a));
  blur(a, chip(a));
  await wait(5);
  assert.ok(resting(a));
  // the focus moves from the chip to a control of the line: still inside
  focusOn(a, chip(a), "keyboard");
  fire(chip(a), "focusout", { relatedTarget: tabRoot(a)!.querySelector("[data-toggle]") });
  focusOn(a, tabRoot(a)!.querySelector("[data-toggle]")!, "keyboard");
  await wait(5);
  assert.ok(!resting(a));
  o.clear();
});

test("full line: the focus a mouse press leaves on the chip is no keyboard focus; the line folds when the pointer leaves", async () => {
  const o = overlay({ minScore: 0.5 });
  const a = post();
  const id = nextId();
  o.render(id, a, { status: "done", result: { ...loud, itemId: id } });
  const other = document.createElement("div");
  document.body.appendChild(other);
  fire(host(a), "pointerover", { pointerType: "mouse" });
  await settle();
  assert.ok(!resting(a));
  // a browser focuses a <button> on a mouse press, without a focus ring
  focusOn(a, chip(a), "mouse");
  click(chip(a));
  assert.ok(tabRoot(a)!.querySelector(".panel"));
  click(chip(a));
  assert.equal(tabRoot(a)!.querySelector(".panel"), null);
  fire(other, "pointerover", { pointerType: "mouse" });
  await settle();
  assert.ok(resting(a), "the pointer left the chip and the line, the details are closed: the chip again");
  // the same focus becomes a keyboard focus (the reader pressed a key): the next look at it shows the line
  focusOn(a, chip(a), "keyboard");
  assert.ok(!resting(a));
  o.clear();
});

test("full line: a focused control that its own render took away does not keep the line (no focusout is needed)", () => {
  const o = overlay({ calmMode: true, minScore: 0.5 });
  const a = post();
  const id = nextId();
  o.render(id, a, { status: "done", result: { ...loud, itemId: id, overall: { level: "high", score: 0.9 } } });
  const show = tabRoot(a)!.querySelector("[data-reveal]")!;
  focusOn(a, show, "keyboard");
  click(show);
  assert.equal(tabRoot(a)!.querySelector("[data-reveal]"), null, "the button is gone");
  assert.ok(resting(a), "nothing in the tab holds the focus any more: the chip");
  o.clear();
});

test("a press on the chip opens the details like a press on the line; the open panel keeps the full line; a press outside closes and folds", () => {
  const o = overlay({ minScore: 0.5 });
  const a = post();
  const id = nextId();
  o.render(id, a, { status: "done", result: { ...loud, itemId: id } });
  assert.equal(tabRoot(a)!.querySelector(".panel"), null);
  click(chip(a));
  assert.ok(tabRoot(a)!.querySelector(".panel"), "the details are open");
  assert.ok(!resting(a), "the full line shows while they are");
  assert.equal(chip(a).getAttribute("aria-expanded"), "true");
  click(chip(a));
  assert.equal(tabRoot(a)!.querySelector(".panel"), null, "a second press closes them");
  assert.ok(resting(a));
  click(chip(a));
  pressOutside();
  assert.equal(tabRoot(a)!.querySelector(".panel"), null);
  assert.ok(resting(a));
  // the line's own toggle still works, and the chip follows
  click(tabRoot(a)!.querySelector("[data-toggle]"));
  assert.ok(!resting(a));
  assert.equal(chip(a).getAttribute("aria-expanded"), "true");
  o.clear();
});

test("a press on the chip of a line without details (analysing, a muted video) shows the full line until a press outside", () => {
  const o = overlay();
  const a = post();
  const id = nextId();
  o.render(id, a, { status: "pending", progress: { phase: "muted", coveredSec: 0 } });
  assert.ok(resting(a));
  assert.equal(chip(a).hasAttribute("aria-expanded"), false, "nothing to expand");
  click(chip(a));
  assert.ok(!resting(a), "the sentence can be read (a finger has no hover)");
  assert.ok(tabRoot(a)!.querySelector(".view")!.innerHTML.includes("Unmute the video to analyze the speech"));
  pressOutside();
  assert.ok(resting(a));
  o.clear();
});

test("a press on the chip while the post is analysed does not keep the line for good: after the result, the details opened and closed fold it", () => {
  const o = overlay({ minScore: 0.5 });
  const a = post();
  const id = nextId();
  o.render(id, a, { status: "pending" });
  click(chip(a));
  assert.ok(!resting(a), "the sentence shows");
  o.render(id, a, { status: "done", result: { ...loud, itemId: id } });
  click(chip(a));
  assert.ok(tabRoot(a)!.querySelector(".panel"), "now the chip opens the details");
  click(chip(a));
  assert.equal(tabRoot(a)!.querySelector(".panel"), null);
  assert.ok(resting(a), "closed again: the chip");
  o.clear();
});

test("an open chip box and a dimmed post keep the full line", () => {
  const o = overlay({ calmMode: true });
  const a = post();
  const id = nextId();
  o.render(id, a, { status: "done", result: base(id, { link: scam() }) });
  assert.ok(resting(a));
  click(tabRoot(a)!.querySelector('[data-chip="link"]'));
  assert.ok(tabRoot(a)!.querySelector(".chipbox"));
  assert.ok(!resting(a));
  pressOutside();
  assert.ok(resting(a));
  // calm mode dims a post: "Dimmed · Show" is the way back and must be in reach
  o.render(id, a, { status: "done", result: { ...loud, itemId: id, overall: { level: "high", score: 0.9 } } });
  assert.ok(boxOf(a, "fedo-veil"));
  assert.ok(!resting(a));
  click(tabRoot(a)!.querySelector("[data-reveal]"));
  assert.ok(resting(a), "shown again: the chip");
  o.clear();
});

test("preference “Always show the full result line”: off by default; on = no chip, the full line always; the other layouts have no chip", async () => {
  assert.equal(DEFAULT_PREFS.fullLine, false);
  const o = overlay({ prefs: { fullLine: true } });
  const a = post();
  const id = nextId();
  o.render(id, a, { status: "pending" });
  assert.ok(!resting(a));
  assert.ok(chip(a).hasAttribute("hidden"), "no chip, so no second stop for the keyboard");
  o.render(id, a, { status: "done", result: { ...loud, itemId: id } });
  assert.ok(!resting(a) && chip(a).hasAttribute("hidden"));
  assert.ok(tabRoot(a)!.querySelector(".view > .bar .strip"), "today's pill");
  fire(host(a), "pointerover", { pointerType: "mouse" });
  await settle();
  assert.ok(!resting(a));
  fire(document.body, "pointerover", { pointerType: "mouse" });
  await settle();
  assert.ok(!resting(a), "leaving does not fold it either");
  o.clear();

  const hud = overlay({ layout: "hud", cloud: true });
  const b = post();
  const id2 = nextId();
  hud.render(id2, b, { status: "done", result: base(id2, { link: scam() }) });
  assert.ok(tabRoot(b)!.querySelector('[data-chip="link"]'), "the must-read chip of the fixed layouts");
  assert.ok(!resting(b) && chip(b).hasAttribute("hidden"));
  hud.clear();
});

test("the box outside the chip takes no pointer events; at rest the chip is at most 16 px high and 182 px wide; reduced motion: no pulse, no slide", () => {
  assert.ok(TAB.rest <= 16 && TAB.restMax <= 182 && TAB.inside <= 2, "the numbers the styles are built from");
  // the host lets everything through; at rest the full line is not drawn, so the chip is the only thing in the box that takes a click
  assert.match(rule(`:host([data-layer="tab"])`), /pointer-events:\s*none/);
  const chipRule = rule(`:host([data-layer="tab"]) .qc`);
  assert.match(chipRule, new RegExp(`height:\\s*${TAB.rest}px`));
  assert.match(chipRule, new RegExp(`max-width:\\s*${TAB.restMax}px`));
  assert.match(chipRule, /float:\s*left/, "at the left end of the box; the line unfolds beside it, the chip itself never moves");
  assert.match(chipRule, /pointer-events:\s*auto/);
  assert.match(chipRule, /white-space:\s*nowrap/);
  assert.doesNotMatch(chipRule, /box-shadow/, "quieter than the pill");
  assert.match(chipRule, /color:\s*var\(--ink-muted\)/);
  assert.match(OVERLAY_CSS, /:host\(\[data-layer="tab"\]\[data-rest\]\) \.view \{ display: none; \}/);
  assert.match(OVERLAY_CSS, /:host\(\[data-layer="tab"\]\) \.qc\[hidden\] \{ display: none; \}/);
  // only the word may shrink, so the chip never grows past its largest width
  assert.match(rule(".qw"), /min-width:\s*0;\s*overflow:\s*hidden;\s*text-overflow:\s*ellipsis/);
  for (const part of [".qd", ".qn", ".qe"]) assert.match(rule(part), /flex:\s*none/, `${part} keeps its size`);
  assert.match(OVERLAY_CSS, /@media \(prefers-reduced-motion: reduce\) \{ :host\(\[data-layer="tab"\]\[data-chip\]\) \.view \{ animation: none; \} \.qd\.busy \{ animation: none; \} \}/);
});

test("bigger marks (+30 %): dot 8 px, number / word / ear 13 px in the same 14 px chip; the hairline takes no height; teasers keep 140 px", () => {
  // the box does not grow: 2 px on the post, 12 px below its edge (ui/layer.ts TAB); the +30 % is inside the chip
  assert.ok(TAB.rest === 14 && TAB.inside === 2, "the chip's box is as high and lies as deep on the post as before");
  const dot = rule(".qd");
  assert.match(dot, /width:\s*8px/);
  assert.match(dot, /height:\s*8px/);
  assert.match(rule(".qd.none"), /inset 0 0 0 2px/, "the hollow dot's ring grows with it");
  assert.match(rule(".qn"), /13px\/14px/);
  assert.match(rule(".qe"), /font-size:\s*13px/);
  assert.match(rule(".qw"), /line-height:\s*16px/, "the word's own line is taller than the chip, so its overflow: hidden never clips a descender");
  const chipRule = rule(`:host([data-layer="tab"]) .qc`);
  assert.match(chipRule, /font:\s*500 13px\/14px/, "the word inherits 13 px from the chip");
  assert.match(chipRule, /outline:\s*1px solid var\(--hairline\)/);
  assert.match(chipRule, /outline-offset:\s*-1px/, "the hairline is drawn inside the box");
  assert.doesNotMatch(chipRule, /border:\s*1px/, "a border would take 2 px of the 14 from the text");
  assert.ok(OVERLAY_CSS.includes(`:host([data-layer="tab"][data-compact]) .qc { max-width: 140px; }`), "a narrow teaser card keeps the old cap, so the unfolded line keeps its room");
});

test("the unfold animation belongs to the chip only: with the full line always on, and in the other layouts, the pill is drawn as before", () => {
  // `data-chip` is on the host only while the chip is in use (see the test below); without it no rule animates the view
  assert.match(OVERLAY_CSS, /:host\(\[data-layer="tab"\]\[data-chip\]\) \.view \{ animation: unfold \.12s ease-out; \}/);
  assert.doesNotMatch(OVERLAY_CSS, /:host\(\[data-layer="tab"\]\) \.view \{ animation: unfold/);
});

test("a finger's larger target grows sideways only: nothing of it lies below the chip, on the next post", () => {
  const m = /@media \(pointer: coarse\) \{ :host\(\[data-layer="tab"\]\[data-rest\]\) \.qc::after \{ content: ""; position: absolute; inset: (\S+) (\S+) (\S+) (\S+); \} \}/.exec(OVERLAY_CSS);
  assert.ok(m, "the rule");
  assert.equal(m![1], "0", "not further onto the post");
  assert.equal(m![3], "0", "not below the chip");
});

test("with the chip in use the host says so (the 2 px progress line is not drawn across it); without it nothing changes for the pill", () => {
  const o = overlay();
  const a = post();
  const id = nextId();
  o.render(id, a, { status: "pending" });
  assert.ok(host(a).hasAttribute("data-chip"));
  o.clear();
  const full = overlay({ prefs: { fullLine: true } });
  const b = post();
  const id2 = nextId();
  full.render(id2, b, { status: "pending" });
  assert.ok(!host(b).hasAttribute("data-chip") && !host(b).hasAttribute("data-rest"));
  assert.match(OVERLAY_CSS, /:host\(\[data-layer="tab"\]\[data-chip\]\) \.prog \{ display: none; \}/);
  full.clear();
});

test("R1 holds through hover, focus and a press: nothing is written to the post, no listener is put on it, nothing of ours is in it", async () => {
  const o = overlay({ minScore: 0.5 });
  const a = post();
  const id = nextId();
  let listeners = 0;
  const add = a.addEventListener.bind(a);
  (a as unknown as { addEventListener: unknown }).addEventListener = (...args: Parameters<typeof add>) => { listeners++; return add(...args); };
  // the post's parent is <body> here: the pill at the top (<fedo-top>, a fixed panel of ours) is the one child of ours it may get
  const sibsOf = (el: Element) => [...el.parentElement!.children].filter((x) => x.tagName !== "FEDO-TOP").length;
  const before = { inner: a.innerHTML, outer: pageHtml(a), kids: a.children.length, sibs: sibsOf(a) };
  o.render(id, a, { status: "done", result: { ...loud, itemId: id }, progress: { phase: "listening", coveredSec: 0, nextAt: Date.now() + 9000 } });
  fire(a.querySelector(".text")!, "pointerover", { pointerType: "mouse" });
  fire(host(a), "pointerover", { pointerType: "mouse" });
  await settle();
  focusOn(a, chip(a), "keyboard");
  click(chip(a));
  for (const tick of ticks) tick();
  assert.ok(!resting(a));
  assert.equal(a.innerHTML, before.inner);
  assert.equal(pageHtml(a), before.outer, "only data-fedo-* attributes differ");
  assert.deepEqual([...a.attributes].map((x) => x.name).filter((x) => x !== "data-fedo-id"), []);
  assert.equal(a.getAttribute("style"), null);
  assert.deepEqual([a.children.length, sibsOf(a)], [before.kids, before.sibs]);
  assert.equal(listeners, 0, "no listener on the post");
  assert.equal(host(a).parentElement!.tagName, "FEDO-LAYER");
  o.clear();
});

// ── B: the listening countdown ───────────────────────────────────────────────────────────
const vp = (p: Partial<VideoProgress>): VideoProgress => ({ phase: "listening", coveredSec: 0, ...p });

test("countdown wording: whole seconds to the next result, then an ellipsis; English and German", () => {
  const now = 1_000_000;
  assert.equal(nextShort("en", now + 12_000, now), "12s");
  assert.equal(nextShort("de", now + 12_000, now), "12 s");
  assert.equal(nextShort("en", now + 400, now), "1s", "rounded up: 1 until the moment itself");
  assert.equal(nextShort("en", now, now), "…");
  assert.equal(nextShort("en", now - 5000, now), "…", "due and not here yet");
  assert.equal(nextShort("en", undefined, now), "…", "older glue: no time known");
  assert.equal(nextShort("en", Number.NaN, now), "…");
  assert.equal(nextText("en", now + 12_000, now), "next result in 12s");
  assert.equal(nextText("de", now + 12_000, now), "nächstes Ergebnis in 12 s");
  assert.equal(nextText("en", now - 1, now), "next result…");
  assert.equal(nextText("de", now - 1, now), "nächstes Ergebnis…");
});

test("every video phase and every reason has a short form, in both languages (the resting chip draws all but “unavailable”)", () => {
  const now = 5_000;
  assert.equal(videoShort("en"), undefined);
  assert.deepEqual(videoShort("en", vp({ phase: "listening", nextAt: now + 8000 }), now), { icon: "ear", text: "8s", live: true });
  assert.deepEqual(videoShort("en", vp({ phase: "transcribing", nextAt: now + 3000 }), now), { icon: "ear", text: "3s", live: true });
  assert.deepEqual(videoShort("en", vp({ phase: "listening" }), now), { icon: "ear", text: "…", live: true });
  assert.deepEqual(videoShort("en", vp({ phase: "muted" }), now), { icon: "muted", text: "", live: false });
  assert.deepEqual(videoShort("en", vp({ phase: "done" }), now), { icon: "", text: "video heard", live: false });
  assert.deepEqual(videoShort("en", vp({ phase: "done", reason: "silent" }), now), { icon: "", text: "no speech", live: false });
  assert.deepEqual(videoShort("en", vp({ phase: "unavailable", reason: "local" }), now), { icon: "off", text: "needs Cloud mode", live: false });
  assert.deepEqual(videoShort("de", vp({ phase: "unavailable", reason: "limit" }), now), { icon: "off", text: "Tageslimit", live: false });
  assert.equal(videoShort("en", vp({ phase: "unavailable" }), now)!.text, "not in this browser", "no reason known = what older glue meant");
  assert.equal(videoShort("en", vp({ phase: "unavailable", reason: "new-reason" as never }), now)!.text, "not in this browser");
  const reasons: VideoUnavailableReason[] = ["browser", "protected", "silent", "local", "setup", "failed", "embedded", "limit"];
  for (const lang of LANGS) {
    for (const phase of ["listening", "transcribing", "done", "muted", "unavailable"] as const) {
      const v = videoShort(lang, vp({ phase }), now)!;
      assert.ok(v.icon || v.text.trim(), `${lang} ${phase}: something to see`);
    }
    for (const reason of reasons) {
      const v = videoShort(lang, vp({ phase: "unavailable", reason }), now)!;
      assert.ok(v.text.trim() && v.text.length <= 20, `${lang} ${reason}: two or three words`);
      assert.ok(videoNote(lang, vp({ phase: "unavailable", reason })).length > v.text.length, `${lang} ${reason}: shorter than the sentence`);
    }
  }
});

test("the chip of a video: the ear and the seconds while listening, the muted speaker, “video heard”; nothing at rest for a video Contra cannot hear, the name and the line carry the sentence", () => {
  const o = overlay();
  const a = post();
  const id = nextId();
  const show = (progress: VideoProgress, state: "pending" | "done" = "done", p: Partial<AnalysisResult> = {}) => {
    o.render(id, a, state === "pending" ? { status: "pending", progress } : { status: "done", result: base(id, p), progress });
    return chip(a);
  };
  let c = show(vp({ phase: "listening", nextAt: Date.now() + 8500 }), "pending");
  assert.equal(text(c.querySelector(".qe")), "👂");
  assert.equal(text(c.querySelector("[data-next-s]")), "9s");
  assert.ok(c.querySelector(".qd.busy"));
  assert.match(c.getAttribute("aria-label")!, /Listening to the video/);
  c = show(vp({ phase: "transcribing", coveredSec: 4, nextAt: Date.now() - 100 }), "done", { partial: true });
  assert.equal(text(c), "👂…", "due: the ear and an ellipsis until the result arrives");
  c = show(vp({ phase: "listening" }));
  assert.equal(text(c), "👂…", "no time from the glue: no invented number");
  c = show(vp({ phase: "muted" }));
  assert.equal(text(c), "🔇");
  assert.equal(c.querySelector("[data-next-s]"), null);
  assert.match(c.getAttribute("aria-label")!, /Unmute the video to analyze the speech/);
  // cannot hear this video, for every reason: no icon and no words at rest (not under every video in Local mode); the sentence is in
  // the accessible name and in the unfolded line, while the post is analysed and with the result
  const reasons: VideoUnavailableReason[] = ["browser", "protected", "silent", "local", "setup", "failed", "embedded", "limit"];
  for (const reason of reasons) {
    for (const state of ["pending", "done"] as const) {
      const p = vp({ phase: "unavailable", reason });
      c = show(p, state);
      const sentence = videoNote("en", p);
      assert.equal(c.querySelector(".qe"), null, `${reason} ${state}: no ear`);
      assert.equal(c.querySelector(".qw"), null, `${reason} ${state}: no reason word`);
      assert.ok(!text(c).includes(videoShort("en", p)!.text), `${reason} ${state}: the short reason is not on the chip`);
      assert.ok(c.getAttribute("aria-label")!.includes(sentence), `${reason} ${state}: the name says it`);
      assert.ok(text(tabRoot(a)!.querySelector(".view")).includes(sentence), `${reason} ${state}: the unfolded line says it`);
    }
  }
  assert.equal(text(show(vp({ phase: "unavailable", reason: "local" }))), "", "a clean post with a video Local mode cannot hear: the plain dot");
  c = show(vp({ phase: "done", coveredSec: 30, durationSec: 30 }));
  assert.equal(text(c), "video heard");
  // no duration known (or less covered than it): the listening closed before the end could be confirmed
  c = show(vp({ phase: "done", coveredSec: 30 }));
  assert.equal(text(c), "part heard");
  c = show(vp({ phase: "done", reason: "silent" }));
  assert.equal(text(c), "no speech");
  // next to a notice word the video keeps to its icon: ONE word on the chip
  c = show(vp({ phase: "muted" }), "done", { link: scam() });
  assert.deepEqual([...c.querySelectorAll(".qw")].map((w) => text(w)), ["Link?"]);
  assert.equal(text(c.querySelector(".qe")), "🔇");
  c = show(vp({ phase: "done", coveredSec: 30 }), "done", { link: scam() });
  assert.equal(text(c), "Link?", "“video heard” gives way to the notice word");
  c = show(vp({ phase: "unavailable", reason: "local" }), "done", { link: scam() });
  assert.equal(text(c), "Link?");
  assert.equal(c.querySelector(".qe"), null);
  c = show(vp({ phase: "listening", nextAt: Date.now() + 3000 }), "done", { link: scam(), partial: true });
  assert.equal(text(c), "Link?👂3s");
  o.clear();
});

test("the ticker counts the chip and the full line down once a second (text only, the same nodes), and shows the ellipsis at 0", () => {
  const realNow = Date.now;
  let now = 2_000_000;
  Date.now = () => now;
  try {
    const o = overlay();
    const a = post();
    const id = nextId();
    const state: OverlayState = { status: "done", result: base(id, { partial: true }), progress: vp({ phase: "transcribing", coveredSec: 4, durationSec: 60, nextAt: now + 3000, etaAt: now + 50_000 }) };
    o.render(id, a, state);
    const short = chip(a).querySelector("[data-next-s]")!;
    const long = tabRoot(a)!.querySelector(".view [data-next]")!;
    assert.equal(text(short), "3s");
    assert.equal(text(long), "next result in 3s");
    assert.ok(tabRoot(a)!.querySelector(".view")!.innerHTML.includes("Listening · 00:04 / 01:00"), "today's wording stays");
    assert.equal(text(tabRoot(a)!.querySelector(".view [data-eta]")), "full result in 50s", "the countdown to the full result stays as it is");
    const run = () => { for (const tick of ticks) tick(); };
    now += 1000; run();
    assert.equal(text(short), "2s");
    assert.equal(text(long), "next result in 2s");
    now += 2000; run();
    assert.equal(text(short), "…");
    assert.equal(text(long), "next result…");
    assert.equal(chip(a).querySelector("[data-next-s]"), short, "the same node: no re-render per second");
    // the result arrives with a new time: the countdown starts again
    o.render(id, a, { ...state, progress: { ...state.progress!, nextAt: now + 6000 } });
    assert.equal(text(chip(a).querySelector("[data-next-s]")), "6s");
    // done, muted, unavailable: no countdown anywhere, also when a stale time is still in the state
    for (const phase of ["done", "muted", "unavailable"] as const) {
      o.render(id, a, { status: "done", result: base(id), progress: vp({ phase, nextAt: now + 6000 }) });
      assert.equal(tabRoot(a)!.querySelector("[data-next-s], [data-next]"), null, phase);
    }
    // older glue: listening without a time shows the ear and no sentence about seconds
    o.render(id, a, { status: "pending", progress: vp({ phase: "listening" }) });
    assert.equal(text(chip(a)), "👂…");
    assert.equal(tabRoot(a)!.querySelector(".view [data-next]"), null);
    o.clear();
  } finally { Date.now = realNow; }
});

test("a new time after the countdown ran out shows at once, also when it gives the same seconds as the last draw", () => {
  const realNow = Date.now;
  let now = 3_000_000;
  Date.now = () => now;
  try {
    const o = overlay();
    const a = post();
    const id = nextId();
    const state = (nextAt: number): OverlayState => ({ status: "done", result: base(id, { partial: true }), progress: vp({ phase: "listening", nextAt }) });
    o.render(id, a, state(now + 3000));
    assert.equal(text(chip(a)), "👂3s");
    now += 3000;
    for (const tick of ticks) tick();
    assert.equal(text(chip(a)), "👂…");
    o.render(id, a, state(now + 3000));
    assert.equal(text(chip(a)), "👂3s", "not the ellipsis until the next tick");
    o.clear();
  } finally { Date.now = realNow; }
});

test("the fixed card counts down too (hud): the countdown stands next to the video note", () => {
  const o = overlay({ layout: "hud" });
  const a = post();
  const id = nextId();
  o.render(id, a, { status: "done", result: base(id, { partial: true }), progress: vp({ phase: "listening", nextAt: Date.now() + 5000 }) });
  const hud = document.querySelector("fedo-hud")!.shadowRoot!;
  assert.match(text(hud.querySelector("[data-who] [data-next]")), /^next result in [45]s$/);
  o.clear();
});

test("the video note is never lost in the full line: in front of the summary while it matters, and also for a post with too little text", () => {
  const o = overlay({ minScore: 0.5, prefs: { fullLine: true } });
  const a = post();
  const id = nextId();
  // a video post with three words: "not enough text" is about the text; the muted note must still be there (it was dropped)
  o.render(id, a, { status: "done", result: base(id, { coverage: "insufficient" }), progress: vp({ phase: "muted" }) });
  let bar = tabRoot(a)!.querySelector(".view > .bar")!;
  assert.ok(bar, "one pill");
  assert.equal(text(bar.querySelector(".vq .topic.vid")), "Unmute the video to analyze the speech");
  assert.equal(text(bar.querySelector(".strip")), "Not enough text to assess");
  // a loud result: the note of a muted / listening / unheard video leads, it is not in the wrapper a narrow tab hides
  for (const progress of [vp({ phase: "muted" }), vp({ phase: "listening", nextAt: Date.now() + 4000 }), vp({ phase: "unavailable", reason: "local" })]) {
    o.render(id, a, { status: "done", result: { ...loud, itemId: id }, progress });
    bar = tabRoot(a)!.querySelector(".view > .bar")!;
    const kids = [...bar.children];
    assert.ok(kids.indexOf(bar.querySelector(".vq")!) < kids.indexOf(bar.querySelector(".strip")!), `${progress.phase}: before the summary`);
    assert.equal(bar.querySelector(".low .vid"), null, `${progress.phase}: not a second time at the end`);
    assert.equal(bar.querySelectorAll(".vid").length, 1);
  }
  // a video that is done keeps its quiet place at the end
  o.render(id, a, { status: "done", result: { ...loud, itemId: id }, progress: vp({ phase: "done", coveredSec: 30 }) });
  bar = tabRoot(a)!.querySelector(".view > .bar")!;
  assert.equal(bar.querySelector(".vq"), null);
  // no duration known: how far it was heard, not “Whole video analyzed”
  assert.equal(text(bar.querySelector(".low .vid")), "Video heard up to 00:30");
  o.clear();
});

test("texts: the new strings exist in both languages and the popup has the switch", async () => {
  const { readFileSync } = await import("node:fs");
  const popup = readFileSync("ui/popup/popup.html", "utf8");
  assert.ok(popup.includes(`data-i18n="popup.fullLine">${t("en", "popup.fullLine")}<`));
  assert.ok(/<input id="fullLine" type="checkbox" aria-labelledby="l-fullLine"/.test(popup));
  assert.equal(t("en", "popup.fullLine"), "Always show the full result line");
  assert.equal(t("de", "popup.fullLine"), "Ergebniszeile immer ganz zeigen");
  assert.equal(t("en", "video.next", { s: 7 }), "next result in 7s");
  assert.equal(t("de", "video.next", { s: 7 }), "nächstes Ergebnis in 7 s");
});

// ── C: the chip names the strongest technique (2026-12-10, REST_NAMES_TECHNIQUE in ui/index.ts) ────────────────────────────
type Sig = AnalysisResult["signals"][number];
const S = (key: Sig["key"], score: number): Sig => ({ key, score });
/** four techniques, NOT in score order: the chip names the strongest, not the first listed */
const FOUR: Sig[] = [S("us_vs_them", 0.6), S("scapegoating", 0.9), S("fear_framing", 0.7), S("urgency_language", 0.55)];
/** The resting chip of one result in a fresh overlay, read out as strings (no node is handed to an assertion). */
function restOf(signals: Sig[], opts: Opts = {}, p: Partial<AnalysisResult> = {}, progress?: VideoProgress) {
  const o = overlay({ minScore: 0.5, ...opts });
  const a = post();
  const id = nextId();
  const result = base(id, { signals, ...p });
  const state: OverlayState = progress ? { status: "done", result, progress } : { status: "done", result };
  o.render(id, a, state);
  const c = chip(a);
  const out = {
    html: c.innerHTML, text: text(c), words: [...c.querySelectorAll(".qw")].map((w) => text(w)), counts: [...c.querySelectorAll("b.qn")].map((x) => text(x)),
    next: text(c.querySelector("[data-next-s]")), label: c.getAttribute("aria-label") ?? "", group: c.getAttribute("data-group") ?? "",
    parts: [...c.children].map((x) => x.className),
  };
  o.clear();
  return out;
}

test("names: one technique = its name and no number; the accessible name as before; English and German", () => {
  const en = restOf([S("scapegoating", 0.8)]);
  assert.equal(en.html, `<span class="qd on"></span><span class="qw">Scapegoating</span>`);
  assert.deepEqual([en.words, en.counts], [["Scapegoating"], []]);
  assert.match(en.label, /analyzed, signals: 1 \(Scapegoating\)/);
  const de = restOf([S("scapegoating", 0.8)], { lang: "de" });
  assert.equal(de.html, `<span class="qd on"></span><span class="qw">Sündenbock</span>`);
  assert.ok(de.label.includes("(Sündenbock)"));
  assert.equal(restOf([S("scapegoating", 0.8), S("fear_framing", 0.3)]).html, en.html, "a technique below the threshold is neither named nor counted");
});

test("names: four techniques = the strongest by name (not the first listed) and “+3”; English, German, colour-blind", () => {
  const en = restOf(FOUR);
  assert.equal(en.html, `<span class="qd on"></span><span class="qw">Scapegoating</span><b class="qn">+3</b>`);
  assert.equal(en.text, "Scapegoating+3");
  assert.equal(en.group, restOf([S("scapegoating", 0.8)]).group, "the dot keeps the strongest technique's group");
  assert.match(en.label, /analyzed, signals: 4 \(Scapegoating, Fear framing, Us vs\. them\)/, "the accessible name names up to three, as before");
  const de = restOf(FOUR, { lang: "de" });
  assert.equal(de.html, `<span class="qd on"></span><span class="qw">Sündenbock</span><b class="qn">+3</b>`);
  assert.ok(de.label.includes("(Sündenbock, Angst-Framing, Wir gegen die)"));
  const cb = restOf(FOUR, { theme: "dark-cb" });
  assert.deepEqual(cb.parts, ["glyph", "qw", "qn"], "the group's glyph instead of the dot, then the name and the number");
  assert.deepEqual([cb.words, cb.counts], [["Scapegoating"], ["+3"]]);
});

test("names: a notice word keeps today's form (the dot, the number, the notice as the ONE word); a kind of post without a word at rest does not", () => {
  const two = [S("fear_framing", 0.9), S("scapegoating", 0.8)];
  const fact = media({ label: "likely_ai", provider: "platform-label", aiScore: 1 });
  const hidden = { kind: "hidden", pattern: "personal_recommendation", evidence: "Use my code GLOW20", provider: "rules" } as const;
  const cases: [string, Partial<AnalysisResult>, Opts, string][] = [
    ["link pattern", { link: scam() }, {}, "Link?"],
    ["hidden advertising", { ad: hidden }, {}, "Ad?"],
    ["mass-produced pattern", { slop: notice() }, { prefs: { slopMode: "label" } }, "Pattern"],
    ["AI picture", { media: [fact] }, {}, "AI"],
    ["opinion", { postKind: { key: "opinion", confidence: 0.9 } as never }, {}, "Opinion"],
    ["Meinung", { postKind: { key: "opinion", confidence: 0.9 } as never }, { lang: "de" }, "Meinung"],
  ];
  for (const [name, p, opts, word] of cases) {
    assert.equal(restOf(two, opts, p).html, `<span class="qd on"></span><b class="qn">2</b><span class="qw">${word}</span>`, name);
  }
  // a claim, a question …: no word at rest (unmeasured rules), so the technique is the one word
  assert.deepEqual(restOf(two, {}, { postKind: { key: "claim", confidence: 0.9 } as never }).words, ["Fear framing"]);
});

test("names: a live result names what was found so far; next to the name a video keeps to its icon and countdown (ONE word)", () => {
  const live = restOf([S("conspiracy_framing", 0.8), S("sensationalism", 0.7)], {}, { partial: true }, { phase: "listening", coveredSec: 0, nextAt: Date.now() + 3000 });
  assert.deepEqual([live.words, live.counts, live.next], [["Conspiracy framing"], ["+1"], "3s"]);
  assert.deepEqual(live.parts, ["qd on", "qw", "qn", "qe", "qn"]);
  assert.match(live.label, /LIVE\. signals so far: 2 \(Conspiracy framing, Sensational language\)/);
  assert.equal(restOf([S("fear_framing", 0.8)], {}, {}, { phase: "done", coveredSec: 30 }).text, "Fear framing", "“video heard” gives way to the name");
  assert.equal(restOf([S("fear_framing", 0.8)], {}, {}, { phase: "muted", coveredSec: 0 }).text, "Fear framing🔇");
});

test("names: today's chip stays in calm mode, while analysing, on an error, for nothing found, a weak signal, too little text and a live result without findings", () => {
  const calm = restOf(FOUR, { calmMode: true }, { overall: { level: "medium", score: 0.6 } });
  assert.equal(calm.html, `<span class="qd on"></span><b class="qn">4</b>`, "calm mode: the number, as before");
  assert.equal(restOf(FOUR, { calmMode: true }, { overall: { level: "high", score: 0.9 } }).html, calm.html, "a dimmed post too");
  const quiet = [S("fear_framing", 0.1)];
  assert.equal(restOf(quiet).html, `<span class="qd"></span>`, "nothing found");
  assert.equal(restOf(quiet, {}, { weakSignal: { key: "fear_framing", score: 0.3, evidence: "wake up" } }).html, `<span class="qd none"></span>`, "a weak signal");
  assert.equal(restOf(quiet, {}, { coverage: "insufficient" }).html, `<span class="qd none"></span>`, "too little text");
  assert.equal(restOf(quiet, {}, { partial: true }).html, `<span class="qd busy"></span>`, "live, nothing found yet");
  const o = overlay({ minScore: 0.5 });
  const a = post();
  const id = nextId();
  o.render(id, a, { status: "pending" });
  assert.equal(chip(a).innerHTML, `<span class="qd busy"></span>`, "analysing");
  o.render(id, a, { status: "error", message: "x" });
  assert.equal(chip(a).innerHTML, `<span class="qd none"></span>`, "an error");
  o.clear();
});

test("names: a post covered by the reader's filter shows no chip and no technique; after Show the chip names it", () => {
  resetFilterMemory();
  const o = overlay({ minScore: 0.5, prefs: { filters: { politics: true } } });
  try {
    const a = post();
    const id = nextId();
    o.render(id, a, { status: "done", result: base(id, { signals: FOUR, filter: [{ key: "politics", provider: "rules" }] }) });
    assert.equal(a.hasAttribute("data-fedo-collapsed"), true, "covered");
    const c = tabRoot(a)?.querySelector("[data-rest-chip]");
    assert.equal(!c || c.hasAttribute("hidden"), true, "no chip");
    assert.equal((c?.innerHTML ?? "").includes("Scapegoating"), false, "no technique name");
    click(boxOf(a, "fedo-block")?.shadowRoot?.querySelector("[data-show]"));
    assert.equal(a.hasAttribute("data-fedo-collapsed"), false, "shown");
    assert.equal(chip(a).innerHTML, `<span class="qd on"></span><span class="qw">Scapegoating</span><b class="qn">+3</b>`);
  } finally { o.clear(); resetFilterMemory(); }
});

test("names: the chip never grows past its cap; a long name is cut with an ellipsis inside it while the dot and “+N” stay whole; a compact card gets the same chip under its 140 px cap", () => {
  const chipRule = rule(`:host([data-layer="tab"]) .qc`);
  assert.ok(TAB.restMax === 182 && TAB.restMaxCompact === 140 && TAB.rest === 14);
  assert.match(chipRule, new RegExp(`max-width:\\s*${TAB.restMax}px`));
  assert.match(chipRule, new RegExp(`height:\\s*${TAB.rest}px`), "the height as before");
  assert.match(chipRule, /font:\s*500 13px\/14px/, "the font size as before");
  assert.match(chipRule, /display:\s*flex/);
  assert.match(chipRule, /white-space:\s*nowrap/);
  assert.ok(OVERLAY_CSS.includes(`:host([data-layer="tab"][data-compact]) .qc { max-width: ${TAB.restMaxCompact}px; }`));
  // the name is the one part that shrinks; everything else on the chip keeps its size
  assert.match(rule(".qw"), /flex:\s*0 1 auto;\s*min-width:\s*0;\s*overflow:\s*hidden;\s*text-overflow:\s*ellipsis/);
  const fixed: Record<string, string> = { qd: ".qd", qn: ".qn", qe: ".qe", glyph: ".qc .glyph" };
  for (const sel of Object.values(fixed)) assert.match(rule(sel), /flex:\s*none/, `${sel} keeps its size`);
  const long = [["conspiracy_framing", "de", "Verschwörungs-Framing"], ["factual_claim", "de", "Behauptung ohne Quelle"], ["sensationalism", "en", "Sensational language"]] as const;
  for (const [key, lang, name] of long) {
    for (const theme of ["dark", "dark-cb"] as const) {
      const r = restOf([S(key, 0.9), S("us_vs_them", 0.6)], { lang, theme });
      assert.deepEqual([r.words, r.counts], [[name], ["+1"]], `${name}: the whole name is in the html, the style sheet cuts it`);
      for (const part of r.parts) {
        const cls = part.split(" ")[0]!;
        assert.ok(cls === "qw" || Object.hasOwn(fixed, cls), `${name} ${theme}: “${part}” is the name or keeps its size`);
      }
    }
  }
  // a compact card (narrower than 360 px): the same chip, only the style sheet's cap differs; the chip is in Contra's layer
  const htmls: string[] = [];
  for (const width of [300, 600]) {
    const o = overlay({ minScore: 0.5 });
    const a = post();
    (a as unknown as { getBoundingClientRect: unknown }).getBoundingClientRect = () => ({ top: 0, left: 0, width, height: 200 });
    const before = a.innerHTML;
    const id = nextId();
    o.render(id, a, { status: "done", result: base(id, { signals: FOUR }) });
    assert.equal(host(a).hasAttribute("data-compact"), width < 360, `${width}px`);
    assert.equal(host(a).parentElement!.tagName, "FEDO-LAYER", "the chip lives in Contra's layer, not in the post");
    assert.equal(a.innerHTML, before, "nothing in the post changes");
    htmls.push(chip(a).innerHTML);
    o.clear();
  }
  assert.equal(htmls[0], htmls[1], "compact is CSS only");
  assert.equal(htmls[0], `<span class="qd on"></span><span class="qw">Scapegoating</span><b class="qn">+3</b>`);
});

test("names: a compact card keeps the number while Contra listens to its video (next to the ear and the countdown the name would keep about five letters); muted, no video or a wide card: the name", () => {
  const listening: VideoProgress = { phase: "listening", coveredSec: 0, nextAt: Date.now() + 3000 };
  const chipAt = (width: number, progress?: VideoProgress) => {
    const o = overlay({ minScore: 0.5 });
    const a = post();
    (a as unknown as { getBoundingClientRect: unknown }).getBoundingClientRect = () => ({ top: 0, left: 0, width, height: 200 });
    const id = nextId();
    const live = progress?.phase === "listening" || progress?.phase === "transcribing";
    const result = base(id, { signals: FOUR, partial: live });
    o.render(id, a, progress ? { status: "done", result, progress } : { status: "done", result });
    const c = chip(a);
    const out = { compact: host(a).hasAttribute("data-compact"), words: [...c.querySelectorAll(".qw")].map((w) => text(w)), parts: [...c.children].map((x) => x.className), next: text(c.querySelector("[data-next-s]")) };
    o.clear();
    return out;
  };
  const narrow = chipAt(300, listening);
  assert.equal(narrow.compact, true);
  assert.deepEqual([narrow.parts, narrow.words, narrow.next], [["qd on", "qn", "qe", "qn"], [], "3s"], "the dot, the number, the ear, the countdown");
  assert.deepEqual(chipAt(300, { ...listening, phase: "transcribing" }).words, []);
  const wide = chipAt(600, listening);
  assert.deepEqual([wide.compact, wide.words, wide.parts], [false, ["Scapegoating"], ["qd on", "qw", "qn", "qe", "qn"]], "a wide card names it next to the ear");
  assert.deepEqual(chipAt(300, { phase: "muted", coveredSec: 0 }).words, ["Scapegoating"], "the muted speaker alone leaves room for the name");
  assert.deepEqual(chipAt(300).words, ["Scapegoating"], "no video: the name");
  // the pure rule behind it
  const done: OverlayState = { status: "done", result: base("x:1", { signals: FOUR }) };
  const heard: OverlayState = { ...done, progress: listening };
  assert.deepEqual([restNames(true, false, false, done), restNames(true, false, true, done), restNames(true, false, false, heard), restNames(true, false, true, heard)], [true, true, true, false]);
  assert.equal(restNames(true, true, false, done), false, "calm mode keeps the number");
});

test("names: the chip is left-to-right on every page (the layer hangs on <html>; `all: unset` keeps the page's direction), so a long name is cut at its end", () => {
  assert.match(rule(`:host([data-layer="tab"]) .qc`), /all:\s*unset;[^}]*direction:\s*ltr/);
});

test("names: the kill constant's path (REST_NAMES_TECHNIQUE false) is today's number byte for byte; the pill at the top keeps it", () => {
  // `shown` as restChip hands it over: strongest first. The constant is not flipped here: the value is handed over
  const shown = [S("scapegoating", 0.9), S("fear_framing", 0.7), S("us_vs_them", 0.6), S("urgency_language", 0.55)];
  assert.equal(restCount(shown, "en", false), `<b class="qn">4</b>`);
  assert.equal(restCount(shown.slice(0, 1), "de", false), `<b class="qn">1</b>`);
  assert.equal(restCount(shown, "en", true), `<span class="qw">Scapegoating</span><b class="qn">+3</b>`);
  assert.equal(restCount(shown, "de", true), `<span class="qw">Sündenbock</span><b class="qn">+3</b>`);
  assert.equal(restCount(shown.slice(0, 1), "en", true), `<span class="qw">Scapegoating</span>`, "one technique: no number");
  assert.equal(restCount(shown.slice(0, 2), "en", true), `<span class="qw">Scapegoating</span><b class="qn">+1</b>`);
  assert.equal(restCount([], "en", true), `<b class="qn">0</b>`, "nothing to name: never an empty word");
  // the call site hands the constant to `restNames`: off = names off, whatever else holds, so the tab's chip is the pill's html below
  const st: OverlayState = { status: "done", result: base("x:1", { signals: shown }) };
  const states: OverlayState[] = [st, { ...st, progress: { phase: "listening", coveredSec: 0, nextAt: Date.now() + 3000 } }, { status: "pending" }];
  for (const calm of [false, true]) for (const compact of [false, true]) for (const s of states) assert.equal(restNames(false, calm, compact, s), false, `off: calm ${calm}, compact ${compact}, ${s.status}`);
  // the pill at the top right shows the path with names off: the html the tab's chip had before 2026-12-10
  const o = overlay({ minScore: 0.5 });
  const a = post();
  const id = nextId();
  o.render(id, a, { status: "done", result: { ...loud, itemId: id } });
  const pill = document.querySelector("fedo-top")?.shadowRoot?.querySelector(".ls")?.innerHTML ?? "";
  assert.equal(pill, `<span class="qd on"></span><b class="qn">5</b>`, "as in the snapshot before 2026-12-10 (strip:x:1001)");
  assert.equal(chip(a).innerHTML, `<span class="qd on"></span><span class="qw">Fear framing</span><b class="qn">+4</b>`);
  o.clear();
});
