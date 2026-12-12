/**
 * The pill at the top and the Contra card pinned under it, through createOverlay() in a fake DOM (linkedom: no layout, no
 * IntersectionObserver unless a test stubs one, so the first rendered post is the post in view): one pill in the default strip,
 * what it shows, the press that pins the card right under it, the card's re-render rule, its place after a re-creation, the ×,
 * Esc, the stored choices (UiPrefs.topPinned / topTipSeen, an old saved "hud"), forced "hud", whole pages ("Page"), the
 * observer's preference for a whole page, and the listening countdown in the pill.
 *   node --import tsx --test ui/test/top-card.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { FIXTURE_RESULTS, type AnalysisResult } from "@contracts";
import { installDom, tabRoot } from "./dom-env";

const { window, document } = installDom();
const g = globalThis as Record<string, unknown>;
g.CSS = { escape: (s: string) => s.replace(/["\\]/g, "\\$&") };
/** the overlay's 1 s ticker, run by hand */
const ticks: (() => void)[] = [];
g.setInterval = ((fn: () => void) => { ticks.push(fn); return ticks.length; }) as unknown as typeof setInterval;
const { createOverlay } = await import("../index");
const { t } = await import("../i18n");
const { loadPrefs, savePrefs } = await import("../prefs");

// ── helpers (as in contra-overlay.test.ts) ──────────────────────────────────────────────────
type Layout = "strip" | "hud" | "buddy" | "focus";
const loud = FIXTURE_RESULTS.find((r) => r.itemId === "x:1001")!;
let n = 0;
const nextId = (platform = "x") => `${platform}:${9600 + ++n}`;
const base = (id: string, p: Partial<AnalysisResult> = {}): AnalysisResult => ({ itemId: id, source: "local", latencyMs: 7, overall: { level: "none", score: 0 }, signals: [{ key: "fear_framing", score: 0.1 }], ...p });
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
function click(el: Element | null | undefined, trusted = true) {
  assert.ok(el, "element exists");
  const ev = new window.Event("click", { bubbles: true });
  if (trusted) Object.defineProperty(ev, "isTrusted", { value: true });
  el!.dispatchEvent(ev);
}
const AUTHOR = `<div class="author">Name <span class="handle">@handle</span></div><div class="text">They are destroying our country, wake up.</div>`;
function post(tag = "article", html = AUTHOR) {
  document.body.innerHTML = "";
  const a = document.createElement(tag);
  a.innerHTML = html;
  document.body.appendChild(a);
  return a as unknown as HTMLElement;
}
/** Several X posts on one page (the page is emptied first). */
function posts(count = 2): HTMLElement[] {
  document.body.innerHTML = "";
  return Array.from({ length: count }, () => {
    const a = document.createElement("article");
    a.innerHTML = AUTHOR;
    document.body.appendChild(a);
    return a as unknown as HTMLElement;
  });
}
const overlay = (layout: Layout, p: Parameters<typeof createOverlay>[0] = {}) => createOverlay({ layout, theme: "dark", stats: false, lang: "en", ...p });
const fixed = (sel: string) => document.querySelector(sel)?.shadowRoot ?? null;
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
/** Extension storage holding these saved prefs; every set() is recorded. Nothing is forced, so the overlay reads and writes it. */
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

// ── the pill and its card ───────────────────────────────────────────────────────────────────
const pill = () => fixed("fedo-top");
const pillHost = () => document.querySelector("fedo-top") as HTMLElement | null;
const pillButton = () => pill()!.querySelector<HTMLElement>("[data-pill]")!;
const hudHost = () => document.querySelector("fedo-hud") as HTMLElement | null;
const ls = () => pill()!.querySelector(".ls")!.innerHTML;
const press = () => click(pillButton());
/** where the card must sit: right under the pill (pill top + its height, 28 without a layout engine, + the 6 px gap) */
const underPill = () => `${parseInt(pillHost()!.style.top, 10) + 28 + 6}px`;
const chipOf = (a: HTMLElement) => tabRoot(a)!.querySelector("[data-rest-chip]")!;
const escape = () => { const ev = new window.Event("keydown"); Object.defineProperty(ev, "key", { value: "Escape" }); window.dispatchEvent(ev); };
/** linkedom has no focus model: the document's activeElement is stubbed (a focused control in a shadow root makes its host the activeElement) */
const activeIs = (el: Element | null) => Object.defineProperty(document, "activeElement", { configurable: true, get: () => el });
const activeReset = () => { delete (document as unknown as { activeElement?: unknown }).activeElement; };

test("default strip, two X posts: exactly one pill, a direct child of <body>, and no card; the pill shows the resting chip of the post in view", () => {
  const [a, b] = posts();
  const o = overlay("strip");
  assert.equal(pillHost(), null, "no pill before Contra reads the first item");
  const ida = nextId(), idb = nextId();
  o.render(ida, a!, { status: "done", result: { ...loud, itemId: ida } });
  o.render(idb, b!, { status: "done", result: base(idb) });
  assert.equal(document.querySelectorAll("fedo-top").length, 1, "exactly one pill");
  assert.equal(pillHost()!.parentElement, document.body, "a direct child of <body>");
  assert.equal(hudHost(), null, "no card until the pill is pressed");
  // the first post is the post in view (no observer here): the pill shows its chip, the same group and name. Since 2026-12-10 the
  // tab's own chip names the strongest technique; the pill keeps the number form (REST_NAMES_TECHNIQUE, ui/index.ts)
  assert.notEqual(chipOf(a!).innerHTML, chipOf(b!).innerHTML, "two different chips, so the check below means something");
  assert.equal(ls(), `<span class="qd on"></span><b class="qn">5</b>`, "the pill: the dot and the number, as before");
  assert.equal(chipOf(a!).innerHTML, `<span class="qd on"></span><span class="qw">Fear framing</span><b class="qn">+4</b>`, "the tab's chip: the name and +N");
  assert.equal(pillButton().getAttribute("data-group"), chipOf(a!).getAttribute("data-group"));
  assert.ok(pillButton().getAttribute("aria-label")!.startsWith(chipOf(a!).getAttribute("aria-label")!), "the chip's name, then what a press does");
  assert.equal(pillButton().getAttribute("aria-expanded"), "false");
  assert.equal(pillHost()!.dataset.theme, "dark");
  // the chips under the posts stay
  assert.ok(!chipOf(a!).hasAttribute("hidden") && !chipOf(b!).hasAttribute("hidden"));
  o.clear();
  assert.equal(pillHost(), null, "clear() takes the pill away");
});

test("a press on the pill pins the card right under it (its next sibling, folded, with ×); another post's result only changes the card's counter; the post in view changes the pill", () => {
  const [a, b] = posts();
  const o = overlay("strip");
  const ida = nextId(), idb = nextId();
  o.render(ida, a!, { status: "done", result: { ...loud, itemId: ida } });
  o.render(idb, b!, { status: "pending" });
  press();
  const hud = hudHost()!;
  assert.ok(hud, "the card");
  assert.equal(pillHost()!.nextElementSibling, hud, "right after the pill: Tab goes from the pill into the card");
  const root = fixed("fedo-hud")!;
  assert.equal(root.querySelector("[data-unpin]")!.getAttribute("aria-label"), t("en", "top.card.close"));
  assert.ok(root.querySelector('[data-fold][aria-expanded="false"]'), "folded");
  assert.equal(root.querySelector(".panel"), null);
  assert.equal(pillButton().getAttribute("aria-expanded"), "true");
  assert.equal(pillButton().getAttribute("title"), t("en", "top.pill.unpin"));
  assert.equal(hud.style.top, underPill(), "pill top + 28 + 6");
  assert.equal(hud.style.top, "98px");
  assert.equal(hud.style.right, "16px", "the pill's right edge");
  assert.ok(text(root.querySelector("[data-who]")).includes("@handle"), "the card talks about the post in view");
  // another post (not in view) gets its result: the card is not rebuilt, the pill is unchanged, only the counter moves
  const fold = root.querySelector("[data-fold]");
  const view = root.querySelector(".view")!.innerHTML;
  const pillNow = ls();
  assert.equal(root.querySelector("[data-count]")!.textContent, t("en", "hud.analyzed", { n: 1 }));
  o.render(idb, b!, { status: "done", result: base(idb) });
  assert.equal(root.querySelector("[data-fold]"), fold, "the same node");
  assert.equal(root.querySelector(".view")!.innerHTML, view, "the card's body is untouched");
  assert.equal(ls(), pillNow, "the pill is unchanged");
  assert.equal(root.querySelector("[data-count]")!.textContent, t("en", "hud.analyzed", { n: 2 }), "only the counter changed");
  // a new result for the post in view: the pill shows it
  o.render(ida, a!, { status: "done", result: base(ida) });
  assert.notEqual(ls(), pillNow);
  assert.equal(ls(), chipOf(a!).innerHTML);
  // a second press unpins: the card goes, the pill stays
  press();
  assert.equal(hudHost(), null);
  assert.ok(pillHost());
  assert.equal(pillButton().getAttribute("aria-expanded"), "false");
  o.clear();
});

test("a card the page removed keeps its place: re-created right under the pill again, as the pill's next sibling", () => {
  const [a, b] = posts();
  const o = overlay("strip");
  const id = nextId(), other = nextId();
  const state = { status: "done", result: { ...loud, itemId: id } } as const;
  o.render(id, a!, state);
  press();
  const first = hudHost()!;
  assert.equal(first.style.top, underPill());
  first.remove();
  o.render(id, a!, state);
  const again = hudHost()!;
  assert.ok(again && again !== first, "a new card");
  assert.equal(again.style.top, underPill(), "not at the CSS default 12/12, on top of the pill");
  assert.equal(again.style.right, "16px");
  assert.equal(pillHost()!.nextElementSibling, again);
  // the same through the render of ANOTHER post (that render makes the card again but does not touch the pill)
  again.remove();
  o.render(other, b!, { status: "done", result: base(other) });
  const third = hudHost()!;
  assert.ok(third && third !== again, "made again by another post's render");
  assert.equal(third.style.top, underPill());
  assert.equal(third.style.right, "16px");
  assert.equal(pillHost()!.nextElementSibling, third);
  o.clear();
});

test("the × closes the card and puts the keyboard on the pill; Esc closes it only while the keyboard is in the pill or the card", () => {
  const [a] = posts(1);
  const o = overlay("strip");
  const id = nextId();
  o.render(id, a!, { status: "done", result: { ...loud, itemId: id } });
  press();
  const calls: unknown[] = [];
  (pillButton() as unknown as { focus: (x?: unknown) => void }).focus = (x?: unknown) => { calls.push(x); };
  click(fixed("fedo-hud")!.querySelector("[data-unpin]"));
  assert.equal(hudHost(), null, "closed");
  assert.deepEqual(calls, [{ preventScroll: true }], "the keyboard goes to the pill, without scrolling");
  assert.equal(pillButton().getAttribute("aria-expanded"), "false");
  try {
    press();
    // the keyboard is somewhere on the page: Esc is the page's, the card stays
    activeIs(document.body);
    escape();
    assert.ok(hudHost(), "focus elsewhere: Esc leaves the card");
    // the keyboard is in the card: Esc closes it and the keyboard goes to the pill
    activeIs(hudHost());
    escape();
    assert.equal(hudHost(), null, "focus in the card: Esc unpins");
    assert.equal(calls.length, 2);
    // the keyboard is on the pill
    press();
    activeIs(pillHost());
    escape();
    assert.equal(hudHost(), null, "focus in the pill: Esc unpins");
    // not pinned: Esc in the pill does nothing of ours (and throws nothing)
    assert.doesNotThrow(() => escape());
    assert.ok(pillHost());
  } finally { activeReset(); }
  o.clear();
});

test("stored: a press writes topPinned; the one-time tip shows on the first pin and “Got it” writes topTipSeen; forced prefs are never written", async () => {
  try {
    const store = prefStorage({});
    const o = createOverlay({ stats: false, lang: "en" });
    const id = nextId();
    const a = post();
    o.render(id, a, { status: "done", result: { ...loud, itemId: id } });
    assert.equal(pillHost(), null, "no pill before the saved prefs are in");
    await tick();
    assert.ok(pillHost(), "the pill once they are in");
    assert.equal(hudHost(), null);
    press();
    await tick();
    assert.equal(store.last().topPinned, true, "the pin is written");
    const root = fixed("fedo-hud")!;
    const tip = root.querySelector(".toptip")!;
    assert.ok(tip, "the first pin: the tip");
    assert.equal(tip.getAttribute("role"), "note");
    assert.equal(text(tip.querySelector("p")), t("en", "top.tip"));
    assert.equal(tip.previousElementSibling?.className, "top", "right under the card's header row");
    click(root.querySelector("[data-tip-ok]"));
    assert.equal(root.querySelector(".toptip"), null, "Got it: gone");
    await tick();
    assert.equal(store.last().topTipSeen, true, "and written");
    assert.equal(store.last().topPinned, true, "with the other prefs as they were");
    press();
    await tick();
    assert.equal(store.last().topPinned, false, "unpinning is written too");
    press();
    assert.equal(fixed("fedo-hud")!.querySelector(".toptip"), null, "the tip does not come back");
    o.clear();
    await tick();

    // the next page with the tip seen: a pin shows none
    prefStorage({ topTipSeen: true });
    const seen = createOverlay({ stats: false, lang: "en" });
    await tick();
    const id2 = nextId();
    seen.render(id2, post(), { status: "done", result: { ...loud, itemId: id2 } });
    press();
    assert.ok(hudHost());
    assert.equal(fixed("fedo-hud")!.querySelector(".toptip"), null);
    seen.clear();
    await tick();

    // a pinned card is pinned again on the next page
    prefStorage({ topPinned: true, topTipSeen: true });
    const next = createOverlay({ stats: false, lang: "en" });
    await tick();
    const id3 = nextId();
    next.render(id3, post(), { status: "done", result: { ...loud, itemId: id3 } });
    assert.ok(hudHost(), "pinned, as left");
    assert.equal(pillHost()!.nextElementSibling, hudHost(), "the pill first, the card right after it");
    assert.equal(hudHost()!.style.top, underPill());
    next.clear();
    await tick();

    // prefs forced by the options (playground, tests) are never written
    const forced = prefStorage({});
    const fixedOne = createOverlay({ stats: false, lang: "en", prefs: { hudFolded: true } });
    const id4 = nextId();
    fixedOne.render(id4, post(), { status: "done", result: { ...loud, itemId: id4 } });
    press();
    click(fixed("fedo-hud")!.querySelector("[data-tip-ok]"));
    await tick();
    assert.equal(forced.sets.length, 0);
    fixedOne.clear();
  } finally { delete g.chrome; await tick(); }
});

test("Alt+Shift+C while the pill is hidden (before its first look, a window under 500 px) does nothing: no focus, no card, no stored pin; once the pill shows, it pins", async () => {
  const chord = () => {
    const ev = new window.Event("keydown", { cancelable: true });
    for (const [k, v] of Object.entries({ altKey: true, shiftKey: true, code: "KeyC", key: "C" })) Object.defineProperty(ev, k, { value: v });
    return ev;
  };
  const narrow = (on: boolean) => {
    if (on) Object.defineProperty(window, "innerWidth", { configurable: true, get: () => 480 });
    else delete (window as unknown as { innerWidth?: number }).innerWidth;
  };
  try {
    const store = prefStorage({});
    const pins = () => store.sets.filter((s) => (s["fedo.ui.prefs"] as Record<string, unknown> | undefined)?.topPinned !== undefined).length;
    const o = createOverlay({ stats: false, lang: "en" });
    await tick();
    const id = nextId();
    o.render(id, post(), { status: "done", result: { ...loud, itemId: id } });
    assert.ok(pillHost(), "the pill");
    const focused: unknown[] = [];
    (pillButton() as unknown as { focus: (x?: unknown) => void }).focus = (x?: unknown) => { focused.push(x); };
    // not looked at the page yet: hidden, and the chord does nothing
    assert.equal(pillHost()!.dataset.hide, "start");
    window.dispatchEvent(chord());
    assert.equal(hudHost(), null, "no card");
    // a narrow window: the first look hides it; the chord still does nothing, and nothing is stored
    narrow(true);
    await tick(10);
    assert.equal(pillHost()!.dataset.hide, "narrow");
    window.dispatchEvent(chord());
    await tick();
    assert.equal(hudHost(), null, "no card");
    assert.deepEqual(focused, [], "no focus on a hidden pill");
    assert.equal(pillButton().getAttribute("aria-expanded"), "false");
    assert.equal(pins(), 0, "no pin is stored");
    // the window grows: the pill is back, with no card that opens by itself; now the chord pins
    narrow(false);
    window.dispatchEvent(new window.Event("resize"));
    await tick(260);
    assert.equal(pillHost()!.dataset.hide, "");
    assert.equal(hudHost(), null, "no card that opens by itself");
    window.dispatchEvent(chord());
    assert.ok(hudHost(), "pinned");
    assert.deepEqual(focused, [{ preventScroll: true }]);
    await tick();
    assert.equal(store.last().topPinned, true);
    o.clear();
  } finally { narrow(false); delete g.chrome; await tick(); }
});

test("stored: an old saved “Top right” (layout hud) shows the strip with the card pinned; the pill switched off shows neither pill nor card", async () => {
  try {
    prefStorage({ layout: "hud" });
    const old = createOverlay({ stats: false, lang: "en" });
    await tick();
    const id = nextId();
    const a = post();
    old.render(id, a, { status: "done", result: { ...loud, itemId: id } });
    assert.ok(hudHost(), "the card is pinned");
    assert.ok(pillHost(), "under the pill");
    assert.ok(fixed("fedo-hud")!.querySelector("[data-unpin]"), "the card of the pill (with ×)");
    const chip = tabRoot(a)?.querySelector("[data-rest-chip]");
    assert.ok(chip && !chip.hasAttribute("hidden"), "and the post keeps a visible resting chip (strip)");
    old.clear();
    await tick();

    prefStorage({ topPill: false, topPinned: true });
    const off = createOverlay({ stats: false, lang: "en" });
    await tick();
    const id2 = nextId();
    const b = post();
    off.render(id2, b, { status: "done", result: { ...loud, itemId: id2 } });
    assert.equal(pillHost(), null, "no pill");
    assert.equal(hudHost(), null, "no card on an X post");
    assert.ok(tabRoot(b)?.querySelector("[data-rest-chip]"), "the strip as before");
    off.clear();
  } finally { delete g.chrome; await tick(); }
});

test("forced layout hud (playground, snapshot): the card alone as before, no pill, no ×, no tip, no inline place; the pill is no live region and clear() removes it", () => {
  const id = nextId();
  const o = overlay("hud");
  o.render(id, post(), { status: "done", result: { ...loud, itemId: id } });
  assert.equal(pillHost(), null, "no pill");
  const root = fixed("fedo-hud")!;
  assert.ok(root);
  assert.equal(root.querySelector("[data-unpin]"), null, "no ×");
  assert.equal(root.querySelector(".toptip"), null, "no tip");
  assert.equal(root.querySelector("style")!.textContent!.includes(".toptip"), false, "no pin-mode CSS");
  assert.equal(hudHost()!.getAttribute("style"), null, "the CSS's own place (12/12)");
  o.clear();

  const s = overlay("strip");
  s.render(nextId(), post(), { status: "pending" });
  const host = pillHost()!;
  assert.ok(host);
  assert.notEqual(host.tagName, "FEDO-LIVE");
  assert.equal(host.hasAttribute("aria-live"), false);
  assert.equal(host.hasAttribute("role"), false);
  assert.equal(pill()!.querySelector("[aria-live]"), null);
  s.clear();
  assert.equal(pillHost(), null);
  assert.equal(host.isConnected, false);
});

test("whole page with the pill: no tab and no card by itself; the pill says “Page” and its chip; a press shows the article's card; with the pill switched off the old folded card", () => {
  const page = () => {
    document.body.innerHTML = "";
    const x = document.createElement("article");
    x.innerHTML = AUTHOR;
    document.body.appendChild(x);
    const art = document.createElement("article");
    art.innerHTML = `<h1>Headline</h1><p>Body paragraph one.</p>`;
    document.body.appendChild(art);
    return [x as unknown as HTMLElement, art as unknown as HTMLElement] as const;
  };
  const meta = { handle: "thepaper", displayName: "The Paper" };
  {
    const [x, art] = page();
    const o = overlay("strip");
    const idx = nextId(), ida = nextId("web:a");
    o.render(idx, x, { status: "done", result: { ...loud, itemId: idx } });
    o.render(ida, art, { status: "done", result: base(ida), meta });
    assert.equal(tabRoot(art), null, "no tab for the article");
    assert.equal(hudHost(), null, "no card by itself");
    assert.ok(tabRoot(x), "the X post keeps its tab");
    assert.ok(ls().startsWith(`<span class="lw">Page</span>`), ls());
    assert.ok(pillButton().getAttribute("aria-label")!.startsWith("Page."));
    press();
    const who = fixed("fedo-hud")!.querySelector("[data-who]");
    assert.ok(text(who).includes("The Paper") && text(who).includes("@thepaper"), "the article's author line");
    o.clear();
  }
  {
    const [x, art] = page();
    const o = overlay("strip", { lang: "de" });
    const idx = nextId(), ida = nextId("web:a");
    o.render(idx, x, { status: "done", result: { ...loud, itemId: idx } });
    o.render(ida, art, { status: "done", result: base(ida), meta });
    assert.ok(ls().startsWith(`<span class="lw">Seite</span>`), "German: “Seite”");
    o.clear();
  }
  {
    const [x, art] = page();
    const o = overlay("strip", { prefs: { topPill: false } });
    const idx = nextId(), ida = nextId("web:a");
    o.render(idx, x, { status: "done", result: { ...loud, itemId: idx } });
    o.render(ida, art, { status: "done", result: base(ida), meta });
    assert.equal(pillHost(), null, "the pill switched off: none");
    const hud = fixed("fedo-hud")!;
    assert.ok(hud, "the old top-right card");
    assert.equal(hud.querySelector("[data-fold]")!.getAttribute("aria-expanded"), "false", "folded");
    assert.equal(hud.querySelector("[data-unpin]"), null, "the old card has no ×");
    assert.equal(tabRoot(art), null, "and still no tab for the article");
    o.clear();
  }
});

test("with an observer: a whole page on screen wins over a teaser that is more in view; when it leaves the screen the teaser is shown", () => {
  let report!: (recs: { target: Element; isIntersecting: boolean; intersectionRatio: number }[]) => void;
  g.IntersectionObserver = class { constructor(f: typeof report) { report = f; } observe() {} unobserve() {} };
  try {
    const o = overlay("strip");
    document.body.innerHTML = "";
    const teaser = document.createElement("article") as unknown as HTMLElement;
    teaser.innerHTML = `<h3>Teaser</h3><a href="https://example.org/a">more</a>`;
    const art = document.createElement("article") as unknown as HTMLElement;
    art.innerHTML = `<h1>Headline</h1><p>Body.</p>`;
    document.body.append(teaser, art);
    const idc = nextId("web:c"), ida = nextId("web:a");
    o.render(idc, teaser, { status: "done", result: { ...loud, itemId: idc } });
    o.render(ida, art, { status: "done", result: base(ida) });
    assert.ok(pillHost(), "the pill is there before the observer reports");
    report([{ target: teaser, isIntersecting: true, intersectionRatio: 1 }, { target: art, isIntersecting: true, intersectionRatio: 0.25 }]);
    assert.ok(ls().startsWith(`<span class="lw">Page</span>`), "the article being read, not the teaser beside it");
    report([{ target: art, isIntersecting: false, intersectionRatio: 0 }]);
    // the pill keeps the number form of the teaser's chip (the tab's own chip names the technique since 2026-12-10)
    assert.equal(ls(), `<span class="qd on"></span><b class="qn">5</b>`, "the article left the screen: the teaser");
    assert.equal(pillButton().getAttribute("data-group"), chipOf(teaser).getAttribute("data-group"), "the teaser's group");
    o.clear();
  } finally { delete g.IntersectionObserver; }
});

test("prefs: a saved “Top right” (layout hud) loads as strip with the card pinned; a stored topPinned holds; other layouts untouched; the next save writes the new form", async () => {
  try {
    prefStorage({ layout: "hud" });
    let p = await loadPrefs();
    assert.equal(p.layout, "strip");
    assert.equal(p.topPinned, true);
    prefStorage({ layout: "hud", topPinned: false });
    p = await loadPrefs();
    assert.equal(p.layout, "strip");
    assert.equal(p.topPinned, false);
    prefStorage({ layout: "buddy" });
    p = await loadPrefs();
    assert.equal(p.layout, "buddy");
    assert.equal(p.topPinned, undefined);
    const store = prefStorage({ layout: "hud" });
    await savePrefs({ hudFolded: true });
    assert.deepEqual([store.last().layout, store.last().topPinned, store.last().hudFolded], ["strip", true, true]);
  } finally { delete g.chrome; }
});

test("the listening countdown runs in the pill too: text only, the same node, the same seconds as the chip", () => {
  ticks.length = 0;
  const [a] = posts(1);
  const o = overlay("strip");
  const id = nextId();
  o.render(id, a!, { status: "done", result: { ...loud, itemId: id }, progress: { phase: "listening", coveredSec: 0, nextAt: Date.now() + 9000 } });
  const secs = pill()!.querySelector("[data-next-s]")!;
  assert.ok(secs, "the ear's seconds in the pill");
  secs.textContent = "x";
  for (const fn of ticks) fn();
  assert.equal(pill()!.querySelector("[data-next-s]"), secs, "the same node");
  assert.notEqual(secs.textContent, "x");
  assert.equal(secs.textContent, chipOf(a!).querySelector("[data-next-s]")!.textContent);
  o.clear();
  ticks.length = 0;
});
