/**
 * The one hard rule of Contra round 2 (R1): Contra never changes how a post looks. In a fake DOM (linkedom) with two shapes of an
 * X post (ui/test/fixtures/x-cell.html): after ANY render, in every layout and state, the post's innerHTML is byte-identical, only
 * `data-fedo-*` attributes differ on it, nothing of ours is inside it or beside it, and no page-level rule of ours targets a page
 * element. Our per-post things are boxes in <fedo-layer> under <html>.
 *   node --import tsx --test ui/test/untouched.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseHTML } from "linkedom";
import { FIXTURE_RESULTS, type AnalysisResult, type FactCheckResult, type LinkVerdict, type MediaVerdict, type SlopNotice } from "@contracts";
import { boxOf, installDom, layerBoxes, syncFrames, tabRoot } from "./dom-env";
import { oursInside, pageHtml } from "./untouched";

const { window, document } = installDom();
syncFrames();
const g = globalThis as Record<string, unknown>;
// what the marks need from a browser, as recording fakes: the Highlight registry and constructed style sheets (U8 reads their text)
const sheets: { text: string }[] = [];
class FakeSheet { text = ""; cssRules: unknown[] = []; constructor() { sheets.push(this); } replaceSync(css: string) { this.text = css; this.cssRules = css.split("}").filter((r) => r.trim()); } }
g.CSSStyleSheet = FakeSheet;
(document as unknown as { adoptedStyleSheets: unknown[] }).adoptedStyleSheets = [];
g.CSS = { escape: (s: string) => s.replace(/["\\]/g, "\\$&"), highlights: new Map<string, unknown>() };
g.Highlight = class extends Set<unknown> { priority = 0; constructor(...ranges: unknown[]) { super(ranges); } };
const highlights = (g.CSS as { highlights: Map<string, Set<unknown>> }).highlights;
/** how many ranges are registered as marks right now */
const marked = () => [...highlights.values()].reduce((sum, h) => sum + h.size, 0);
// linkedom's Range cannot be positioned: a recording stand-in, so the real marker (ui/marks.ts) gets as far as registering its marks.
// It has no rects on purpose: a range with an empty rect reads as "text not shown" to the marker.
(document as unknown as { createRange: unknown }).createRange = () => {
  const r = {
    startContainer: null as Text | null, startOffset: 0, endContainer: null as Text | null, endOffset: 0,
    setStart(node: Text, o: number) { r.startContainer = node; r.startOffset = o; },
    setEnd(node: Text, o: number) { r.endContainer = node; r.endOffset = o; },
    toString: () => (r.startContainer && r.startContainer === r.endContainer ? r.startContainer.data.slice(r.startOffset, r.endOffset) : ""),
  };
  return r;
};
/** the overlay's 1 s ticker, run by hand */
const ticks: (() => void)[] = [];
g.setInterval = ((fn: () => void) => { ticks.push(fn); return ticks.length; }) as unknown as typeof setInterval;

const { createOverlay } = await import("../index");
const { getLayer } = await import("../layer");
const { t } = await import("../i18n");
const { OVERLAY_CSS } = await import("../styles");

type Layout = "strip" | "hud" | "buddy" | "focus";
type Overlay = ReturnType<typeof createOverlay>;
type Opts = NonNullable<Parameters<typeof createOverlay>[0]>;
const LAYOUTS: Layout[] = ["strip", "hud", "buddy", "focus"];

// ── the fixture: two shapes of one X post ────────────────────────────────────────────────
const fx = parseHTML(readFileSync(new URL("./fixtures/x-cell.html", import.meta.url), "utf8")).document;
const VARIANTS = { "logged-in": fx.getElementById("logged-in")!.outerHTML, "logged-out": fx.getElementById("logged-out")!.outerHTML } as const;
type Variant = keyof typeof VARIANTS;
const stub = (el: Element, r: { left: number; top: number; width: number; height: number }) => {
  (el as unknown as { getBoundingClientRect: () => unknown }).getBoundingClientRect = () => ({ ...r, right: r.left + r.width, bottom: r.top + r.height, x: r.left, y: r.top });
};
/** Puts one variant into the page; the post and its pictures get a size (no layout engine here). */
function mountPost(variant: Variant, width = 600): HTMLElement {
  document.body.innerHTML = VARIANTS[variant];
  const article = document.body.querySelector("article") as unknown as HTMLElement;
  stub(article, { left: 100, top: 120, width, height: 420 });
  let y = 220;
  for (const m of article.querySelectorAll("img, video")) {
    if (m.getAttribute("alt") === "🔥") { stub(m, { left: 300, top: 150, width: 18, height: 18 }); continue; }
    stub(m, { left: 120, top: y, width: 320, height: 180 });
    y += 190;
  }
  return article;
}

// ── inputs ───────────────────────────────────────────────────────────────────────────────
let n = 0;
const nextId = () => `x:${70000 + ++n}`;
const loud = FIXTURE_RESULTS.find((r) => r.itemId === "x:1001")!;
const base = (id: string, p: Partial<AnalysisResult> = {}): AnalysisResult => ({ itemId: id, source: "local", latencyMs: 7, overall: { level: "none", score: 0 }, signals: [{ key: "fear_framing", score: 0.1 }], ...p });
const claims = (id: string) => [{ id: `${id}#0`, text: "Crime is up 300%", score: 0.9 }, { id: `${id}#1`, text: "The vote was 31 to 12", score: 0.5 }];
const scam = (p: Partial<LinkVerdict> = {}): LinkVerdict => ({ action: "block", kind: "scam", reasons: ["wallet_connect", "shortened_link"], domain: "bit.ly", provider: "rules", ...p });
const slopLink: LinkVerdict = { action: "block", kind: "slop", reasons: ["bait_with_link"], provider: "rules" };
const notice = (p: Partial<SlopNotice> = {}): SlopNotice => ({ level: "label", ai: false, reasons: ["stock_hook", "list_scaffold"], provider: "rules", ...p });
const media = (p: Partial<MediaVerdict>): MediaVerdict => ({ mediaIndex: 0, type: "image", aiScore: 0.8, label: "possible_ai", provider: "vision", ...p });
const fcResult: FactCheckResult = {
  claim: "Crime is up 300%", verdict: "disputed", confidence: 0.7, summary: "Sources differ.", checkedAt: 1, latencyMs: 5, status: "web",
  sources: [{ url: "https://example.org/report", title: "The report", publisher: "Example" }],
};
const wait = () => new Promise((r) => setImmediate(r));
function click(el: Element | null | undefined, trusted = true) {
  assert.ok(el, "element to click exists");
  const ev = new window.Event("click", { bubbles: true, cancelable: true });
  if (trusted) Object.defineProperty(ev, "isTrusted", { value: true });
  el!.dispatchEvent(ev);
  return ev;
}
const pressOutside = () => document.body.dispatchEvent(new window.Event("pointerdown", { bubbles: true }));
const tab = (a: HTMLElement) => tabRoot(a);
const cover = (a: HTMLElement) => boxOf(a, "fedo-block");
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

interface Case {
  name: string; opts?: Opts;
  /** what the scraper did to the post before we render (its own data-fedo-* marks) */
  prep?(a: HTMLElement, id: string): void;
  /** this case must end with marks registered in the post's text (so "the post is unchanged" is not said about nothing) */
  marks?: boolean;
  run(o: Overlay, id: string, a: HTMLElement, layout: Layout): void | Promise<void>;
}
const done = (o: Overlay, id: string, a: HTMLElement, r: AnalysisResult) => o.render(id, a, { status: "done", result: r, meta: { handle: "example", displayName: "Example User", text: "They are destroying our country" } });
const fcOpts: Opts = { cloud: true, actions: { factCheck: async () => fcResult }, prefs: { hudFolded: false } };
/** Start the fact-check where the layout offers it: the strip line (Cloud mode), the open hud / focus card, the buddy's "Check claim". */
function startCheck(a: HTMLElement, layout: Layout) {
  if (layout === "strip") return click(tab(a)!.querySelector("[data-fc-check]"));
  const fixedRoot = document.querySelector(`fedo-${layout}`)!.shadowRoot!;
  return click(fixedRoot.querySelector(layout === "buddy" ? "[data-bclaim]" : ".claims [data-fc-check]"));
}
const CASES: Case[] = [
  { name: "pending", run: (o, id, a) => o.render(id, a, { status: "pending" }) },
  { name: "pending + early block verdict", run: (o, id, a) => { o.render(id, a, { status: "pending", link: scam() }); assert.ok(cover(a), "covered before the analysis is back"); } },
  { name: "error", run: (o, id, a) => { o.render(id, a, { status: "pending" }); o.render(id, a, { status: "error", message: "x" }); } },
  { name: "done clean", run: (o, id, a) => done(o, id, a, base(id)) },
  { name: "done loud", run: (o, id, a) => { o.render(id, a, { status: "pending" }); done(o, id, a, { ...loud, itemId: id }); } },
  { name: "done + claim", run: (o, id, a) => done(o, id, a, { ...loud, itemId: id, claims: claims(id) }) },
  { name: "hidden advertising", run: (o, id, a) => done(o, id, a, base(id, { ad: { kind: "hidden", pattern: "personal_recommendation", evidence: "Use my code GLOW20", provider: "rules" } })) },
  { name: "slop label", opts: { prefs: { slopMode: "label" } }, run: (o, id, a) => { done(o, id, a, base(id, { slop: notice() })); assert.ok(tab(a)!.querySelector('[data-chip="slop"]')); } },
  { name: "slop cover", opts: { prefs: { slopMode: "collapse" } }, run: (o, id, a) => { done(o, id, a, base(id, { link: slopLink, slop: notice({ level: "collapse", reasons: ["bait_with_link", "stock_hook"] }) })); assert.ok(cover(a)); } },
  { name: "scam cover", run: (o, id, a) => { done(o, id, a, base(id, { link: scam() })); assert.ok(cover(a)); } },
  { name: "scam opened", run: (o, id, a) => { done(o, id, a, base(id, { link: scam() })); click(cover(a)!.shadowRoot!.querySelector("[data-show]")); assert.equal(cover(a), null); assert.ok(tab(a)!.querySelector("[data-hide]")); } },
  { name: "link hint", run: (o, id, a) => { done(o, id, a, base(id, { link: scam({ action: "hint" }) })); assert.ok(tab(a)!.querySelector('[data-chip="link"]')); } },
  { name: "calm mode high", opts: { calmMode: true }, run: (o, id, a) => { done(o, id, a, { ...loud, itemId: id, overall: { level: "high", score: 0.9 } }); assert.ok(boxOf(a, "fedo-veil")); } },
  { name: "panel open", run: (o, id, a, layout) => { done(o, id, a, { ...loud, itemId: id, claims: claims(id) }); if (layout === "strip") { click(tab(a)!.querySelector("[data-toggle]")); assert.ok(tab(a)!.querySelector(".panel")); } } },
  { name: "chip box open", run: (o, id, a) => { done(o, id, a, base(id, { link: scam({ action: "hint" }) })); click(tab(a)!.querySelector('[data-chip="link"]')); assert.ok(tab(a)!.querySelector(".chipbox")); } },
  { name: "fact-check card open", opts: fcOpts, run: async (o, id, a, layout) => { done(o, id, a, { ...loud, itemId: id, claims: claims(id) }); startCheck(a, layout); await wait(); assert.ok(tab(a)!.querySelector(".under .fc")); } },
  { name: "fact-check card folded", opts: fcOpts, run: async (o, id, a, layout) => { done(o, id, a, { ...loud, itemId: id, claims: claims(id) }); startCheck(a, layout); await wait(); pressOutside(); assert.ok(tab(a)!.querySelector("[data-fc-unfold]")); } },
  { name: "media: platform label (fact)", run: (o, id, a) => done(o, id, a, base(id, { media: [media({ label: "likely_ai", provider: "platform-label", aiScore: 1 })] })) },
  { name: "media: stated by the author (said)", run: (o, id, a) => done(o, id, a, base(id, { media: [media({ label: "unknown", aiScore: 0, said: { by: "author", quote: "#AIart" } })] })) },
  { name: "media: estimate, two looks, switch on", opts: { prefs: { aiEstimateBadge: true } }, run: (o, id, a) => done(o, id, a, base(id, { media: [media({ looks: 2, second: "vision" }), media({ mediaIndex: 1, type: "video", looks: 2, second: "detector" })], signals: [{ key: "synthetic_media", score: 0.8 }] })) },
  {
    name: "marks always", opts: { prefs: { marks: "always" } }, marks: true,
    prep: (a, id) => a.querySelector('[data-testid="tweetText"], div[lang]')!.setAttribute("data-fedo-part", id),
    run: (o, id, a) => done(o, id, a, { ...loud, itemId: id, signals: [{ key: "fear_framing", score: 0.9, evidence: "destroying our country", spans: [{ quote: "destroying our country", field: "text", precision: "phrase", provider: "rules" }] }] }),
  },
];

/** What the page owns, before we touch anything. */
function pristine(article: HTMLElement) {
  const chain: Element[] = [];
  for (let p = article.parentElement; p && p !== document.documentElement; p = p.parentElement) chain.push(p);
  const attrs = (el: Element) => [...el.attributes].map((x) => `${x.name}=${x.value}`).sort().join("|");
  return {
    inner: article.innerHTML, outer: pageHtml(article), names: [...article.attributes].map((x) => x.name), style: article.getAttribute("style"),
    kids: article.children.length, sibs: article.parentElement!.children.length, chain, chainAttrs: chain.map(attrs), attrs,
  };
}
const FIXED = new Set(["FEDO-HUD", "FEDO-BUDDY", "FEDO-FOCUS", "FEDO-FACTCHECK", "FEDO-LIVE", "FEDO-TOP"]);
function assertUntouched(article: HTMLElement, was: ReturnType<typeof pristine>, where: string) {
  // U1: strict string equality of what is inside the post
  assert.equal(article.innerHTML, was.inner, `${where}: innerHTML`);
  // U2: the post as the page owns it; only our two marker attributes on the post itself; no inline style; ancestors untouched
  assert.equal(pageHtml(article), was.outer, `${where}: outerHTML without data-fedo-*`);
  const added = [...article.attributes].map((x) => x.name).filter((x) => !was.names.includes(x));
  for (const name of added) assert.ok(name === "data-fedo-id" || name === "data-fedo-collapsed", `${where}: attribute ${name} on the post`);
  assert.equal(article.getAttribute("style"), was.style, `${where}: style attribute`);
  assert.ok(!article.style.opacity && !article.style.transition, `${where}: no inline opacity / transition`);
  was.chain.forEach((el, i) => assert.equal(was.attrs(el), was.chainAttrs[i], `${where}: attributes of ancestor <${el.tagName.toLowerCase()}>`));
  // U3: no sibling beside the post, no child in it
  assert.equal(article.children.length, was.kids, `${where}: children of the post`);
  assert.equal(article.parentElement!.children.length, was.sibs, `${where}: children of the post's parent`);
  // U4: in <body> only the fixed panels, each a direct child; everything else of ours is in the layer, and the layer hangs on <html>
  const inBody = [...document.body.querySelectorAll("*")].filter((x) => x.tagName.startsWith("FEDO-"));
  assert.equal(oursInside(document.body), inBody.length);
  for (const x of inBody) {
    assert.ok(FIXED.has(x.tagName), `${where}: <${x.tagName.toLowerCase()}> in <body>`);
    assert.equal(x.parentElement, document.body, `${where}: <${x.tagName.toLowerCase()}> is a direct child of <body>`);
  }
  assert.equal(oursInside(article), 0, `${where}: nothing of ours inside the post`);
  const layers = document.querySelectorAll("fedo-layer");
  assert.ok(layers.length <= 1);
  for (const x of [...document.documentElement.querySelectorAll("*")].filter((y) => y.tagName.startsWith("FEDO-") && !inBody.includes(y) && y.tagName !== "FEDO-LAYER")) {
    assert.ok(layers[0]?.contains(x), `${where}: <${x.tagName.toLowerCase()}> is in the layer`);
  }
  if (layers[0]) assert.equal(layers[0].parentElement, document.documentElement, `${where}: the layer hangs on <html>`);
}

// ── U1 to U5 ─────────────────────────────────────────────────────────────────────────────
for (const variant of Object.keys(VARIANTS) as Variant[]) {
  test(`U1-U5 (${variant}): every layout x every state leaves the post byte-identical; remove() and clear() leave nothing behind`, async (tt) => {
    for (const layout of LAYOUTS) for (const c of CASES) {
      await tt.test(`${layout} · ${c.name}`, async () => {
        const a = mountPost(variant);
        const id = nextId();
        c.prep?.(a, id);
        const was = pristine(a);
        const o = createOverlay({ layout, theme: "dark", stats: false, lang: "en", ...c.opts });
        await c.run(o, id, a, layout);
        getLayer().flush();
        if (c.marks) assert.ok(marked() > 0, "marks are registered in the post's text");
        assertUntouched(a, was, "after the renders");
        // a re-render and one tick change nothing either
        ticks.forEach((fn) => fn());
        getLayer().flush();
        assertUntouched(a, was, "after a tick");
        // U5
        o.remove(id);
        getLayer().flush();
        assert.equal(pageHtml(a), was.outer, "after remove()");
        assert.equal(marked(), 0, "no mark of the removed post");
        assert.ok(!a.hasAttribute("data-fedo-collapsed"));
        for (const tag of ["fedo-overlay", "fedo-block", "fedo-veil"]) assert.equal(layerBoxes(tag, id).length, 0, `no ${tag} of the removed post`);
        assert.equal(document.querySelectorAll("fedo-layer > *").length, 0, "no box at all (this page has one post)");
        const id2 = nextId();
        await c.run(o, id2, a, layout);
        o.clear();
        assert.equal(pageHtml(a), was.outer, "after clear()");
        assert.equal(marked(), 0, "no mark left after clear()");
        assert.equal(document.querySelectorAll("fedo-layer > *").length, 0, "the layer is empty after clear()");
        assert.equal(oursInside(document.body), 0, "no fixed panel left after clear()");
        ticks.length = 0;
      });
    }
  });
}

// ── U6 ───────────────────────────────────────────────────────────────────────────────────
test("U6: ten re-renders, a layout switch and a re-mount on a new element: exactly one tab box per item", () => {
  const a = mountPost("logged-in");
  const wasA = a.outerHTML;
  const id = nextId();
  const o = createOverlay({ layout: "strip", theme: "dark", stats: false, lang: "en", prefs: { topPill: false } });
  const result = { ...loud, itemId: id, claims: claims(id) };
  o.render(id, a, { status: "pending" });
  for (let i = 0; i < 10; i++) o.render(id, a, { status: "done", result });
  assert.equal(layerBoxes("fedo-overlay", id).length, 1);
  // a whole-page item arrives: with the pill at the top switched off (prefs.topPill false), "strip" shows as "hud" on this page;
  // it leaves again: back to the strip (U6b: the default with the pill)
  const main = document.createElement("main");
  document.body.appendChild(main);
  o.render("web:a1", main as unknown as HTMLElement, { status: "done", result: base("web:a1") });
  assert.ok(document.querySelector("fedo-hud"));
  // the result has a claim and nothing else that must be read on the post: in "hud" the check is in the card, the post gets no tab
  assert.equal(layerBoxes("fedo-overlay", id).length, 0, "hud: no tab for a claim alone (no “Fact-check” pill before the reader asked)");
  assert.equal(layerBoxes("fedo-overlay", "web:a1").length, 0, "a whole-page item gets no tab");
  o.remove("web:a1");
  assert.equal(document.querySelector("fedo-hud"), null);
  assert.equal(layerBoxes("fedo-overlay", id).length, 1);
  assert.ok(tabRoot(a)!.querySelector("[data-toggle]"), "the summary line is back");
  // the page rebuilt the post's element
  const b = mountPost("logged-in");
  o.render(id, b, { status: "done", result });
  assert.equal(layerBoxes("fedo-overlay", id).length, 1);
  assert.equal(document.querySelectorAll("fedo-layer > fedo-overlay").length, 1);
  assert.equal(pageHtml(a), wasA, "the old element is as the page left it");
  assert.equal(b.dataset.fedoId, id);
  o.clear();
});

test("U6b: default strip with the pill: a whole-page item gets no tab, the other post keeps its tab and [data-toggle], no fedo-hud, the page is untouched", () => {
  const a = mountPost("logged-in");
  const main = document.createElement("main");
  main.innerHTML = "<p>The article as the page owns it.</p>";
  document.body.appendChild(main);
  const was = pristine(a);
  const wasMain = pageHtml(main);
  const id = nextId();
  const o = createOverlay({ layout: "strip", theme: "dark", stats: false, lang: "en" });
  const result = { ...loud, itemId: id, claims: claims(id) };
  o.render(id, a, { status: "pending" });
  o.render(id, a, { status: "done", result });
  o.render("web:a6b", main as unknown as HTMLElement, { status: "done", result: base("web:a6b") });
  getLayer().flush();
  assert.equal(layerBoxes("fedo-overlay", "web:a6b").length, 0, "a whole-page item gets no tab");
  assert.equal(layerBoxes("fedo-overlay", id).length, 1, "the other post keeps its tab");
  assert.ok(tabRoot(a)!.querySelector("[data-toggle]"), "and its summary line");
  assert.equal(document.querySelector("fedo-hud"), null, "no card opens by itself");
  assert.equal(document.querySelectorAll("fedo-top").length, 1, "the pill at the top, once");
  assertUntouched(a, was, "U6b");
  assert.equal(pageHtml(main), wasMain, "the whole page's element: only data-fedo-* attributes differ");
  assert.equal(oursInside(main), 0, "nothing of ours in it");
  o.clear();
  assert.equal(oursInside(document.body), 0, "no pill left after clear()");
});

// ── U7 ───────────────────────────────────────────────────────────────────────────────────
test("U7: a click on the tab, the cover or a badge never reaches the post, its link wrapper or the document; a source link in the fact-check card is not prevented", async () => {
  const a = mountPost("logged-out");
  const wrapper = a.parentElement!;
  assert.equal(wrapper.getAttribute("role"), "link");
  const seen: string[] = [];
  a.addEventListener("click", () => seen.push("article"));
  wrapper.addEventListener("click", () => seen.push("wrapper"));
  const onDoc = () => seen.push("document");
  document.addEventListener("click", onDoc);
  const o = createOverlay({ layout: "strip", theme: "dark", stats: false, lang: "en", ...fcOpts });
  try {
    const id = nextId();
    o.render(id, a, { status: "done", result: { ...loud, itemId: id, claims: claims(id), media: [media({ label: "likely_ai", provider: "platform-label", aiScore: 1 })] } });
    const tabHost = boxOf(a, "fedo-overlay")!;
    for (const type of ["click", "mousedown", "pointerdown", "touchstart"]) tabHost.dispatchEvent(new window.Event(type, { bubbles: true }));
    assert.deepEqual(seen, [], "tab");
    const badge = layerBoxes("fedo-media", id)[0] ?? document.querySelector("fedo-layer > fedo-media");
    assert.ok(badge, "a badge box exists for the platform label (ui/media-banner.ts draws it in the layer)");
    click(badge);
    assert.deepEqual(seen, [], "badge");
    // the source link inside an open fact-check card must open: nobody calls preventDefault
    click(tabRoot(a)!.querySelector("[data-fc-check]"));
    await wait();
    const link = tabRoot(a)!.querySelector(".fc-src a[href]");
    assert.equal(link?.getAttribute("href"), "https://example.org/report");
    assert.equal(click(link).defaultPrevented, false, "a click on the source link");
    assert.equal(click(tabHost).defaultPrevented, false, "the same click when it reaches the tab host");
    assert.deepEqual(seen, []);
    // the cover
    const id2 = nextId();
    const b = mountPost("logged-out");
    const seen2: string[] = [];
    b.addEventListener("click", () => seen2.push("article"));
    b.parentElement!.addEventListener("click", () => seen2.push("wrapper"));
    o.render(id2, b, { status: "done", result: base(id2, { link: scam() }) });
    const coverHost = boxOf(b, "fedo-block")!;
    assert.equal(click(coverHost).defaultPrevented, false);
    click(coverHost.shadowRoot!.querySelector(".block"));
    assert.deepEqual([...seen, ...seen2], [], "cover");
    // and the listeners do work: a click on the post itself is seen
    click(b.querySelector("div"));
    assert.deepEqual(seen2, ["article", "wrapper"]);
    assert.deepEqual(seen, ["document"]);
  } finally {
    document.removeEventListener("click", onDoc);
    o.clear();
  }
});

// ── U8 ───────────────────────────────────────────────────────────────────────────────────
test("U8: every page-level rule of ours is a ::highlight(fedo-…) rule: nothing of ours styles a page element", () => {
  const a = mountPost("logged-in");
  const o = createOverlay({ layout: "strip", theme: "dark", stats: false, lang: "en", prefs: { marks: "always" } });
  const id = nextId(), id2 = nextId();
  o.render(id, a, { status: "done", result: { ...loud, itemId: id, link: scam() } });
  o.render(id2, a, { status: "done", result: { ...loud, itemId: id2, signals: [{ key: "fear_framing", score: 0.9, evidence: "destroying our country" }] } });
  const texts = [
    ...[...document.querySelectorAll("style[data-fedo-style]")].map((s) => s.textContent ?? ""),
    ...sheets.map((s) => s.text),
  ];
  const ONLY_HIGHLIGHTS = /^(::highlight\(fedo-[a-z-]+\)\{[^}]*\})*$/;
  for (const css of texts) assert.match(css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, ""), ONLY_HIGHLIGHTS);
  assert.equal(document.querySelector('style[data-fedo-style="collapse"]'), null, "the collapse rule of round 1 is gone");
  assert.ok(!texts.some((css) => css.includes("data-fedo-collapsed")), "no rule hangs on the collapsed marker");
  // every <style> of ours in the page is one of those sheets (the shadow roots carry their own)
  for (const s of document.querySelectorAll("style")) assert.ok(s.hasAttribute("data-fedo-style"), "a page-level <style> without our marker");
  o.clear();
});

// ── U9 ───────────────────────────────────────────────────────────────────────────────────
test("U9: the tab is ONE line: no line break, one summary; in a narrow tab the must-read chips keep their full text and come first", () => {
  for (const width of [600, 300]) {
    for (const c of CASES.filter((x) => !x.name.startsWith("fact-check"))) {
      const a = mountPost("logged-in", width);
      const o = createOverlay({ layout: "strip", theme: "dark", stats: false, lang: "en", ...c.opts });
      void c.run(o, nextId(), a, "strip");
      const root = tabRoot(a);
      if (root) {
        assert.equal(root.querySelectorAll("br").length, 0, `${c.name}: no line break`);
        assert.ok(root.querySelectorAll(".strip").length <= 1, `${c.name}: one summary at most`);
        assert.ok(root.querySelectorAll(".view > .bar, .view > .strip").length <= 1, `${c.name}: one pill`);
        assert.equal(boxOf(a, "fedo-overlay")!.hasAttribute("data-compact"), width < 360, `${c.name}: compact form`);
      }
      o.clear();
    }
  }
  const a = mountPost("logged-in", 300);
  // Cloud mode: the strip line carries the "Fact-check" button (in Local mode it is only in Details)
  const o = createOverlay({ layout: "strip", theme: "dark", stats: false, lang: "en", minScore: 0.5, cloud: true, prefs: { slopMode: "label" } });
  const id = nextId();
  o.render(id, a, { status: "done", result: base(id, {
    overall: { level: "medium", score: 0.6 }, coverage: "text_only", claims: claims(id), link: scam({ action: "hint" }), slop: notice(),
    ad: { kind: "hidden", pattern: "personal_recommendation", evidence: "Use my code GLOW20", provider: "rules" },
    signals: [{ key: "possible_ai_slop", score: 0.9 }, { key: "fear_framing", score: 0.8 }, { key: "political_content", score: 0.9 }],
  }) });
  const root = tabRoot(a)!;
  const host = boxOf(a, "fedo-overlay")!;
  assert.ok(host.hasAttribute("data-compact"));
  const bar = root.querySelector(".view > .bar")!;
  const kids = [...bar.children];
  const at = (sel: string) => kids.indexOf(bar.querySelector(sel)!);
  const strip = at(".strip");
  assert.ok(strip > 0);
  const want: [string, string][] = [['[data-chip="link"]', t("en", "block.scam.hint")], [".chip.ad.hidden", "Hidden advertising"], ["[data-fc-check]", t("en", "fc.checkPost")], ['[data-chip="slop"]', t("en", "slop.label")]];
  let last = -1;
  for (const [sel, label] of want) {
    const el = bar.querySelector(sel)!;
    assert.ok(el, sel);
    assert.equal(text(el), label, `${sel}: the full text`);
    assert.ok(el.classList.contains("keep"), `${sel}: class keep`);
    assert.ok(at(sel) > last && at(sel) < strip, `${sel}: in order, before the summary`);
    last = at(sel);
  }
  const labels = text(bar.querySelector(".strip .labs"));
  assert.ok(labels.includes("Fear framing"));
  assert.ok(!labels.includes(t("en", "label.possible_ai_slop")) && !/slop|AI/i.test(labels), "the pattern is not named twice");
  assert.equal(bar.querySelectorAll(".low").length, 1, "the quiet tags sit in one wrapper");
  assert.ok(at(".low") > strip);
  assert.ok(text(bar.querySelector(".low")).includes(t("en", "tag.textOnly")));
  assert.equal(bar.querySelector(".strip .topic"), null, "no quiet tag inside the summary");
  // the tab's accessible name says which post it belongs to
  o.render(id, a, { status: "done", result: base(id), meta: { handle: "example", text: "They are destroying our country, wake up before it is too late." } });
  // … AND the result: an aria-label replaces the content as the accessible name (these two lines pinned the label without the
  // result; review finding strip-aria-label-hides-result)
  o.render(id, a, { status: "done", result: base(id), meta: { handle: "example", text: "They are destroying our country, wake up before it is too late." } });
  assert.equal(tabRoot(a)!.querySelector("[data-toggle]")!.getAttribute("aria-label"), "Contra result for the post by @example: They are destroying our country, wake up. No strong signals");
  o.render(id, a, { status: "done", result: base(id) });
  assert.equal(tabRoot(a)!.querySelector("[data-toggle]")!.getAttribute("aria-label"), `${t("en", "tab.aria")}. ${t("en", "focus.clean")}`);
  // a loud result: the technique names and their values, the "+N", nothing but text
  o.render(id, a, { status: "done", result: { ...loud, itemId: id }, meta: { handle: "example", text: 'A "quoted" <b>post</b>' } });
  const toggle = tabRoot(a)!.querySelector("[data-toggle]")!;
  const name = toggle.getAttribute("aria-label")!;
  assert.ok(name.startsWith('Contra result for the post by @example: A "quoted" <b>post</b>. Fear framing 91%, '), name);
  assert.match(name, / \+\d+$/);
  assert.equal(toggle.querySelector("b")!.parentElement!.className, "lab", "the meta text never becomes markup");
  assert.equal(tabRoot(a)!.querySelectorAll("[data-toggle]").length, 1, "the attribute did not break out of its quotes");
  o.clear();
});

test("the pill carries its own opaque background and text colour (readable on any page: live finding on a dark teaser picture)", () => {
  const rule = /:host\(\[data-layer="tab"\]\) \.view > \.strip, :host\(\[data-layer="tab"\]\) \.view > \.bar \{([^}]*)\}/.exec(OVERLAY_CSS);
  assert.ok(rule, "the pill rule exists");
  assert.match(rule![1]!, /background:\s*var\(--surface\)/);
  assert.match(rule![1]!, /(^|[;\s])color:\s*var\(--ink\)/);
  assert.match(rule![1]!, /height:\s*20px/);
  assert.match(rule![1]!, /white-space:\s*nowrap/);
  // the boxes under the pill and the cover are opaque too
  assert.match(OVERLAY_CSS, /:host\(\[data-layer="tab"\]\) \.chipbox \{[^}]*background:\s*var\(--surface\);[^}]*color:\s*var\(--ink\)/);
  assert.match(OVERLAY_CSS, /:host\(\[data-layer="cover"\]\) \.block \{[^}]*background:\s*var\(--surface\);[^}]*color:\s*var\(--ink\)/);
  const a = mountPost("logged-out");
  const o = createOverlay({ layout: "strip", theme: "dark", stats: false, lang: "en" });
  const id = nextId();
  o.render(id, a, { status: "done", result: base(id) });
  const host = boxOf(a, "fedo-overlay")!;
  assert.equal(host.dataset.layer, "tab");
  assert.equal(host.dataset.theme, "dark", "the tokens come from the host's own theme attribute");
  assert.ok(host.shadowRoot!.querySelector("style")!.textContent!.includes(rule![0]!));
  o.clear();
});

// ── U10 ──────────────────────────────────────────────────────────────────────────────────
test("U10: a press outside folds the fact-check card (one request in total); the button brings it back; only the card's own x deletes the result", async () => {
  let asked = 0;
  const a = mountPost("logged-in");
  const o = createOverlay({ layout: "strip", theme: "dark", stats: false, lang: "en", cloud: true, actions: { factCheck: async () => { asked++; return fcResult; } } });
  const id = nextId();
  o.render(id, a, { status: "done", result: { ...loud, itemId: id, claims: claims(id) } });
  click(tabRoot(a)!.querySelector("[data-fc-check]"));
  await wait();
  assert.ok(tabRoot(a)!.querySelector(".under .fc"), "the card is open");
  assert.equal(tabRoot(a)!.querySelector("[data-fc-check]"), null);
  // a press inside the layer is not "outside"
  boxOf(a, "fedo-overlay")!.dispatchEvent(new window.Event("pointerdown", { bubbles: true }));
  assert.ok(tabRoot(a)!.querySelector(".under .fc"));
  pressOutside();
  assert.equal(tabRoot(a)!.querySelector(".fc"), null, "folded");
  const unfold = tabRoot(a)!.querySelector("[data-fc-unfold]")!;
  assert.equal(text(unfold), t("en", "fc.showResult"));
  assert.ok(unfold.classList.contains("keep"));
  click(unfold, false);
  assert.ok(tabRoot(a)!.querySelector(".under .fc"), "the card is back");
  assert.match(text(tabRoot(a)!.querySelector(".fc")), /Sources differ/);
  assert.equal(asked, 1, "no second request");
  // Escape folds it too
  window.dispatchEvent(Object.assign(new window.Event("keydown"), { key: "Escape" }));
  assert.ok(tabRoot(a)!.querySelector("[data-fc-unfold]"));
  click(tabRoot(a)!.querySelector("[data-fc-unfold]"), false);
  // the card's own x deletes the result: the plain button is back
  click(tabRoot(a)!.querySelector("[data-fc-close]"));
  assert.equal(tabRoot(a)!.querySelector(".fc"), null);
  assert.equal(tabRoot(a)!.querySelector("[data-fc-unfold]"), null);
  assert.equal(text(tabRoot(a)!.querySelector("[data-fc-check]")), t("en", "fc.checkPost"));
  assert.equal(asked, 1);
  o.clear();
});

test("only ONE tab is open: opening the panel of a second post closes the first; a press outside closes all", () => {
  document.body.innerHTML = VARIANTS["logged-in"] + VARIANTS["logged-out"];
  const [a, b] = [...document.body.querySelectorAll("article")] as unknown as HTMLElement[];
  stub(a!, { left: 0, top: 0, width: 600, height: 300 });
  stub(b!, { left: 0, top: 320, width: 600, height: 300 });
  const o = createOverlay({ layout: "strip", theme: "dark", stats: false, lang: "en" });
  const ida = nextId(), idb = nextId();
  o.render(ida, a!, { status: "done", result: { ...loud, itemId: ida } });
  o.render(idb, b!, { status: "done", result: base(idb, { link: scam({ action: "hint" }) }) });
  click(tabRoot(a!)!.querySelector("[data-toggle]"));
  assert.ok(tabRoot(a!)!.querySelector(".panel"));
  getLayer().flush();
  assert.equal(boxOf(a!, "fedo-overlay")!.style.getPropertyValue("z-index"), "3", "an open tab paints above the others");
  click(tabRoot(b!)!.querySelector('[data-chip="link"]'));
  assert.ok(tabRoot(b!)!.querySelector(".chipbox"));
  assert.equal(tabRoot(a!)!.querySelector(".panel"), null, "the first tab closed");
  getLayer().flush();
  assert.equal(boxOf(a!, "fedo-overlay")!.style.getPropertyValue("z-index"), "2");
  pressOutside();
  assert.equal(tabRoot(b!)!.querySelector(".chipbox"), null);
  o.clear();
});
