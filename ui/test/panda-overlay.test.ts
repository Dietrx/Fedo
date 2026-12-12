/**
 * The panda buddy through createOverlay() in a fake DOM (linkedom: no layout, no IntersectionObserver, so the first rendered post
 * is the post in view): only on the card pinned under the pill and only with the reader's switch (UiPrefs.pandaBuddy); never on
 * the unpinned pill, the forced top-right card or the buddy; the level of the post in view (the first look and the post on show
 * change at once); looking down while the card is open; a covered post leaves it calm; it writes nothing outside its own two
 * nodes; an open page follows the dashboard switch without a reload.
 * Tests that need the panda skip while PANDA_ON is false; the kill test runs only then.
 * Assertions compare strings and booleans, never DOM nodes.
 *   node --max-old-space-size=768 --import tsx --test ui/test/panda-overlay.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { CONTENT_FILTER, type AnalysisResult, type FilterHit } from "@contracts";
import type { UiPrefs } from "../prefs";
import { fakeLayer, installDom } from "./dom-env";

const { window, document } = installDom();
const g = globalThis as Record<string, unknown>;
g.CSS = { escape: (s: string) => s.replace(/["\\]/g, "\\$&") };
const { createOverlay } = await import("../index");
const { PANDA_ON } = await import("../panda");
const { resetFilterMemory } = await import("../filter-cover");

type Level = "none" | "medium" | "high";
const res = (id: string, level: Level): AnalysisResult => ({
  itemId: id, source: "local", latencyMs: 7, overall: { level, score: level === "high" ? 0.8 : level === "medium" ? 0.5 : 0 },
  signals: [{ key: "fear_framing", score: level === "none" ? 0.1 : 0.8, evidence: "destroying our country" }],
});
function post(): HTMLElement {
  document.body.innerHTML = "";
  const a = document.createElement("article");
  a.innerHTML = `<div class="author">Name <span class="handle">@handle</span></div><div class="text">They are destroying our country, wake up.</div>`;
  document.body.appendChild(a);
  return a as unknown as HTMLElement;
}
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
function click(el: Element | null | undefined) {
  assert.ok(el, "element exists");
  const ev = new window.Event("click", { bubbles: true });
  Object.defineProperty(ev, "isTrusted", { value: true });
  el!.dispatchEvent(ev);
}
const fixed = (sel: string) => document.querySelector(sel)?.shadowRoot ?? null;
const hudHost = () => document.querySelector("fedo-hud") as HTMLElement | null;
const panda = () => fixed("fedo-hud")?.querySelector<HTMLElement>(".pb") ?? null;
/** the card's shadow root as a list of its children: "style div.hud" without the panda */
const kids = (root: ShadowRoot | null) =>
  [...(root?.children ?? [])].map((c) => `${c.tagName.toLowerCase()}${c.className ? `.${c.className}` : ""}${c.hasAttribute("data-panda") ? "[data-panda]" : ""}`).join(" ");
const overlay = (layout: "strip" | "hud" | "buddy", prefs: Partial<UiPrefs>) =>
  createOverlay({ layout, theme: "dark", stats: false, lang: "en", layer: fakeLayer(), prefs });

test("on the card pinned under the pill, with the switch on: one panda after the card's markup, aria-hidden, nothing to focus; it shows the level of the post in view at once (first look, then the post on show); clear() takes it away", { skip: !PANDA_ON }, () => {
  const a = post();
  const o = overlay("strip", { topPinned: true, pandaBuddy: true });
  o.render("x:9901", a, { status: "pending" });
  assert.equal(!!hudHost(), true, "the pinned card");
  assert.equal(`${panda()?.dataset.level}|${panda()?.dataset.pose}`, "wait|attentive", "Contra analyses: attentive");
  o.render("x:9901", a, { status: "done", result: res("x:9901", "high") });
  assert.equal(panda()?.dataset.pose, "alert", "wide eyes at high");
  o.render("x:9901", a, { status: "done", result: res("x:9901", "none") });
  assert.equal(panda()?.dataset.pose, "calm");
  const root = fixed("fedo-hud");
  assert.equal(kids(root), "style div.hud style[data-panda] div.pb", "one style, one panda, after the card");
  assert.equal(panda()?.getAttribute("aria-hidden"), "true");
  assert.equal(root?.querySelectorAll(".pb button, .pb a, .pb [tabindex]").length, 0, "nothing to focus");
  o.clear();
  assert.equal(!!hudHost(), false);
  assert.equal(!!panda(), false);
});

test("never without the switch, never on the unpinned pill, the forced top-right card or the buddy; a press on the pill pins the card and the panda comes with it; the card's x takes both away", { skip: !PANDA_ON }, () => {
  let a = post();
  let o = overlay("strip", { topPinned: true });
  o.render("x:9902", a, { status: "done", result: res("x:9902", "medium") });
  assert.equal(!!hudHost(), true);
  assert.equal(!!panda(), false, "the switch is off (not stored = off)");
  o.clear();

  a = post();
  o = overlay("strip", { pandaBuddy: true });
  o.render("x:9903", a, { status: "done", result: res("x:9903", "medium") });
  assert.equal(!!hudHost(), false, "only the pill, no card");
  click(fixed("fedo-top")?.querySelector("[data-pill]"));
  assert.equal(!!hudHost(), true, "the press pins the card");
  assert.equal(panda()?.dataset.pose, "attentive");
  click(fixed("fedo-hud")?.querySelector("[data-unpin]"));
  assert.equal(!!hudHost(), false);
  assert.equal(!!panda(), false, "the x takes the card and the panda away");
  o.clear();

  for (const layout of ["hud", "buddy"] as const) {
    a = post();
    o = overlay(layout, { topPinned: true, pandaBuddy: true });
    o.render("x:9904", a, { status: "done", result: res("x:9904", "high") });
    assert.equal(!!panda(), false, `${layout}: no panda`);
    o.clear();
  }
});

test("the panda writes nothing outside its own two nodes: the card's host (class, inline place), the card's markup and the post are the same with and without it; the card's root differs only by style[data-panda] and div.pb", { skip: !PANDA_ON }, () => {
  const look = (id: string, pandaBuddy: boolean) => {
    const a = post();
    const o = overlay("strip", { topPinned: true, pandaBuddy });
    o.render(id, a, { status: "done", result: res(id, "high") });
    const root = fixed("fedo-hud");
    const same = (s: string) => s.split(id).join("ID");
    const out = {
      kids: kids(root),
      card: same(`${hudHost()?.className}|${hudHost()?.getAttribute("style") ?? ""}|${root?.querySelector("style")?.textContent?.length ?? 0}|${root?.querySelector(".hud")?.outerHTML ?? ""}`),
      post: same(a.outerHTML),
    };
    o.clear();
    return out;
  };
  const on = look("x:9905", true);
  const off = look("x:9915", false);
  assert.equal(off.kids, "style div.hud");
  assert.equal(on.kids, "style div.hud style[data-panda] div.pb");
  assert.equal(on.card, off.card, "the card's host and markup");
  assert.equal(on.post, off.post, "the post");
});

test("opening the card's details makes the panda look down at once; folding it looks up again", { skip: !PANDA_ON }, () => {
  const a = post();
  const o = overlay("strip", { topPinned: true, pandaBuddy: true });
  o.render("x:9906", a, { status: "done", result: res("x:9906", "medium") });
  assert.equal(panda()?.dataset.open, "0", "the card starts folded");
  click(fixed("fedo-hud")?.querySelector("[data-fold]"));
  assert.equal(panda()?.dataset.open, "1");
  click(fixed("fedo-hud")?.querySelector("[data-fold]"));
  assert.equal(panda()?.dataset.open, "0");
  o.clear();
});

test("an open page follows the dashboard switch without a reload: on -> the panda on the pinned card, off -> gone, the card stays", { skip: !PANDA_ON }, async () => {
  const listeners: ((changes: Record<string, { newValue?: unknown }>, area: string) => void)[] = [];
  let stored: Record<string, unknown> = { "fedo.ui.prefs": { topPinned: true } };
  g.chrome = {
    storage: {
      local: { get: async (k: string) => ({ [k]: stored[k] }), set: async (v: Record<string, unknown>) => { stored = { ...stored, ...v }; } },
      onChanged: { addListener: (l: (typeof listeners)[number]) => listeners.push(l), removeListener() {} },
    },
  };
  try {
    const a = post();
    const o = createOverlay({ layout: "strip", stats: false, lang: "en", layer: fakeLayer() });
    o.render("x:9907", a, { status: "done", result: res("x:9907", "high") });
    await tick();
    assert.equal(!!hudHost(), true, "the stored pin shows the card");
    assert.equal(!!panda(), false, "not switched on yet");
    const change = (prefs: Partial<UiPrefs>) => { for (const l of listeners) l({ "fedo.ui.prefs": { newValue: prefs } }, "local"); };
    change({ topPinned: true, pandaBuddy: true });
    assert.equal(panda()?.dataset.pose, "alert");
    change({ topPinned: true, pandaBuddy: false });
    assert.equal(!!panda(), false);
    assert.equal(!!hudHost(), true, "the card stays");
    o.clear();
  } finally {
    delete g.chrome;
  }
});

test("a covered post in view: the panda stays calm; it never shows the level of a post the reader's filter covered", { skip: !PANDA_ON || !CONTENT_FILTER }, () => {
  resetFilterMemory();
  const POL: FilterHit[] = [{ key: "politics", provider: "rules" }];
  const a = post();
  const o = createOverlay({ layout: "strip", theme: "dark", stats: false, lang: "en", prefs: { filters: { politics: true }, topPinned: true, pandaBuddy: true } });
  try {
    o.render("x:9908", a, { status: "done", result: { ...res("x:9908", "high"), filter: POL } });
    assert.equal(a.hasAttribute("data-fedo-collapsed"), true, "covered (the same setup as ui/test/filter-cover.test.ts test 11)");
    assert.equal(`${panda()?.dataset.level}|${panda()?.dataset.pose}`, "none|calm");
  } finally {
    o.clear();
  }
});

test("PANDA_ON = false: no panda and no panda style on the pinned card, even with the switch on", { skip: PANDA_ON }, () => {
  const a = post();
  const o = overlay("strip", { topPinned: true, pandaBuddy: true });
  o.render("x:9909", a, { status: "done", result: res("x:9909", "high") });
  assert.equal(!!hudHost(), true);
  assert.equal(kids(fixed("fedo-hud")), "style div.hud");
  o.clear();
});
