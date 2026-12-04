/**
 * The v0.3 layouts in a fake DOM (linkedom): buddy quiet / speaking / dismissed, focus → collapse into the buddy,
 * the floating fact-check card, and the AI-media pill. No layout engine here, so pills fall back to the top of the post.
 *   node --import tsx --test ui/test/*.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { FIXTURE_RESULTS, type AnalysisResult, type FactCheckResult } from "@contracts";
import { installDom } from "./dom-env";

const { window, document } = installDom();
const g = globalThis as Record<string, unknown>;
g.CSS = { escape: (s: string) => s.replace(/["\\]/g, "\\$&") };
const { createOverlay } = await import("../index");

const loud = FIXTURE_RESULTS.find((r) => r.itemId === "x:1001")!;
const quiet: AnalysisResult = { itemId: "x:5", source: "local", latencyMs: 1, overall: { level: "none", score: 0 }, signals: [{ key: "fear_framing", score: 0.1 }] };
const click = (el: Element | null | undefined) => { assert.ok(el, "element exists"); el!.dispatchEvent(new window.Event("click", { bubbles: true })); };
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
  assert.match(root.innerHTML, /Confidence 55% \(not calibrated yet\)/);
  assert.match(root.innerHTML, /rel="noopener noreferrer"/);
  click(root.querySelector("[data-fc-close]"));
  assert.equal(document.querySelector("fedo-factcheck"), null, "one click closes it");
  o.clear();
});

test("fact-check: claims get a Check button in the panel only when the feature is on", () => {
  const withClaim = { ...loud, claims: [{ id: "x:1001#0", text: "Crime is up 300%", score: 0.9 }] };
  for (const factCheck of [true, false]) {
    const o = createOverlay({ layout: "hud", theme: "dark", stats: false, lang: "en", cloud: true, features: { factCheck, mediaCheck: true, reddit: true, facebook: false, instagram: false, webPages: true, calibration: false } });
    o.render("x:1001", post(), { status: "done", result: withClaim });
    assert.equal(!!shadow("fedo-hud")!.querySelector("[data-fc-check]"), factCheck);
    o.clear();
  }
});

test("AI pill: shown with the AI banner on (top of the post when no picture matches), gone when off or dismissed", async () => {
  const raf = g.requestAnimationFrame;
  g.requestAnimationFrame = (cb: () => void) => { cb(); return 0; };
  const r = { ...quiet, media: [{ mediaIndex: 0, type: "image" as const, aiScore: 0.91, label: "likely_ai" as const, reason: "smooth textures", provider: "detector" as const }] };
  for (const mediaCheck of [true, false]) {
    const o = createOverlay({ layout: "hud", theme: "dark", stats: false, lang: "en", features: { factCheck: true, mediaCheck, reddit: true, facebook: false, instagram: false, webPages: true, calibration: false } });
    const a = post();
    o.render("x:5", a, { status: "done", result: r });
    const pill = a.querySelector("fedo-media");
    assert.equal(!!pill, mediaCheck);
    if (pill) {
      assert.equal(pill.getAttribute("data-place"), "top");
      const root = pill.shadowRoot!;
      assert.match(root.innerHTML, /Likely AI-generated <b>91%<\/b>/);
      assert.match(root.innerHTML, /A hint, not proof\./);
      click(root.querySelector(".mx"));
      assert.equal(a.querySelector("fedo-media"), null, "one click hides it");
      o.render("x:5", a, { status: "done", result: r });
      assert.equal(a.querySelector("fedo-media"), null, "and it stays hidden for this post");
    }
    o.clear();
  }
  g.requestAnimationFrame = raf;
});
