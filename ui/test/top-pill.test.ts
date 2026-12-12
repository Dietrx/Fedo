/**
 * The pill at the top right (ui/top-pill.ts) on its own, in a fake DOM (linkedom: no layout, no focus model): where it is made,
 * what it shows, that an unchanged update writes nothing, where the card under it goes, the press, destroy(), its CSS (no motion
 * loop), the one-time tip, the keyboard chord and the "is the reader typing" test.
 * Where it sits and when it hides (no layout engine here, so with pure functions, rects and stubs): chooseSpot, an X-like
 * corner built from rects, avoids, hideReason, refresh(), the page events that make it look again (real timers), the chord
 * through the window, destroy() and the overlay's chord.
 *   node --import tsx --test ui/test/top-pill.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { installDom } from "./dom-env";
import type { Look, Probe, Spot } from "../top-pill";
import type { AnalysisResult } from "@contracts";

const { window, document } = installDom();
const { avoids, chooseSpot, createTopPill, hideReason, isChord, probeBox, rectOf, tipHtml, typing, TOP, TOP_CARD_CSS, TOP_PILL_CSS } = await import("../top-pill");
const { t } = await import("../i18n");
const { esc } = await import("../html");

const fresh = () => { document.body.innerHTML = ""; };
const pillOf = (o: Partial<Parameters<typeof createTopPill>[0]> = {}) => createTopPill({ onPress() {}, ...o });
const button = (p: ReturnType<typeof createTopPill>) => p.root.querySelector<HTMLElement>("[data-pill]")!;
const view = { html: `<span class="qd on"></span><b class="qn">2</b>`, label: "Post by @handle. 2 techniques found", group: "rhetoric" };

test("createTopPill: a direct child of <body> with class ctop, at its start spot (top 64 / right 16); with `before` it sits right before that element", () => {
  fresh();
  const p = pillOf();
  assert.equal(p.host.tagName, "FEDO-TOP");
  assert.equal(p.host.parentElement, document.body, "a direct child of <body>");
  assert.equal(p.host.className, "ctop");
  assert.equal(p.host.style.top, `${TOP.start}px`);
  assert.equal(p.host.style.right, `${TOP.right}px`);
  assert.equal(p.host.dataset.spot, "top:64");
  assert.deepEqual(p.spot, { top: 64, right: 16 });
  // hidden until its first look: never a frame at the start spot, nor over a dialog or fullscreen that is already open
  assert.equal(p.hidden, "start");
  assert.equal(p.host.dataset.hide, "start");
  assert.equal(p.host.style.display, "none");
  assert.equal(button(p).tagName, "BUTTON", "a native button: Tab, Enter and Space work");
  assert.equal(button(p).getAttribute("aria-keyshortcuts"), "Alt+Shift+C");
  assert.equal(p.host.hasAttribute("aria-live"), false, "not a live region");
  p.destroy();

  fresh();
  const card = document.createElement("fedo-hud");
  document.body.appendChild(document.createElement("div"));
  document.body.appendChild(card);
  const q = pillOf({ before: card });
  assert.equal(card.previousElementSibling, q.host, "the pill is the card's previous sibling (Tab goes from the pill into the card)");
  assert.equal(q.host.parentElement, document.body);
  q.destroy();
  // `before` that is not in the document: appended to <body>
  fresh();
  const r = pillOf({ before: document.createElement("fedo-hud") });
  assert.equal(r.host.parentElement, document.body);
  r.destroy();
});

test("update: the view's html in .ls, its group, aria-expanded, the accessible name and the tooltip; an unchanged update writes nothing", () => {
  fresh();
  const p = pillOf();
  p.update({ view, pinned: false, lang: "en", theme: "dark" });
  const b = button(p);
  const slot = p.root.querySelector(".ls")!;
  assert.equal(slot.innerHTML, view.html);
  assert.equal(b.getAttribute("data-group"), "rhetoric");
  assert.equal(b.getAttribute("aria-expanded"), "false");
  const name = b.getAttribute("aria-label")!;
  assert.ok(name.includes(view.label) && name.includes(t("en", "top.pill.pin")), name);
  assert.equal(b.getAttribute("title"), t("en", "top.pill.title"));
  assert.equal(p.host.dataset.theme, "dark");
  // the same input again: nothing is written (a marker of ours in .ls survives)
  slot.appendChild(document.createElement("i"));
  p.update({ view: { ...view }, pinned: false, lang: "en", theme: "dark" });
  assert.ok(slot.querySelector("i"), "no write for an unchanged signature");
  // pinned: the card is open
  p.update({ view, pinned: true, lang: "en", theme: "dark" });
  assert.equal(slot.querySelector("i"), null, "a change writes again");
  assert.equal(b.getAttribute("aria-expanded"), "true");
  assert.equal(b.getAttribute("title"), t("en", "top.pill.unpin"));
  assert.ok(b.getAttribute("aria-label")!.endsWith(t("en", "top.pill.unpin")));
  // a view without a group: the attribute goes
  p.update({ view: { ...view, group: "" }, pinned: true, lang: "en", theme: "light" });
  assert.equal(b.hasAttribute("data-group"), false);
  assert.equal(p.host.dataset.theme, "light");
  // German
  p.update({ view, pinned: false, lang: "de", theme: "light" });
  assert.equal(b.getAttribute("title"), t("de", "top.pill.title"));
  assert.ok(b.getAttribute("aria-label")!.endsWith(t("de", "top.pill.pin")));
  p.destroy();
});

test("update without a view (no post yet): a hollow dot, and the name says Contra and what it does", () => {
  fresh();
  const p = pillOf();
  p.update({ view, pinned: false, lang: "en", theme: "dark" });
  p.update({ pinned: false, lang: "en", theme: "dark" });
  const b = button(p);
  assert.ok(p.root.querySelector(".ls .qd.none"), "a hollow dot");
  assert.equal(b.hasAttribute("data-group"), false);
  const name = b.getAttribute("aria-label")!;
  assert.ok(name.startsWith("Contra. ") && name.includes(t("en", "hud.idle")) && name.endsWith(t("en", "top.pill.pin")), name);
  p.destroy();
});

test("follow: the card sits right under the pill (pill top + 28 + 6) at the pill's right edge; under a bottom spot it sits above it", () => {
  fresh();
  const p = pillOf();
  const card = document.createElement("fedo-hud") as unknown as HTMLElement;
  document.body.appendChild(card);
  p.follow(card);
  assert.equal(card.style.top, `${parseInt(p.host.style.top, 10) + 28 + 6}px`);
  assert.equal(card.style.top, "98px");
  assert.equal(card.style.bottom, "auto");
  assert.equal(card.style.right, "16px");
  assert.equal(card.style.display, "none", "hidden with the pill until its first look");
  p.hidden = undefined;
  p.follow(card);
  assert.equal(card.style.display, "", "shown");
  p.spot = { bottom: 16, right: 16 };
  p.follow(card);
  assert.equal(card.style.bottom, "50px");
  assert.equal(card.style.top, "auto");
  // follow again: the card goes with the pill's spot; a hidden pill hides its card (refresh() itself: the placement tests below)
  p.spot = { top: 61, right: 16 };
  p.hidden = "modal";
  p.follow(card);
  assert.equal(card.style.top, "95px");
  assert.equal(card.style.display, "none");
  p.hidden = undefined;
  p.follow(card);
  assert.equal(card.style.display, "");
  // forgotten: refresh() (which moves the pill to top 12 on this empty page) touches it no more
  p.follow(undefined);
  p.refresh();
  assert.equal(p.host.dataset.spot, "top:12", "refresh moved the pill");
  assert.equal(card.style.top, "95px");
  p.destroy();
});

test("a press on the pill calls onPress; the press stays with us (it never reaches the page); destroy() takes the pill away", () => {
  fresh();
  let presses = 0, pageClicks = 0;
  const onPage = () => pageClicks++;
  document.addEventListener("click", onPage);
  const p = pillOf({ onPress: () => presses++ });
  button(p).dispatchEvent(new window.Event("click", { bubbles: true }));
  assert.equal(presses, 1);
  p.host.dispatchEvent(new window.Event("click", { bubbles: true }));
  assert.equal(pageClicks, 0, "our host keeps its presses to itself");
  document.removeEventListener("click", onPage);
  p.destroy();
  assert.equal(p.host.isConnected, false);
  assert.equal(document.querySelector("fedo-top"), null);
});

test("focus(): the keyboard to the pill's button, without scrolling the page", () => {
  fresh();
  const p = pillOf();
  const calls: unknown[] = [];
  (button(p) as unknown as { focus: (o?: unknown) => void }).focus = (o?: unknown) => { calls.push(o); };
  p.focus();
  assert.deepEqual(calls, [{ preventScroll: true }]);
  (button(p) as unknown as { focus: () => void }).focus = () => { throw new Error("no focus"); };
  assert.doesNotThrow(() => p.focus());
  p.destroy();
});

test("TOP_PILL_CSS: no endless animation, the busy dot stands still, the chevron turns once; a coloured dot per group; touch gets 36 px", () => {
  assert.ok(!TOP_PILL_CSS.includes("infinite"), "no endless animation");
  assert.ok(TOP_PILL_CSS.includes(".lp .qd.busy { animation: none"), "the analysing dot does not pulse in the pill");
  assert.match(TOP_PILL_CSS, /:host\(\.ctop\) \{ position: fixed; top: 64px; right: 16px; z-index: 2147483000; margin: 0; animation: none; display: block; \}/);
  assert.match(TOP_PILL_CSS, /\.lp\[aria-expanded="false"\] \.lc svg \{ transform: rotate\(180deg\); \}/);
  assert.match(TOP_PILL_CSS, /@media \(prefers-reduced-motion: reduce\) \{ \.lc svg \{ transition: none; \} \}/);
  assert.match(TOP_PILL_CSS, /@media \(pointer: coarse\) \{ \.lp \{ height: 36px; padding: 0 14px; \} \}/);
  for (const g of ["political", "rhetoric", "credibility", "synthetic", "other"]) {
    assert.ok(TOP_PILL_CSS.includes(`.lp[data-group="${g}"] .qd.on { background: var(--cat-${g}); }`), g);
    assert.ok(TOP_PILL_CSS.includes(`.lp[data-group="${g}"] .glyph { color: var(--cat-${g}-ink); }`), g);
  }
  assert.ok(TOP_CARD_CSS.includes(".hud .toptip {") && !TOP_CARD_CSS.includes("infinite"));
  assert.ok(TOP_CARD_CSS.includes(".hud .toptip .btn {") && !TOP_CARD_CSS.includes("infinite"));
  // the pill's style tag carries the overlay's tokens and its own rules
  fresh();
  const p = pillOf();
  const style = p.root.querySelector("style")!.textContent ?? "";
  assert.ok(style.includes(TOP_PILL_CSS) && style.includes("--radius-pill"));
  p.destroy();
});

test("the file itself: no interval, no endless animation, nothing that cancels a page event", () => {
  const src = readFileSync(new URL("../top-pill.ts", import.meta.url), "utf8");
  for (const word of ["setInterval", "infinite", "preventDefault"]) assert.ok(!src.includes(word), word);
});

test("tipHtml: the one-time line with its button, escaped, in the reader's language", () => {
  const de = tipHtml("de");
  assert.ok(de.includes("data-tip-ok"));
  assert.ok(de.includes(`<p>${esc(t("de", "top.tip"))}</p>`));
  assert.ok(de.includes(`>${esc(t("de", "top.tip.ok"))}</button>`));
  assert.ok(de.startsWith(`<div class="toptip" role="note">`));
  assert.ok(tipHtml("en").includes(esc(t("en", "top.tip"))));
});

test("isChord: Alt+Shift+C (by the key's place), not with Ctrl or Meta, not a held key, not another key", () => {
  const k = (p: Partial<KeyboardEvent>) => ({ altKey: false, shiftKey: false, ctrlKey: false, metaKey: false, repeat: false, code: "", key: "", ...p });
  assert.equal(isChord(k({ altKey: true, shiftKey: true, code: "KeyC" })), true);
  // a Mac gives "Ç" as the key for Alt+Shift+C: the place counts
  assert.equal(isChord(k({ altKey: true, shiftKey: true, code: "KeyC", key: "Ç" })), true);
  assert.equal(isChord(k({ altKey: true, shiftKey: true, key: "C" })), true, "no code (old browsers): the key");
  assert.equal(isChord(k({ altKey: true, shiftKey: true, code: "KeyC", ctrlKey: true })), false);
  assert.equal(isChord(k({ altKey: true, shiftKey: true, code: "KeyC", metaKey: true })), false);
  assert.equal(isChord(k({ altKey: true, shiftKey: true, code: "KeyC", repeat: true })), false);
  assert.equal(isChord(k({ altKey: true, shiftKey: true, code: "KeyD" })), false);
  assert.equal(isChord(k({ altKey: true, code: "KeyC" })), false);
  assert.equal(isChord(k({ shiftKey: true, code: "KeyC" })), false);
});

test("typing: true while the focus is in a field of the page (input, textarea, select, contenteditable), false on the page itself", () => {
  const doc = (activeElement: unknown) => ({ activeElement }) as unknown as Document;
  for (const tag of ["input", "textarea", "select"]) assert.equal(typing(doc(document.createElement(tag))), true, tag);
  assert.equal(typing(doc({ tagName: "DIV", isContentEditable: true })), true, "contenteditable");
  assert.equal(typing(doc(document.body)), false, "body");
  assert.equal(typing(doc(null)), false, "nothing focused");
  assert.equal(typing(doc({ tagName: "X-SEARCH", shadowRoot: { activeElement: { tagName: "INPUT" } } })), true, "a field inside a web component");
  assert.equal(typing({ get activeElement() { throw new Error("no focus model"); } } as unknown as Document), false, "a throw counts as not typing");
});

// ── where the pill sits, when it hides, the chord ───────────────────────────────────────────────

const VW = 1280, VH = 800, W = 140, H = 28;
const spotOf = (probe: Probe, current?: Spot) => chooseSpot({ vw: VW, vh: VH, w: W, h: H, current, probe });
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
/** a property of the page stubbed for one test (linkedom has no fullscreen, no elementsFromPoint, no window size, no focus) */
const stub = (o: object, key: string, value: unknown) => Object.defineProperty(o, key, typeof value === "function" ? { configurable: true, value } : { configurable: true, get: () => value });
const unstub = (o: object, key: string) => { delete (o as Record<string, unknown>)[key]; };
/** an element's box, as the browser would measure it */
const boxOf = (el: Element, r: { left?: number; top?: number; width: number; height: number }) => {
  const left = r.left ?? 0, top = r.top ?? 0;
  (el as unknown as { getBoundingClientRect: () => unknown }).getBoundingClientRect = () => ({ left, top, right: left + r.width, bottom: top + r.height, width: r.width, height: r.height, x: left, y: top });
};
const pageClick = () => document.body.dispatchEvent(new window.Event("click", { bubbles: true }));
const key = (p: Record<string, unknown>) => {
  const ev = new window.Event("keydown", { cancelable: true });
  for (const [k, v] of Object.entries(p)) Object.defineProperty(ev, k, { value: v });
  return ev;
};
const chord = () => key({ altKey: true, shiftKey: true, code: "KeyC", key: "C" });
/** a visible dialog of the page */
const modal = () => {
  const m = document.createElement("div");
  m.setAttribute("aria-modal", "true");
  boxOf(m, { width: 200, height: 200 });
  document.body.appendChild(m);
  return m;
};

test("rectOf: anchored at the right; a top spot is measured from the window's top, a bottom spot from its bottom", () => {
  assert.deepEqual(rectOf({ top: 12, right: 16 }, W, H, VW, VH), { left: 1124, top: 12, right: 1264, bottom: 40 });
  assert.deepEqual(rectOf({ bottom: 16, right: 16 }, W, H, VW, VH), { left: 1124, top: 756, right: 1264, bottom: 784 });
});

test("chooseSpot: free → top 12; below a search box down to 53 → top 61; the upper third taken → bottom 16; all taken → bottom 16 as a fallback; top 12 free → back up; top 12 taken → a free current spot stays", () => {
  assert.deepEqual(spotOf(() => undefined), { spot: { top: 12, right: 16 }, fallback: false }, "a free page");
  assert.deepEqual(spotOf((b) => (b.top < 53 ? 53 : undefined)), { spot: { top: 61, right: 16 }, fallback: false }, "below what is in the way, plus 8");
  assert.deepEqual(spotOf((b) => (b.top < VH / 3 ? Math.ceil(VH / 3) : undefined)), { spot: { bottom: 16, right: 16 }, fallback: false }, "never below a third of the window");
  assert.deepEqual(spotOf((b) => b.bottom + 1), { spot: { bottom: 16, right: 16 }, fallback: true }, "nowhere free");
  // what pushed the pill down is gone: it goes back up to top 12, from a lower spot and from the bottom
  assert.deepEqual(spotOf(() => undefined, { top: 61, right: 16 }), { spot: { top: 12, right: 16 }, fallback: false }, "back to the top");
  assert.deepEqual(spotOf(() => undefined, { bottom: 16, right: 16 }), { spot: { top: 12, right: 16 }, fallback: false }, "back from the bottom");
  // top 12 is taken: a current spot that is still free stays (no jumping between lower spots)
  const header = (b: { top: number }) => (b.top < 53 ? 53 : undefined);
  assert.deepEqual(spotOf(header, { top: 100, right: 16 }), { spot: { top: 100, right: 16 }, fallback: false }, "a free lower spot is kept");
  assert.deepEqual(spotOf((b) => (b.top < VH / 3 ? Math.ceil(VH / 3) : undefined), { bottom: 16, right: 16 }), { spot: { bottom: 16, right: 16 }, fallback: false }, "the bottom spot is kept while the top is taken");
  assert.deepEqual(spotOf((b) => (b.top === 61 ? 89 : undefined), { top: 61, right: 16 }), { spot: { top: 12, right: 16 }, fallback: false }, "a taken current spot: from the top again");
  assert.deepEqual(spotOf((b) => (b.top < 100 ? 53 : undefined), { top: 61, right: 16 }), { spot: { bottom: 16, right: 16 }, fallback: false }, "top and the current spot taken: the walk down, then the bottom");
  // at most TOP.tries spots from the top: a staircase that always ends at the box's own bottom edge
  const tried: number[] = [];
  const stairs = spotOf((b) => { if (b.top < VH / 3) { tried.push(b.top); return b.bottom; } return undefined; });
  assert.deepEqual(tried, [12, 48, 84, 120]);
  assert.equal(TOP.tries, 4);
  assert.deepEqual(stairs, { spot: { bottom: 16, right: 16 }, fallback: false });
  // no progress (what is in the way ends above the spot): it stops going down at once
  const none: number[] = [];
  assert.deepEqual(spotOf((b) => { if (b.top < VH / 3) { none.push(b.top); return 0; } return undefined; }), { spot: { bottom: 16, right: 16 }, fallback: false });
  assert.deepEqual(none, [12]);
  // a probe that answers nonsense does not loop
  assert.deepEqual(spotOf((b) => (b.top < VH / 3 ? Number.NaN : undefined)), { spot: { bottom: 16, right: 16 }, fallback: false });
});

test("an X-like corner built from rects: a search form 0..53 (sticky) with its field, trend links 60..900 in a tall fixed column → top 61; the links do not push it further", () => {
  fresh();
  type R = { left: number; top: number; right: number; bottom: number };
  const rects = new Map<Element, R>();
  const pos = new Map<Element, string>();
  const el = (tag: string, parent: Element, r: R, attrs: Record<string, string> = {}, position = "static") => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    parent.appendChild(e);
    rects.set(e, r);
    pos.set(e, position);
    boxOf(e, { left: r.left, top: r.top, width: r.right - r.left, height: r.bottom - r.top });
    return e;
  };
  const col = el("div", document.body, { left: VW - 360, top: 0, right: VW, bottom: 900 }, {}, "fixed");
  const form = el("form", col, { left: VW - 360, top: 0, right: VW, bottom: 53 }, { role: "search" }, "sticky");
  el("input", form, { left: VW - 354, top: 6, right: VW - 24, bottom: 46 });
  for (const [top, bottom] of [[60, 340], [340, 620], [620, 900]] as const) el("a", col, { left: VW - 360, top, right: VW, bottom }, { href: "#" });
  // our own pill lies over the corner: it is skipped
  const own = el("fedo-top", document.body, { left: VW - 200, top: 0, right: VW, bottom: 120 });
  const depth = (e: Element) => { let n = 0; for (let p = e.parentElement; p; p = p.parentElement) n++; return n; };
  const doc = {
    elementsFromPoint: (x: number, y: number) => [...rects]
      .filter(([, r]) => x >= r.left && x < r.right && y >= r.top && y < r.bottom)
      .map(([e]) => e)
      .sort((a, b) => (a === own ? -1 : b === own ? 1 : depth(b) - depth(a))),
  } as unknown as Document;
  const look: Look = { position: (e) => pos.get(e) ?? "static", height: (e) => { const r = rects.get(e); return r ? r.bottom - r.top : 0; } };
  const probe: Probe = (b) => probeBox(doc, b, look);
  assert.deepEqual(chooseSpot({ vw: VW, vh: VH, w: W, h: H, probe }), { spot: { top: 61, right: 16 }, fallback: false });
  // at top 12: the field (left corners, centre) ends at 46, the search form (right corners) at 53: the lowest edge counts
  assert.equal(probe(rectOf({ top: 12, right: 16 }, W, H, VW, VH)), 53);
  assert.equal(probe(rectOf({ top: 61, right: 16 }, W, H, VW, VH)), undefined, "trend links in a tall column are not in the way");
  assert.equal(probe(rectOf({ top: 400, right: 16 }, W, H, VW, VH)), undefined);
  // the same links in a fixed bar up to 160 px high are the bar's controls: in the way (down to the link's bottom edge)
  rects.set(col, { left: VW - 360, top: 0, right: VW, bottom: 120 });
  assert.equal(probe(rectOf({ top: 61, right: 16 }, W, H, VW, VH)), 340);
  rects.set(col, { left: VW - 360, top: 0, right: VW, bottom: 900 });
  // a browser without elementsFromPoint: everything is free
  assert.equal(probeBox({} as Document, rectOf({ top: 12, right: 16 }, W, H, VW, VH), look), undefined);
});

test("avoids: fields, controls in the page's header/nav/dialog and in fixed or sticky bars up to 160 px are kept free; content links (also in a tall column) are not", () => {
  fresh();
  const pos = new Map<Element, string>(), high = new Map<Element, number>();
  const look: Look = { position: (e) => pos.get(e) ?? "static", height: (e) => high.get(e) ?? 0 };
  const make = (html: string) => { const d = document.createElement("div"); d.innerHTML = html; document.body.appendChild(d); return d; };
  const input = make(`<input>`).querySelector("input")!;
  assert.equal(avoids(input, look), input, "an <input>");
  const form = make(`<form role="search"><span>Search</span></form>`).querySelector("form")!;
  assert.equal(avoids(form.querySelector("span")!, look), form, "inside <form role=search>: the form");
  const header = make(`<header><button><span>Sign in</span></button></header>`);
  assert.equal(avoids(header.querySelector("span")!, look), header.querySelector("button"), "a button inside <header>");
  const sticky = make(`<a href="#">Home</a>`);
  pos.set(sticky, "sticky"); high.set(sticky, 53);
  assert.equal(avoids(sticky.querySelector("a")!, look), sticky.querySelector("a"), "a link in a sticky bar 53 px high");
  const column = make(`<a href="#">Trend</a>`);
  pos.set(column, "fixed"); high.set(column, 900);
  assert.equal(avoids(column.querySelector("a")!, look), undefined, "a link in a fixed column 900 px high");
  const content = make(`<p>Read <a href="#">more</a></p>`);
  assert.equal(avoids(content.querySelector("a")!, look), undefined, "a link in the content");
  const quiet = make(`<div>Trending now</div>`);
  pos.set(quiet, "sticky"); high.set(quiet, 40);
  assert.equal(avoids(quiet.querySelector("div")!, look), undefined, "text in a sticky bar, no control");
  const dialog = make(`<div role="dialog"><a href="#">Close</a></div>`);
  assert.equal(avoids(dialog.querySelector("a")!, look), dialog.querySelector("a"), "a link inside [role=dialog]");
  // more of the same rules
  assert.equal(avoids(make(`<input type="hidden">`).querySelector("input")!, look), undefined, "a hidden input is no field");
  const edit = make(`<div contenteditable="true"><b>x</b></div>`);
  assert.equal(avoids(edit.querySelector("b")!, look), edit.querySelector("[contenteditable]"), "contenteditable");
  const tabs = make(`<div role="tablist"><span role="tab">For you</span></div>`);
  assert.equal(avoids(tabs.querySelector("span")!, look), tabs.querySelector("[role=tab]"), "a tab in a tab list");
  const edge = make(`<a href="#">Bar</a>`);
  pos.set(edge, "fixed"); high.set(edge, 160);
  assert.equal(avoids(edge.querySelector("a")!, look), edge.querySelector("a"), "160 px still counts as a bar");
  high.set(edge, 161);
  assert.equal(avoids(edge.querySelector("a")!, look), undefined, "161 px is a column");
  const bad: Look = { position() { throw new Error("no layout"); }, height: () => 0 };
  assert.equal(avoids(sticky.querySelector("a")!, bad), undefined, "a throw: not in the way");
});

test("hideReason: fullscreen; a window under 500 px; a visible dialog of the page (not ours); a fixed layer over the centre and most of the window", () => {
  fresh();
  const look: Look = { position: () => "static", height: () => 0 };
  const win = (w: number, h = VH) => ({ innerWidth: w, innerHeight: h }) as unknown as Window;
  assert.equal(hideReason(document, win(VW), look), undefined, "a plain page");
  stub(document, "fullscreenElement", document.body);
  assert.equal(hideReason(document, win(VW), look), "fullscreen");
  unstub(document, "fullscreenElement");
  stub(document, "webkitFullscreenElement", document.body);
  assert.equal(hideReason(document, win(VW), look), "fullscreen", "the old webkit name");
  unstub(document, "webkitFullscreenElement");
  assert.equal(hideReason(document, win(480), look), "narrow");
  assert.equal(hideReason(document, win(500), look), undefined, "500 px is wide enough");
  assert.equal(hideReason(document, win(0), look), undefined, "no width known: not narrow");
  // a dialog of the page
  const m = modal();
  assert.equal(hideReason(document, win(VW), look), "modal", "aria-modal, 200×200");
  boxOf(m, { width: 0, height: 0 });
  assert.equal(hideReason(document, win(VW), look), undefined, "0×0: not shown");
  (m as unknown as { getBoundingClientRect: () => unknown }).getBoundingClientRect = () => { throw new Error("no layout"); };
  assert.equal(hideReason(document, win(VW), look), "modal", "a box that cannot be measured counts as visible");
  m.remove();
  const own = document.createElement("fedo-x");
  own.setAttribute("aria-modal", "true");
  boxOf(own, { width: 200, height: 200 });
  document.body.appendChild(own);
  assert.equal(hideReason(document, win(VW), look), undefined, "our own (FEDO-*) never hides the pill");
  own.remove();
  const dlg = document.createElement("dialog");
  dlg.setAttribute("open", "");
  boxOf(dlg, { width: 300, height: 200 });
  document.body.appendChild(dlg);
  assert.equal(hideReason(document, win(VW), look), "modal", "an open <dialog>");
  dlg.removeAttribute("open");
  assert.equal(hideReason(document, win(VW), look), undefined, "a closed <dialog>");
  dlg.remove();
  // a fixed layer at the window's centre
  const layer = document.createElement("div");
  const inner = document.createElement("div");
  layer.appendChild(inner);
  document.body.appendChild(layer);
  boxOf(layer, { width: 1000, height: 800 });
  const fixedLook: Look = { position: (e) => (e === layer ? "fixed" : "static"), height: () => 0 };
  const asked: number[][] = [];
  const ownHost = document.createElement("fedo-hud");
  stub(document, "elementsFromPoint", (x: number, y: number) => { asked.push([x, y]); return [ownHost, inner, layer, document.body]; });
  try {
    assert.equal(hideReason(document, win(1000, 800), fixedLook), "cover", "a fixed 1000×800 layer in a 1000×800 window");
    assert.deepEqual(asked[0], [500, 400], "asked at the window's centre");
    boxOf(layer, { width: 300, height: 800 });
    assert.equal(hideReason(document, win(1000, 800), fixedLook), undefined, "a fixed 300×800 column");
    boxOf(layer, { width: 1000, height: 480 });
    assert.equal(hideReason(document, win(1000, 800), fixedLook), "cover", "60 % of the window");
    boxOf(layer, { width: 1000, height: 800 });
    assert.equal(hideReason(document, win(1000, 800), look), undefined, "the same box, not fixed");
  } finally { unstub(document, "elementsFromPoint"); }
  layer.remove();
});

test("refresh: fullscreen hides the pill (data-hide says why) and the card under it; out of fullscreen both are back and the pill takes its spot", () => {
  fresh();
  const p = pillOf();
  const card = document.createElement("fedo-hud") as unknown as HTMLElement;
  document.body.appendChild(card);
  p.follow(card);
  stub(document, "fullscreenElement", document.body);
  try {
    p.refresh();
    assert.equal(p.hidden, "fullscreen");
    assert.equal(p.host.style.display, "none");
    assert.equal(p.host.dataset.hide, "fullscreen");
    assert.equal(card.style.display, "none", "the card hides with the pill");
    assert.equal(p.host.dataset.spot, "top:64", "a hidden pill does not look for a spot");
  } finally { unstub(document, "fullscreenElement"); }
  p.refresh();
  assert.equal(p.hidden, undefined);
  assert.equal(p.host.style.display, "");
  assert.equal(p.host.dataset.hide, "");
  assert.equal(card.style.display, "");
  // nothing in the way here: the first look starts at the top
  assert.equal(p.host.dataset.spot, "top:12");
  assert.equal(p.host.style.top, "12px");
  assert.equal(card.style.top, "46px", "the card follows: 12 + 28 + 6");
  p.destroy();
});

test("refresh places the pill: top 12 on a free page; below a field that appears there (top 61); back to 12 when it goes; the upper third taken → bottom right; nowhere free → hidden (never on the page's controls), said once, back when a place is free", () => {
  fresh();
  stub(window, "innerWidth", VW);
  stub(window, "innerHeight", VH);
  const logs: string[] = [];
  const debug = console.debug;
  console.debug = (...a: unknown[]) => { logs.push(a.join(" ")); };
  const p = pillOf();
  try {
    const card = document.createElement("fedo-hud") as unknown as HTMLElement;
    document.body.appendChild(card);
    p.follow(card);
    p.refresh();
    assert.equal(p.host.dataset.spot, "top:12");
    assert.deepEqual(p.spot, { top: 12, right: 16 });
    assert.equal(p.host.style.bottom, "auto");
    assert.equal(p.host.style.right, "16px");
    // a search field appears in the top right corner, down to y 53 (our own pill, first under the pointer, is skipped)
    const field = document.createElement("input");
    document.body.appendChild(field);
    boxOf(field, { left: VW - 360, top: 0, width: 360, height: 53 });
    stub(document, "elementsFromPoint", (_x: number, y: number) => (y < 53 ? [p.host, field, document.body] : [p.host, document.body]));
    p.refresh();
    assert.equal(p.host.dataset.spot, "top:61");
    assert.equal(p.host.style.top, "61px");
    assert.equal(card.style.top, "95px", "the card goes with it");
    // the field goes away: the pill goes back up to 12, its card with it
    stub(document, "elementsFromPoint", () => [document.body]);
    p.refresh();
    assert.equal(p.host.dataset.spot, "top:12");
    assert.equal(p.host.style.top, "12px");
    assert.equal(card.style.top, "46px");
    // the field fills the upper third: bottom right, the card above it
    stub(document, "elementsFromPoint", (_x: number, y: number) => (y < VH / 3 ? [field] : [document.body]));
    p.refresh();
    assert.equal(p.host.dataset.spot, "bottom:16");
    assert.equal(p.host.style.bottom, "16px");
    assert.equal(p.host.style.top, "auto");
    assert.equal(card.style.bottom, "50px", "the card sits above a bottom pill");
    assert.equal(card.style.top, "auto");
    assert.equal(p.hidden, undefined);
    assert.deepEqual(logs, [], "a free place: nothing to say");
    // a field everywhere: no free place. Hidden with its card (it never lies on the page's fields or controls), said once
    stub(document, "elementsFromPoint", () => [field]);
    p.refresh();
    p.refresh();
    assert.equal(p.hidden, "nofree");
    assert.equal(p.host.dataset.hide, "nofree");
    assert.equal(p.host.style.display, "none");
    assert.equal(card.style.display, "none", "the card hides with the pill");
    assert.equal(p.host.dataset.spot, "bottom:16", "the spot is left as it was");
    assert.deepEqual(logs, ["[fedo:ui] top pill: no free place, hidden until the next look"]);
    // the page frees the corner: the next look shows it again, at the top
    stub(document, "elementsFromPoint", () => [document.body]);
    p.refresh();
    assert.equal(p.hidden, undefined);
    assert.equal(p.host.dataset.hide, "");
    assert.equal(p.host.style.display, "");
    assert.equal(card.style.display, "");
    assert.equal(p.host.dataset.spot, "top:12");
    assert.equal(card.style.top, "46px");
    // a window under 500 px: hidden, with its card
    stub(window, "innerWidth", 480);
    p.refresh();
    assert.equal(p.host.dataset.hide, "narrow");
    assert.equal(card.style.display, "none");
  } finally {
    console.debug = debug;
    unstub(document, "elementsFromPoint");
    unstub(window, "innerWidth");
    unstub(window, "innerHeight");
    p.destroy();
  }
});

test("events: the first look one task after creation; a click looks after 250 ms (a dialog opened by it hides the pill) and again after the next click", async () => {
  fresh();
  const p = pillOf();
  assert.equal(p.host.dataset.spot, "top:64", "the start spot until the first look");
  await tick(10);
  assert.equal(p.host.dataset.spot, "top:12", "the first look");
  assert.equal(p.host.dataset.hide, "");
  pageClick();
  const m = modal();
  assert.equal(p.hidden, undefined, "not at once");
  await tick(300);
  assert.equal(p.hidden, "modal");
  assert.equal(p.host.dataset.hide, "modal");
  assert.equal(p.host.style.display, "none");
  m.remove();
  pageClick();
  await tick(300);
  assert.equal(p.hidden, undefined, "shown again");
  assert.equal(p.host.style.display, "");
  p.destroy();
});

test("events: a click looks once more after 900 ms (a layer that opens late)", async () => {
  fresh();
  const p = pillOf();
  await tick(10);
  pageClick();
  await tick(300);
  assert.equal(p.hidden, undefined, "the 250 ms look found nothing");
  const m = modal();
  await tick(700);
  assert.equal(p.hidden, "modal", "the 900 ms look");
  m.remove();
  p.destroy();
});

test("events: fullscreenchange looks at once; a resize after 200 ms; a scroll 400 ms after the last scroll event; Enter, Escape and Space after 250 ms (other keys not); the back button after 250 ms", async () => {
  fresh();
  const p = pillOf();
  await tick(10);
  const fsOn = () => stub(document, "fullscreenElement", document.body);
  const fsOff = () => unstub(document, "fullscreenElement");
  try {
    fsOn();
    document.dispatchEvent(new window.Event("fullscreenchange"));
    assert.equal(p.hidden, "fullscreen", "at once");
    fsOff();
    document.dispatchEvent(new window.Event("webkitfullscreenchange"));
    assert.equal(p.hidden, undefined, "the webkit event too");
    // resize
    fsOn();
    window.dispatchEvent(new window.Event("resize"));
    await tick(100);
    assert.equal(p.hidden, undefined, "not before 200 ms");
    await tick(200);
    assert.equal(p.hidden, "fullscreen", "after the resize");
    fsOff();
    // scroll: 400 ms after the LAST scroll event
    document.dispatchEvent(new window.Event("scroll"));
    await tick(250);
    document.dispatchEvent(new window.Event("scroll"));
    await tick(250);
    assert.equal(p.hidden, "fullscreen", "still scrolling: no look yet");
    await tick(250);
    assert.equal(p.hidden, undefined, "the scroll has settled");
    // keys
    fsOn();
    window.dispatchEvent(key({ key: "a", code: "KeyA" }));
    await tick(300);
    assert.equal(p.hidden, undefined, "another key: no look");
    window.dispatchEvent(key({ key: "Enter", code: "Enter" }));
    await tick(300);
    assert.equal(p.hidden, "fullscreen", "Enter");
    fsOff();
    window.dispatchEvent(key({ key: "Escape", code: "Escape" }));
    await tick(300);
    assert.equal(p.hidden, undefined, "Escape");
    fsOn();
    window.dispatchEvent(key({ key: " ", code: "Space" }));
    await tick(300);
    assert.equal(p.hidden, "fullscreen", "Space");
    fsOff();
    window.dispatchEvent(new window.Event("popstate"));
    await tick(300);
    assert.equal(p.hidden, undefined, "the back button");
  } finally {
    fsOff();
    p.destroy();
  }
});

test("the chord: Alt+Shift+C on the window calls onChord once, and the page still gets the key, uncancelled; not while the reader types in a field; no interval is ever started", () => {
  fresh();
  const real = globalThis.setInterval;
  let intervals = 0;
  globalThis.setInterval = ((..._a: unknown[]) => { intervals++; return 0; }) as unknown as typeof setInterval;
  let chords = 0;
  let p: ReturnType<typeof createTopPill>;
  try { p = pillOf({ onChord: () => chords++ }); } finally { globalThis.setInterval = real; }
  assert.equal(intervals, 0, "createTopPill starts no interval");
  let pageKeys = 0;
  const onPage = () => { pageKeys++; };
  window.addEventListener("keydown", onPage);
  try {
    const ev = chord();
    window.dispatchEvent(ev);
    assert.equal(chords, 1);
    assert.equal(ev.defaultPrevented, false, "never cancelled");
    assert.equal(pageKeys, 1, "the page's own listener still gets it");
    // the reader types in a field of the page: the chord is theirs
    const input = document.createElement("input");
    document.body.appendChild(input);
    stub(document, "activeElement", input);
    window.dispatchEvent(chord());
    unstub(document, "activeElement");
    assert.equal(chords, 1, "not while typing");
    window.dispatchEvent(key({ altKey: true, shiftKey: true, code: "KeyD", key: "D" }));
    window.dispatchEvent(key({ altKey: true, shiftKey: true, ctrlKey: true, code: "KeyC", key: "C" }));
    assert.equal(chords, 1, "another key, or with Ctrl: nothing");
  } finally {
    window.removeEventListener("keydown", onPage);
    p.destroy();
  }
});

test("destroy(): every listener and every timer goes; a click and the chord afterwards call nothing and throw nothing", async () => {
  fresh();
  let chords = 0;
  const p = pillOf({ onChord: () => chords++ });
  p.destroy();
  // put the host back by hand, so a look that still ran would show on it
  document.body.appendChild(p.host);
  await tick(10);
  assert.equal(p.host.dataset.spot, "top:64", "the first look was cancelled");
  stub(document, "fullscreenElement", document.body);
  try {
    assert.doesNotThrow(() => {
      pageClick();
      window.dispatchEvent(chord());
      window.dispatchEvent(new window.Event("resize"));
      document.dispatchEvent(new window.Event("fullscreenchange"));
    });
    await tick(300);
    assert.equal(chords, 0, "no chord");
    assert.equal(p.hidden, "start", "no look");
    assert.equal(p.host.dataset.hide, "start");
  } finally {
    unstub(document, "fullscreenElement");
    p.host.remove();
  }
});

test("a pill the page took away looks at nothing (its overlay makes a new one on the next render)", () => {
  fresh();
  const p = pillOf();
  p.host.remove();
  stub(document, "fullscreenElement", document.body);
  try { assert.doesNotThrow(() => p.refresh()); } finally { unstub(document, "fullscreenElement"); }
  assert.equal(p.hidden, "start", "no look");
  assert.equal(p.host.dataset.spot, "top:64");
  p.destroy();
});

test("through the overlay: Alt+Shift+C puts the keyboard on the pill (no scroll) and pins the card under it; a second chord keeps it pinned", async () => {
  fresh();
  const g = globalThis as Record<string, unknown>;
  g.CSS ??= { escape: (s: string) => s.replace(/["\\]/g, "\\$&") };
  const { createOverlay } = await import("../index");
  const a = document.createElement("article");
  a.innerHTML = `<div class="author">Name <span class="handle">@handle</span></div><div class="text">They are destroying our country, wake up.</div>`;
  document.body.appendChild(a);
  const o = createOverlay({ layout: "strip", theme: "dark", stats: false, lang: "en" });
  const result: AnalysisResult = { itemId: "x:9901", source: "local", latencyMs: 7, overall: { level: "none", score: 0 }, signals: [{ key: "fear_framing", score: 0.1 }] };
  o.render("x:9901", a as unknown as HTMLElement, { status: "done", result });
  const host = document.querySelector("fedo-top") as HTMLElement;
  assert.ok(host, "the pill");
  const btn = host.shadowRoot!.querySelector<HTMLElement>("[data-pill]")!;
  const focused: unknown[] = [];
  (btn as unknown as { focus: (x?: unknown) => void }).focus = (x?: unknown) => { focused.push(x); };
  assert.equal(document.querySelector("fedo-hud"), null, "no card yet");
  // before the pill's first look (one task after it was made) it is hidden, and the chord does nothing
  window.dispatchEvent(chord());
  assert.equal(document.querySelector("fedo-hud"), null, "no card while the pill is hidden");
  assert.deepEqual(focused, [], "no focus on a hidden pill");
  await tick(10);
  assert.equal(host.dataset.hide, "", "shown after its first look");
  window.dispatchEvent(chord());
  const hud = document.querySelector("fedo-hud") as HTMLElement | null;
  assert.ok(hud, "the card is pinned");
  assert.equal(host.nextElementSibling, hud, "right under the pill");
  assert.equal(btn.getAttribute("aria-expanded"), "true");
  assert.deepEqual(focused, [{ preventScroll: true }], "the keyboard is on the pill, without scrolling");
  window.dispatchEvent(chord());
  assert.ok(document.querySelector("fedo-hud"), "a second chord does not unpin");
  assert.equal(btn.getAttribute("aria-expanded"), "true");
  o.clear();
  assert.equal(document.querySelector("fedo-top"), null);
});
