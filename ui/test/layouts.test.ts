/**
 * The v0.3 layouts in a fake DOM (linkedom): buddy quiet / speaking / dismissed, focus → collapse into the buddy,
 * the floating fact-check card, and the AI-picture badge (a box in the page layer; a recording fake layer stands in).
 * The opt-in layouts stay quiet: no bubble for a video Contra can never hear, no "Fact-check" pill on posts before the reader asked,
 * no rebuild of the top-right card for other posts, and its list does not scroll the page behind it.
 *   node --import tsx --test ui/test/*.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { FIXTURE_RESULTS, type AnalysisResult, type FactCheckResult } from "@contracts";
import { fakeLayer, installDom, tabRoot } from "./dom-env";

const { window, document } = installDom();
const g = globalThis as Record<string, unknown>;
g.CSS = { escape: (s: string) => s.replace(/["\\]/g, "\\$&") };
const { createOverlay } = await import("../index");
const { OVERLAY_CSS } = await import("../styles");
const { t } = await import("../i18n");

const loud = FIXTURE_RESULTS.find((r) => r.itemId === "x:1001")!;
const quiet: AnalysisResult = { itemId: "x:5", source: "local", latencyMs: 1, overall: { level: "none", score: 0 }, signals: [{ key: "fear_framing", score: 0.1 }] };
const click = (el: Element | null | undefined) => { assert.ok(el, "element exists"); el!.dispatchEvent(new window.Event("click", { bubbles: true })); };
/** a click as a reader sends it (a fact-check starts only on a trusted click) */
const press = (el: Element | null | undefined) => { assert.ok(el, "element exists"); const ev = new window.Event("click", { bubbles: true }); Object.defineProperty(ev, "isTrusted", { value: true }); el!.dispatchEvent(ev); };
const esc = () => { const ev = new window.Event("keydown"); Object.defineProperty(ev, "key", { value: "Escape" }); window.dispatchEvent(ev); };
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
function post() {
  document.body.innerHTML = "";
  const a = document.createElement("article");
  a.innerHTML = `<div class="author">Name <span class="handle">@handle</span></div><div class="text">post text</div>`;
  document.body.appendChild(a);
  return a as unknown as HTMLElement;
}
const shadow = (sel: string) => document.querySelector(sel)?.shadowRoot ?? null;

test("buddy: quiet post → only the orb, nothing to read; the counter says how many were checked", () => {
  const o = createOverlay({ layout: "buddy", theme: "dark", stats: false, lang: "en" });
  o.render("x:5", post(), { status: "done", result: quiet });
  const root = shadow("fedo-buddy")!;
  assert.ok(root, "buddy host is on the page");
  assert.equal(root.querySelector(".bubble"), null);
  assert.equal(root.querySelector(".count")!.textContent, "✓ 1 checked");
  assert.equal(root.querySelector("[data-orb]")!.getAttribute("data-ring"), "quiet");
  assert.equal(document.querySelector("fedo-overlay"), null, "nothing under the post");
  o.clear();
  assert.equal(document.querySelector("fedo-buddy"), null);
});

test("buddy: speaks one sentence for a loud post, Esc dismisses it, the orb brings it back", async () => {
  const o = createOverlay({ layout: "buddy", theme: "dark", stats: false, lang: "de", features: { factCheck: true, mediaCheck: true, reddit: true, facebook: false, instagram: false, webPages: true, calibration: false } });
  o.render("x:1001", post(), { status: "done", result: loud });
  const root = shadow("fedo-buddy")!;
  assert.equal(root.querySelector(".say")!.textContent, "Hier wird mit Angst gearbeitet · 91 %");
  assert.equal(root.querySelector("[data-orb]")!.getAttribute("data-group"), "rhetoric");
  esc();
  assert.ok(root.querySelector(".bubble.out"), "fades out");
  await tick(200);
  assert.equal(root.querySelector(".bubble"), null);
  // re-rendering the same post (live update) does not bring a dismissed bubble back
  o.render("x:1001", document.querySelector("article") as unknown as HTMLElement, { status: "done", result: loud });
  assert.equal(root.querySelector(".bubble"), null);
  click(root.querySelector("[data-orb]"));
  assert.ok(root.querySelector(".bubble .say"));
  click(root.querySelector("[data-bwhy]"));
  assert.ok(root.querySelector(".bview .panel"), "Why? opens the panel content");
  o.clear();
});

test("buddy: the polite live region announces the sentence", async () => {
  const o = createOverlay({ layout: "buddy", theme: "dark", stats: false, lang: "en" });
  o.render("x:1001", post(), { status: "done", result: loud });
  await tick(80);
  const live = document.querySelector("fedo-live")!;
  assert.equal(live.getAttribute("aria-live"), "polite");
  assert.equal(live.textContent, "This post uses fear framing · 91%");
  o.clear();
});

test("focus: full panel with every technique, collapses into the buddy and opens again", () => {
  const o = createOverlay({ layout: "focus", theme: "light", stats: false, lang: "en" });
  o.render("x:1001", post(), { status: "done", result: { ...loud, topics: [{ key: "migration", score: 0.7 }, { key: "politics", score: 0.6 }, { key: "economy", score: 0.5 }] } });
  const root = shadow("fedo-focus")!;
  assert.match(root.innerHTML, /All techniques/);
  assert.equal(root.querySelectorAll(".row").length, 5);
  assert.deepEqual([...root.querySelectorAll(".tags .topic")].map((x) => x.textContent), ["Migration", "Politics"], "top 2 topics");
  assert.ok(root.querySelector(".rline"), "research lines are visible");
  click(root.querySelector("[data-collapse]"));
  assert.equal(document.querySelector("fedo-focus"), null);
  const buddy = shadow("fedo-buddy")!;
  click(buddy.querySelector("[data-orb]"));
  assert.ok(document.querySelector("fedo-focus"), "the orb opens the big view again");
  assert.equal(document.querySelector("fedo-buddy"), null);
  o.clear();
});

test("fact-check: local mode explains, cloud mode shows pending then the verdict", async () => {
  const local = createOverlay({ layout: "hud", theme: "dark", stats: false, lang: "en", cloud: false });
  post();
  local.showFactCheck!({ claim: "The vote was 31 to 12." });
  assert.match(shadow("fedo-factcheck")!.innerHTML, /only run in Cloud mode/);
  esc();
  assert.equal(document.querySelector("fedo-factcheck"), null, "Esc closes it");
  local.clear();

  let answer!: (r: FactCheckResult) => void;
  const o = createOverlay({ layout: "hud", theme: "dark", stats: false, lang: "en", cloud: true, actions: { factCheck: () => new Promise((r) => (answer = r)) } });
  o.showFactCheck!({ claim: "The vote was 31 to 12." });
  const root = shadow("fedo-factcheck")!;
  assert.match(root.innerHTML, /Searching sources/);
  assert.match(root.innerHTML, /15 s left/);
  answer({ claim: "c", verdict: "disputed", confidence: 0.55, summary: "Two sources disagree.", sources: [{ title: "A", url: "https://example.org/a" }], checkedAt: 0, latencyMs: 2000, status: "web" });
  await tick();
  assert.match(root.innerHTML, /Disputed/);
  assert.match(root.innerHTML, /How sure the AI is: 55% \(a rough estimate\)/);
  assert.match(root.innerHTML, /rel="noopener noreferrer"/);
  click(root.querySelector("[data-fc-close]"));
  assert.equal(document.querySelector("fedo-factcheck"), null, "one click closes it");
  o.clear();
});

test("fact-check: claims get a Check button in the panel only when the feature is on", () => {
  const withClaim = { ...loud, claims: [{ id: "x:1001#0", text: "Crime is up 300%", score: 0.9 }] };
  for (const factCheck of [true, false]) {
    const o = createOverlay({ layout: "hud", theme: "dark", stats: false, lang: "en", cloud: true, prefs: { hudFolded: false }, features: { factCheck, mediaCheck: true, reddit: true, facebook: false, instagram: false, webPages: true, calibration: false } });
    o.render("x:1001", post(), { status: "done", result: withClaim });
    assert.equal(!!shadow("fedo-hud")!.querySelector("[data-fc-check]"), factCheck);
    o.clear();
  }
});

// rewritten in round 2 (was: a <fedo-media> pill inside the post for every estimate, falling back to a row at the top of the post)
test("AI badge: a box in the layer for the platform's label, on the picture; none for a single model estimate, none without a picture, gone when off or dismissed", async () => {
  const raf = g.requestAnimationFrame;
  g.requestAnimationFrame = (cb: () => void) => { cb(); return 0; };
  const features = (mediaCheck: boolean) => ({ factCheck: true, mediaCheck, reddit: true, facebook: false, instagram: false, webPages: true, calibration: false });
  const withPicture = () => {
    const a = post();
    a.insertAdjacentHTML("beforeend", `<div class="media"><img id="pic"></div>`);
    (a.querySelector("#pic") as unknown as { getBoundingClientRect: unknown }).getBoundingClientRect = () => ({ top: 40, left: 10, width: 400, height: 240, right: 410, bottom: 280, x: 10, y: 40 });
    return a;
  };
  const fact = { ...quiet, media: [{ mediaIndex: 0, type: "image" as const, aiScore: 1, label: "likely_ai" as const, provider: "platform-label" as const }] };
  const estimate = { ...quiet, media: [{ mediaIndex: 0, type: "image" as const, aiScore: 0.91, label: "likely_ai" as const, reason: "smooth textures", provider: "detector" as const }] };
  try {
    for (const mediaCheck of [true, false]) {
      const layer = fakeLayer();
      const o = createOverlay({ layout: "hud", theme: "dark", stats: false, lang: "en", layer, features: features(mediaCheck) });
      const a = withPicture();
      const before = a.innerHTML;
      o.render("x:5", a, { status: "done", result: fact });
      const box = layer.boxes.get("badge:x:5#0");
      assert.equal(!!box, mediaCheck);
      assert.equal(a.innerHTML, before, "nothing is put into the post");
      assert.equal(a.querySelector("fedo-media"), null);
      if (box) {
        assert.deepEqual([box.spec.kind, box.spec.target, box.spec.owner, box.spec.post], ["badge", a.querySelector("#pic"), "x:5", a]);
        const root = box.node.shadowRoot!;
        assert.equal(root.querySelector(".mpill .mt")!.textContent!.trim(), "AI · label", "the short text on the picture");
        assert.equal(root.querySelector(".mpill")!.getAttribute("aria-label"), "Labelled as AI by the platform. Show details", "the full phrase for a screen reader");
        assert.match(root.innerHTML, /The platform's label also covers content that was edited with AI\./);
        click(root.querySelector(".mx"));
        assert.ok(!layer.has("badge:x:5#0"), "one click hides it");
        o.render("x:5", a, { status: "done", result: fact });
        assert.ok(!layer.has("badge:x:5#0"), "and it stays hidden for this post");
      }
      o.clear();
      layer.destroy();
    }
    // one look of a detector or model (also when it arrives as "likely_ai"): no badge any more, with or without the reader's switch
    for (const aiEstimateBadge of [false, true]) {
      const layer = fakeLayer();
      const o = createOverlay({ layout: "hud", theme: "dark", stats: false, lang: "en", layer, prefs: { aiEstimateBadge }, features: features(true) });
      const a = withPicture();
      o.render("x:6", a, { status: "done", result: { ...estimate, itemId: "x:6" } });
      assert.equal(layer.boxes.size, 0, `switch ${aiEstimateBadge}: a single look gets no badge`);
      // two looks that agree: a badge only with the experimental switch
      o.render("x:6", a, { status: "done", result: { ...estimate, itemId: "x:6", media: [{ ...estimate.media[0]!, looks: 2, second: "vision" }] } });
      assert.equal(layer.has("badge:x:6#0"), aiEstimateBadge);
      if (aiEstimateBadge) assert.equal(layer.boxes.get("badge:x:6#0")!.node.shadowRoot!.querySelector(".mpill .mt")!.textContent!.trim(), "AI? · estimate");
      o.clear();
      layer.destroy();
    }
    // no picture element to sit on: no badge at all (round 1 prepended a row to the post)
    const layer = fakeLayer();
    const o = createOverlay({ layout: "hud", theme: "dark", stats: false, lang: "en", layer, features: features(true) });
    const a = post();
    const before = a.innerHTML;
    o.render("x:7", a, { status: "done", result: { ...fact, itemId: "x:7" } });
    assert.equal(layer.boxes.size, 0);
    assert.equal(a.innerHTML, before);
    o.clear();
    layer.destroy();
  } finally {
    g.requestAnimationFrame = raf;
  }
});

// ── the opt-in layouts stay quiet ────────────────────────────────────────────────────────
test("buddy: a video Contra can never hear (Local mode, not set up, daily limit, this browser) opens no bubble; a reason about this video still does, once", () => {
  for (const reason of ["local", "setup", "limit", "browser"] as const) {
    const o = createOverlay({ layout: "buddy", theme: "dark", stats: false, lang: "en" });
    const id = `x:quietvideo-${reason}`;
    o.render(id, post(), { status: "done", result: { ...quiet, itemId: id }, progress: { phase: "unavailable", coveredSec: 0, reason } });
    const root = shadow("fedo-buddy")!;
    assert.equal(root.querySelector(".bubble"), null, `${reason}: no bubble`);
    // the reader asks with the orb: the sentence is there, as the bubble's quiet second line
    click(root.querySelector("[data-orb]"));
    assert.equal(root.querySelector(".bubble .say")!.textContent, t("en", "buddy.quiet"));
    assert.equal(root.querySelector(".bubble .vnote")!.textContent, t("en", `video.${reason === "browser" ? "unavailable" : reason}`), `${reason}: reachable on request`);
    o.clear();
  }
  const o = createOverlay({ layout: "buddy", theme: "dark", stats: false, lang: "en" });
  o.render("x:protected", post(), { status: "done", result: { ...quiet, itemId: "x:protected" }, progress: { phase: "unavailable", coveredSec: 0, reason: "protected" } });
  const root = shadow("fedo-buddy")!;
  assert.equal(root.querySelector(".bubble .say")!.textContent, t("en", "video.protected"), "about this video: said once");
  assert.equal(root.querySelectorAll(".bubble").length, 1);
  o.clear();
});

test("“Fact-check” before the reader asked: only in the strip line in Cloud mode; hud, buddy and focus get no tab for it; an asked check keeps its folded button everywhere", () => {
  const claimed = (id: string): AnalysisResult => ({ ...loud, itemId: id, claims: [{ id: `${id}#0`, text: "Crime is up 300%", score: 0.9 }] });
  for (const layout of ["hud", "buddy", "focus"] as const) {
    for (const cloud of [false, true]) {
      const layer = fakeLayer();
      const id = `x:fc-${layout}-${cloud}`;
      const o = createOverlay({ layout, theme: "dark", stats: false, lang: "en", cloud, layer, prefs: { hudFolded: false } });
      o.render(id, post(), { status: "done", result: claimed(id) });
      assert.ok(!layer.has(`tab:${id}`), `${layout} cloud ${cloud}: no tab on the post`);
      o.clear();
      layer.destroy();
    }
  }
  // strip: the line carries the button only in Cloud mode; Details keep their Check button in both modes
  for (const cloud of [false, true]) {
    const o = createOverlay({ layout: "strip", theme: "dark", stats: false, lang: "en", cloud, prefs: { fullLine: true } });
    const a = post();
    const id = `x:fc-strip-${cloud}`;
    o.render(id, a, { status: "done", result: claimed(id) });
    assert.equal(!!tabRoot(a)!.querySelector(".view > .bar > [data-fc-check]"), cloud, `strip cloud ${cloud}: the line's button`);
    click(tabRoot(a)!.querySelector("[data-toggle]"));
    assert.ok(tabRoot(a)!.querySelector(".panel .claims [data-fc-check]"), `strip cloud ${cloud}: Details keep it`);
    o.clear();
  }
  // a check the reader asked (here in Local mode: the card explains Cloud mode) folds into "Fact-check: result" in every layout
  const ask: Record<string, (a: HTMLElement) => void> = {
    strip: (a) => { click(tabRoot(a)!.querySelector("[data-toggle]")); press(tabRoot(a)!.querySelector(".panel .claims [data-fc-check]")); },
    hud: () => press(shadow("fedo-hud")!.querySelector(".claims [data-fc-check]")),
    focus: () => press(shadow("fedo-focus")!.querySelector(".claims [data-fc-check]")),
    buddy: () => press(shadow("fedo-buddy")!.querySelector("[data-bclaim]")),
  };
  for (const layout of ["strip", "hud", "buddy", "focus"] as const) {
    const o = createOverlay({ layout, theme: "dark", stats: false, lang: "en", cloud: false, prefs: { hudFolded: false } });
    const a = post();
    const id = `x:fc-asked-${layout}`;
    o.render(id, a, { status: "done", result: claimed(id) });
    ask[layout]!(a);
    o.render(id, a, { status: "done", result: claimed(id) });
    // a press outside folds an open check (the result is kept)
    document.body.dispatchEvent(new window.Event("pointerdown", { bubbles: true }));
    const unfold = tabRoot(a)?.querySelector("[data-fc-unfold]");
    assert.ok(unfold, `${layout}: the folded check is on the post`);
    assert.equal(unfold!.textContent, t("en", "fc.showResult"));
    o.clear();
  }
});

test("hud: another post's result changes only the card's counter; the card of the post in view is not rebuilt (a button under the pointer stays the same node)", () => {
  let report!: (recs: { target: Element; isIntersecting: boolean; intersectionRatio: number }[]) => void;
  g.IntersectionObserver = class { constructor(f: typeof report) { report = f; } observe() {} unobserve() {} };
  try {
    const o = createOverlay({ layout: "hud", theme: "dark", stats: false, lang: "en", prefs: { hudFolded: false } });
    document.body.innerHTML = "";
    const [a, b] = ["a", "b"].map(() => { const el = document.createElement("article"); el.innerHTML = `<div class="text">t</div>`; document.body.appendChild(el); return el as unknown as HTMLElement; });
    o.render("x:hud-a", a!, { status: "done", result: { ...loud, itemId: "x:hud-a" } });
    report([{ target: a!, isIntersecting: true, intersectionRatio: 1 }]);
    const root = shadow("fedo-hud")!;
    const button = root.querySelector('.view [data-why="fear_framing"]')!;
    assert.ok(button, "a row of the open card");
    const view = root.querySelector(".view")!.innerHTML;
    const who = root.querySelector("[data-who]")!.innerHTML;
    assert.equal(root.querySelector("[data-count]")!.textContent, t("en", "hud.analyzed", { n: 1 }));
    o.render("x:hud-b", b!, { status: "pending" });
    o.render("x:hud-b", b!, { status: "done", result: { ...quiet, itemId: "x:hud-b" } });
    assert.equal(root.querySelector('.view [data-why="fear_framing"]'), button, "the same node");
    assert.equal(root.querySelector(".view")!.innerHTML, view, "the card's view is untouched");
    assert.equal(root.querySelector("[data-who]")!.innerHTML, who);
    assert.equal(root.querySelector("[data-count]")!.textContent, t("en", "hud.analyzed", { n: 2 }), "only the counter changed");
    // the post in view itself still redraws its card
    o.render("x:hud-a", a!, { status: "done", result: { ...loud, itemId: "x:hud-a", overall: { level: "high", score: 0.95 } } });
    assert.notEqual(root.querySelector('.view [data-why="fear_framing"]'), button);
    o.clear();
  } finally { delete g.IntersectionObserver; }
});

test("hud: the card's list keeps the wheel to itself at its end (the page behind does not scroll)", () => {
  const at = OVERLAY_CSS.indexOf(".hud .body {");
  assert.ok(at >= 0, "the rule");
  const rule = OVERLAY_CSS.slice(at, OVERLAY_CSS.indexOf("}", at));
  assert.match(rule, /overflow-y:\s*auto/);
  assert.match(rule, /overscroll-behavior:\s*contain/);
});
