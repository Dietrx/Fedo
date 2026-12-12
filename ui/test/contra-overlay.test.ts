/**
 * Contra overlay round, in a fake DOM (linkedom, no browser, no network): what it does to you, the fact-check button under a post,
 * advertising / kind / weak-signal / one-sided chips and lines, the video state, page counts, live settings, whole-page items, the
 * compact tab; and round 2: the cover of a possible scam link and the link chip, the slop label, the calm-mode veil, re-mount and
 * detached posts, estimates that are no techniques, the item's meta, picture badges as layer boxes, the marks wiring (a fake marker).
 * The overlay keeps page-session memory at module level (counted ids, opened posts): every test uses its own item ids.
 *   node --import tsx --test ui/test/contra-overlay.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_FEATURES, FIXTURE_RESULTS, LANGS, type AnalysisResult, type LinkReason, type LinkVerdict, type SlopNotice, type VideoProgress } from "@contracts";
import { boxOf, fakeLayer, installDom, layerBoxes, tabRoot } from "./dom-env";
import type { MarkerState, Missing } from "../marks";

const { window, document } = installDom();
const g = globalThis as Record<string, unknown>;
const ESCAPE = { escape: (s: string) => s.replace(/["\\]/g, "\\$&") };
g.CSS = ESCAPE;
const { createOverlay, isSlop, linkSentence, slopSentence, validSlop, videoNote } = await import("../index");
const { authorFrom, entryFrom, postUrl } = await import("../log");
const { t, DICTS } = await import("../i18n");

type Layout = "strip" | "hud" | "buddy" | "focus";
const LAYOUTS: Layout[] = ["strip", "hud", "buddy", "focus"];
const loud = FIXTURE_RESULTS.find((r) => r.itemId === "x:1001")!;
let n = 0;
const nextId = (platform = "x") => `${platform}:${9000 + ++n}`;
const base = (id: string, p: Partial<AnalysisResult> = {}): AnalysisResult => ({ itemId: id, source: "local", latencyMs: 7, overall: { level: "none", score: 0 }, signals: [{ key: "fear_framing", score: 0.1 }], ...p });
const withClaim = (id: string, p: Partial<AnalysisResult> = {}): AnalysisResult => ({ ...loud, itemId: id, claims: [{ id: `${id}#0`, text: "Crime is up 300%", score: 0.9 }, { id: `${id}#1`, text: "The vote was 31 to 12", score: 0.5 }], ...p });
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
function click(el: Element | null | undefined, trusted = true) {
  assert.ok(el, "element exists");
  const ev = new window.Event("click", { bubbles: true });
  if (trusted) Object.defineProperty(ev, "isTrusted", { value: true });
  el!.dispatchEvent(ev);
}
function post(tag = "article", html = `<div class="author">Name <span class="handle">@handle</span></div><div class="text">They are destroying our country, wake up.</div>`) {
  document.body.innerHTML = "";
  const a = document.createElement(tag);
  a.innerHTML = html;
  document.body.appendChild(a);
  return a as unknown as HTMLElement;
}
const overlay = (layout: Layout, p: Parameters<typeof createOverlay>[0] = {}) => createOverlay({ layout, theme: "dark", stats: false, lang: "en", ...p });
const fixed = (sel: string) => document.querySelector(sel)?.shadowRoot ?? null;
/** The post's tab and cover: boxes in the page layer (a child of <html>), never inside the post. */
const under = (a: HTMLElement) => tabRoot(a);
const bar = (a: HTMLElement) => boxOf(a, "fedo-block")?.shadowRoot?.querySelector(".block") ?? null;
/** The panel of a result, opened like a reader would, per layout. */
function panelOf(layout: Layout, a: HTMLElement): Element {
  if (layout === "strip") { if (!under(a)!.querySelector(".panel")) click(under(a)!.querySelector("[data-toggle]")); return under(a)!.querySelector(".panel")!; }
  // the top-right card starts folded (UiPrefs.hudFolded): its fold button opens it
  if (layout === "hud") { if (!fixed("fedo-hud")!.querySelector(".panel")) click(fixed("fedo-hud")!.querySelector("[data-fold]")); return fixed("fedo-hud")!.querySelector(".panel")!; }
  if (layout === "focus") return fixed("fedo-focus")!.querySelector(".panel")!;
  const root = fixed("fedo-buddy")!;
  if (!root.querySelector(".bubble")) click(root.querySelector("[data-orb]"));
  if (!root.querySelector(".bview .panel")) click(root.querySelector("[data-bwhy]"));
  return root.querySelector(".bview .panel")!;
}
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
/** Everything a shadow root renders, as HTML (linkedom gives a shadow root no textContent; the static style tag is dropped). */
const html = (root: ShadowRoot | null) => (root?.innerHTML ?? "").replace(/<style>[\s\S]*?<\/style>/, "");
/** Saved popup prefs for one test (the overlay loads them when no theme is forced). */
async function withPrefs<T>(prefs: Record<string, unknown>, run: () => Promise<T> | T): Promise<T> {
  g.chrome = { storage: { local: { get: async (key: string) => ({ [key]: key === "fedo.ui.prefs" ? prefs : undefined }), set: async () => {} }, onChanged: { addListener() {}, removeListener() {} } } };
  try { return await run(); } finally { delete g.chrome; }
}
const scam = (p: Partial<LinkVerdict> = {}): LinkVerdict => ({ action: "block", kind: "scam", reasons: ["wallet_connect", "shortened_link"], domain: "bit.ly", provider: "rules", ...p });

// ── task 5: what it does to you ──────────────────────────────────────────────────────────
test("effect line: under every technique at the threshold, none below it; the panel prints no latency", () => {
  const id = nextId();
  const o = overlay("hud", { minScore: 0.5, prefs: { hudFolded: false } });
  o.render(id, post(), { status: "done", result: base(id, { source: "jev", latencyMs: 1234, overall: { level: "medium", score: 0.5 }, signals: [{ key: "fear_framing", score: 0.5, evidence: "destroying our country" }, { key: "anger_framing", score: 0.49, evidence: "wake up" }] }) });
  const panel = fixed("fedo-hud")!.querySelector(".panel")!;
  const rows = [...panel.querySelectorAll(".row")];
  assert.equal(text(rows[0]!.querySelector(".fx")), "What it does to you Fear pulls your attention to the threat. You check less and agree faster.");
  assert.equal(rows[0]!.querySelector(".fx")!.previousElementSibling!.className, "ev", "directly under the quote");
  assert.equal(rows[1]!.querySelector(".fx"), null, "49% is below the threshold: no effect line");
  assert.ok(!/\bms\b/.test(text(panel)) && !text(panel).includes("1234") && !panel.querySelector(".meta"), "no source · latency on screen");
  o.clear();
});

test("effect and research lines follow the reader's language (German research text for German readers)", () => {
  for (const lang of LANGS) {
    const id = nextId();
    const o = overlay("focus", { lang });
    o.render(id, post(), { status: "done", result: { ...loud, itemId: id } });
    const panel = fixed("fedo-focus")!.querySelector(".panel")!;
    assert.equal(text(panel.querySelector(".fx b")), lang === "de" ? "Was das mit dir macht" : "What it does to you");
    assert.match(text(panel.querySelector(".rline")), lang === "de" ? /„Appell an die Angst“ ist eine der 14 katalogisierten Propagandatechniken/ : /'appeal to fear' is one of the 14 catalogued propaganda techniques/);
    click(panel.querySelector('[data-why="fear_framing"]'));
    assert.match(text(fixed("fedo-focus")!.querySelector(".whybox .src")), lang === "de" ? /Appell an die Angst/ : /appeal to fear/);
    o.clear();
  }
});

// ── task 6: fact-check button under the post ─────────────────────────────────────────────
test("fact-check bar: in the strip line in Cloud mode, for the strongest claim; not in Local mode and not in hud / buddy / focus before the reader asked; none without a claim; none with the feature off", () => {
  // before the reader asked: no "Fact-check" pill on the post in the other layouts (their cards have the check), none in Local mode
  for (const [layout, cloud] of [["hud", true], ["buddy", true], ["focus", true], ["strip", false]] as const) {
    const id = nextId();
    const o = overlay(layout, { cloud });
    const a = post();
    o.render(id, a, { status: "done", result: withClaim(id) });
    if (layout === "strip") assert.equal(under(a)!.querySelector("[data-fc-check]"), null, "strip, Local mode: no button in the line");
    else assert.equal(under(a), null, `${layout}: no tab for a claim alone`);
    o.clear();
  }
  {
    const id = nextId();
    const o = overlay("strip", { cloud: true });
    const a = post();
    o.render(id, a, { status: "done", result: withClaim(id) });
    const btn = under(a)?.querySelector(".bar [data-fc-check]");
    assert.ok(btn, "strip, Cloud mode: a button under the post");
    assert.equal(text(btn), "Fact-check");
    assert.equal(btn!.getAttribute("data-fc-check"), `${id}|${id}#0`, "the strongest claim");
    assert.equal(boxOf(a, "fedo-overlay")!.parentElement!.tagName, "FEDO-LAYER", "the tab is a box in the layer");
    assert.equal(a.querySelector("fedo-overlay"), null, "and not a child of the post");
    assert.ok(btn!.classList.contains("keep"), "never shortened in the one-line tab");
    assert.equal(btn!.closest("[data-toggle]"), null, "the button sits next to the line, not inside its role=button");
    o.clear();
  }
  for (const layout of LAYOUTS) {
    const id2 = nextId();
    const plain = overlay(layout, { cloud: true });
    const b = post();
    plain.render(id2, b, { status: "done", result: { ...loud, itemId: id2 } });
    if (layout === "strip") { assert.equal(under(b)!.querySelector(".bar > .btn"), null, "no claim: the line without a button"); assert.ok(under(b)!.querySelector(".bar > .strip")); }
    else assert.equal(under(b), null, `${layout}: no tab for a post without a claim`);
    plain.clear();

    const id3 = nextId();
    const off = overlay(layout, { cloud: true, features: { ...DEFAULT_FEATURES, factCheck: false } });
    const c = post();
    off.render(id3, c, { status: "done", result: withClaim(id3) });
    assert.equal(under(c)?.querySelector("[data-fc-check]") ?? null, null, `${layout}: feature off → no button`);
    off.clear();
  }
});

test("fact-check bar: German label; in Local mode Details keep the Check button and the click explains; the card opens right under the bar", async () => {
  const de = overlay("strip", { lang: "de", cloud: true });
  const p = post();
  const pid = nextId();
  de.render(pid, p, { status: "done", result: withClaim(pid) });
  assert.equal(text(under(p)!.querySelector(".bar [data-fc-check]")), "Faktencheck");
  de.clear();
  const id = nextId();
  const o = overlay("strip", { lang: "de", cloud: false });
  const a = post();
  o.render(id, a, { status: "done", result: withClaim(id) });
  assert.equal(under(a)!.querySelector(".bar [data-fc-check]"), null, "Local mode: no button in the line (it would be a dead end)");
  click(under(a)!.querySelector("[data-toggle]"));
  const check = () => under(a)!.querySelector(".panel .claims [data-fc-check]");
  click(check(), false);
  assert.equal(under(a)!.querySelector(".fc"), null, "a script click starts nothing");
  click(check());
  assert.match(text(under(a)!.querySelector(".panel .claims .fc")), /nur im Cloud-Modus/, "Details explain Local mode");
  // Details closed: the check the reader asked shows right under the bar
  click(under(a)!.querySelector("[data-toggle]"));
  assert.match(text(under(a)!.querySelector(".under .fc")), /nur im Cloud-Modus/);
  assert.match(text(under(a)!.querySelector(".under .fc-claim")), /Crime is up 300%/);
  click(under(a)!.querySelector("[data-fc-close]"));
  assert.equal(under(a)!.querySelector(".fc"), null, "closed");
  assert.equal(under(a)!.querySelector(".bar [data-fc-check]"), null, "Local mode: still no button in the line");
  o.clear();

  // cloud mode, strip: pending under the bar while the panel is closed; with the panel open only the panel shows the card
  let calls = 0;
  const id2 = nextId();
  const s = overlay("strip", { cloud: true, actions: { factCheck: () => { calls++; return new Promise(() => {}); } } });
  const b = post();
  s.render(id2, b, { status: "done", result: withClaim(id2) });
  click(under(b)!.querySelector(".bar [data-fc-check]"));
  assert.equal(calls, 1);
  assert.ok(under(b)!.querySelector(".under .fc-pending"));
  click(under(b)!.querySelector("[data-toggle]"));
  assert.equal(under(b)!.querySelectorAll(".fc").length, 1, "no second copy");
  assert.ok(under(b)!.querySelector(".panel .claims .fc"));
  assert.equal(under(b)!.querySelectorAll(".panel .claim").length, 2, "the panel keeps every claim");
  s.clear();
  await tick();
});

// ── task 7: advertising, kind, weak signal, one-sided ────────────────────────────────────
test("hidden advertising: a filled chip, also under the post in buddy / hud / focus; the panel says the pattern, the quote and the limit (EN + DE)", () => {
  for (const lang of LANGS) {
    for (const layout of LAYOUTS) {
      const id = nextId();
      const o = overlay(layout, { lang });
      const a = post();
      o.render(id, a, { status: "done", result: base(id, { ad: { kind: "hidden", pattern: "personal_recommendation", evidence: "Use my code GLOW20", provider: "rules" } }) });
      const chip = under(a)?.querySelector(".chip.ad.hidden");
      assert.ok(chip, `${layout}: visible on the post without opening anything`);
      assert.equal(text(chip), lang === "de" ? "Versteckte Werbung" : "Hidden advertising");
      assert.equal(chip!.getAttribute("data-group"), "credibility", "the colour of the commercial technique");
      const panel = panelOf(layout, a);
      assert.equal(text(panel.querySelector(".chips .chip.ad.hidden")), text(chip));
      const box = panel.querySelector(".adbox")!;
      assert.equal(text(box.querySelector("p")), t(lang, "ad.hidden.personal"));
      assert.equal(text(box.querySelector("q")), "Use my code GLOW20", "the quote is never translated");
      assert.equal(text(box.querySelector(".cap")), t(lang, "ad.hidden.limit"));
      o.clear();
    }
  }
  assert.equal(t("de", "ad.hidden.personal"), "Dieser Post empfiehlt ein Produkt mit persönlichem Code oder Shop-Link. Ein Werbehinweis wurde nicht gefunden.");
});

test("hidden advertising found only by a model is worded as an estimate; paid links have their own sentence; colour-blind themes add a glyph", () => {
  const id = nextId();
  const o = overlay("hud", { prefs: { hudFolded: false } });
  o.render(id, post(), { status: "done", result: base(id, { ad: { kind: "hidden", pattern: "personal_recommendation", provider: "model" } }) });
  const box = fixed("fedo-hud")!.querySelector(".adbox")!;
  assert.equal(text(box.querySelector("p")), "An AI model's estimate: this post recommends a product in a personal way and gives a way to buy it. No advertising label was found.");
  assert.ok(!text(box).includes(t("en", "ad.hidden.personal")), "not the rule sentence: no code or link was matched");
  assert.equal(box.querySelector("q"), null, "no quote when the model sent none");
  o.clear();

  const id2 = nextId();
  const cb = overlay("hud", { theme: "light-cb", lang: "de", prefs: { hudFolded: false } });
  cb.render(id2, post(), { status: "done", result: base(id2, { ad: { kind: "hidden", pattern: "paid_links", provider: "rules" } }) });
  assert.equal(text(fixed("fedo-hud")!.querySelector(".adbox p")), "Dieser Artikel enthält bezahlte Links (im Seitencode als gesponsert markiert). Ein Werbehinweis wurde nicht gefunden.");
  assert.equal(text(fixed("fedo-hud")!.querySelector(".who .chip.ad.hidden .glyph")), "●");
  cb.clear();
});

test("labelled advertising: a quiet chip, never under the post in buddy; who marks it, in words (EN + DE), never a sentence that ends in a colon", () => {
  const cases: [AnalysisResult["ad"], "en" | "de", string][] = [
    [{ kind: "labelled", by: "platform" }, "en", "The platform marks this post as an ad."],
    [{ kind: "labelled", by: "platform" }, "de", "Die Plattform kennzeichnet diesen Post als Anzeige."],
    [{ kind: "labelled", by: "platform", evidence: "Advertorial" }, "en", "The site marks this as advertising: “Advertorial”"],
    [{ kind: "labelled", by: "platform", evidence: "Advertorial" }, "de", "Die Seite kennzeichnet das als Werbung: „Advertorial“"],
    [{ kind: "labelled", by: "author", evidence: "#ad" }, "en", "The post is marked as advertising: “#ad”"],
    [{ kind: "labelled", by: "author", evidence: "#Anzeige" }, "de", "Der Post ist als Werbung gekennzeichnet: „#Anzeige“"],
    // a rule's finding without the label's words keeps the plain sentence
    [{ kind: "labelled", by: "author", provider: "rules" }, "en", "The post says it is advertising."],
    [{ kind: "labelled", by: "author" }, "de", "Der Post sagt selbst, dass er Werbung ist."],
    // a MODEL's answer (no label words were read) is an estimate. These two lines pinned the flat sentence above (review finding, R2).
    [{ kind: "labelled", by: "author", provider: "model" }, "en", "An AI model's estimate: this post carries an advertising label. Contra's rules did not find the label's words."],
    [{ kind: "labelled", by: "author", provider: "model" }, "de", "Schätzung eines KI-Modells: Dieser Post trägt einen Werbehinweis. Die Regeln von Contra haben die Worte des Hinweises nicht gefunden."],
    [{ kind: "open" }, "en", "This post is selling something."],
    [{ kind: "open" }, "de", "Hier wird etwas verkauft."],
  ];
  for (const [ad, lang, line] of cases) {
    const id = nextId();
    const o = overlay("strip", { lang });
    const a = post();
    o.render(id, a, { status: "done", result: base(id, { ad }) });
    const chip = under(a)!.querySelector(".bar > .chip.ad")!;
    assert.ok(!chip.className.includes("hidden"), "quiet: not the filled chip");
    assert.ok(under(a)!.querySelector(".bar > .strip + .chip.ad"), "after the summary, so the summary shrinks first");
    const name = ad!.kind === "open" ? (lang === "de" ? "Werbung" : "Advertising") : lang === "de" ? "Gekennzeichnete Werbung" : "Labelled advertising";
    assert.equal(text(chip), ad!.provider === "model" ? `${name} · ${lang === "de" ? "eine Schätzung" : "an estimate"}` : name);
    assert.equal(chip.getAttribute("title"), line);
    assert.equal(text(panelOf("strip", a).querySelector(".adbox")), line);
    assert.ok(!/:\s*$/.test(line), "no trailing colon");
    o.clear();
  }
  const id = nextId();
  const o = overlay("buddy");
  const a = post();
  o.render(id, a, { status: "done", result: base(id, { ad: { kind: "labelled", by: "platform" } }) });
  assert.equal(under(a), null, "only HIDDEN advertising shows on the post in buddy");
  o.clear();
});

test("kind chip: after the advertising chip in every layout, with the note once in the panel; no second “Advertising”", () => {
  for (const layout of LAYOUTS) {
    const id = nextId();
    const o = overlay(layout, { lang: "de" });
    const a = post();
    o.render(id, a, { status: "done", result: base(id, { postKind: { key: "opinion", score: 0.8, provider: "rules" }, ad: { kind: "labelled", by: "platform" } }) });
    const line = layout === "strip" ? under(a)!.querySelector(".bar") : layout === "hud" ? fixed("fedo-hud")!.querySelector(".who") : layout === "focus" ? fixed("fedo-focus")!.querySelector(".who") : null;
    if (line) {
      assert.deepEqual([...line.querySelectorAll(".chip")].map(text), ["Gekennzeichnete Werbung", "Meinung"], layout);
      assert.match(line.querySelector(".chip.kind")!.getAttribute("title")!, /Die eigene Sicht/);
    }
    const panel = panelOf(layout, a);
    assert.deepEqual([...panel.querySelectorAll(".chips .chip")].map(text), ["Gekennzeichnete Werbung", "Meinung"], `${layout}: panel tag row`);
    assert.equal(panel.querySelectorAll(".knote").length, 1);
    assert.equal(text(panel.querySelector(".knote")), "Wie der Post formuliert ist, nicht ob er stimmt.");
    o.clear();
  }
  const id = nextId();
  const o = overlay("strip");
  const a = post();
  o.render(id, a, { status: "done", result: base(id, { postKind: { key: "advertising", score: 0.9, provider: "rules" }, ad: { kind: "open" } }) });
  assert.deepEqual([...under(a)!.querySelectorAll(".bar .chip")].map(text), ["Advertising"], "not twice the same word");
  assert.equal(panelOf("strip", a).querySelector(".knote"), null, "no kind chip, so no kind note");
  o.render(id, a, { status: "done", result: base(id, { postKind: { key: "advertising", score: 0.9, provider: "rules" } }) });
  assert.deepEqual([...under(a)!.querySelectorAll(".bar .chip")].map(text), ["Advertising"], "without an advertising chip the kind chip says it");
  assert.ok(under(a)!.querySelector(".bar > .strip + .chip.kind"), "the kind chip comes after the summary");
  o.clear();
});

test("weak signal: a quiet line instead of “No strong signals”, only when nothing is at or above the threshold; it counts nowhere", () => {
  const weakSignal = { key: "fear_framing" as const, score: 0.4, evidence: "destroying our country" };
  const id = nextId();
  const o = overlay("strip");
  const a = post();
  const before = o.counts!();
  o.render(id, a, { status: "done", result: base(id, { signals: [{ key: "fear_framing", score: 0.4, evidence: "destroying our country" }, { key: "anger_framing", score: 0.1 }], weakSignal }) });
  const strip = under(a)!.querySelector(".strip")!;
  assert.equal(text(strip.querySelector(".labs")), "Weak signal: Fear framing");
  assert.equal(strip.querySelector("svg"), null, "no check mark");
  assert.ok(!/\d\s?%/.test(text(strip)) && !strip.querySelector(".lab"), "no number, no colour dot");
  const panel = panelOf("strip", a);
  assert.equal(text(panel.querySelector(".level")), "Only a weak signal");
  assert.equal(text(panel.querySelector(".cap.wk")), "Below the threshold. Shown because the post is short and one phrase fits the technique.");
  const row = panel.querySelector(".row.ws")!;
  assert.equal(text(row.querySelector(":scope > .ev q") ?? row.querySelector(".ev q")), "destroying our country", "its row shows the quote although it is below the threshold");
  assert.ok(row.className.includes("weak"), "still a quiet row");
  assert.equal(row.querySelector(".fx"), null);
  assert.deepEqual([o.counts!().analysed - before.analysed, o.counts!().withSignals - before.withSignals], [1, 0], "analysed, but nothing is added to the posts with signals");
  o.clear();

  // something at the threshold: the weak signal is not mentioned at all
  const id2 = nextId();
  const o2 = overlay("strip", { lang: "de" });
  const b = post();
  o2.render(id2, b, { status: "done", result: base(id2, { signals: [{ key: "anger_framing", score: 0.7, evidence: "wake up" }, { key: "fear_framing", score: 0.4, evidence: "destroying" }], weakSignal }) });
  assert.ok(html(under(b)).includes("Wut-Framing") && !html(under(b)).includes("Schwaches Signal"));
  assert.equal(panelOf("strip", b).querySelector(".row.ws"), null);
  // insufficient coverage: never a weak-signal line either
  const id3 = nextId();
  const c = post();
  o2.render(id3, c, { status: "done", result: base(id3, { coverage: "insufficient", weakSignal }) });
  assert.ok(html(under(c)).includes("Zu wenig Text") && !html(under(c)).includes("Schwaches Signal"));
  // German line, and the buddy stays silent
  const id4 = nextId();
  const d = post();
  o2.render(id4, d, { status: "done", result: base(id4, { weakSignal }) });
  assert.equal(text(under(d)!.querySelector(".labs")), "Schwaches Signal: Angst-Framing");
  o2.clear();
  const id5 = nextId();
  const buddy = overlay("buddy");
  buddy.render(id5, post(), { status: "done", result: base(id5, { weakSignal }) });
  assert.equal(fixed("fedo-buddy")!.querySelector(".bubble"), null);
  buddy.clear();
});

test("one-sided framing: one estimate line and one quiet chip from 0.5, nothing at 0.49; no number, not a technique", () => {
  for (const lang of LANGS) {
    const id = nextId("web");
    const o = overlay("hud", { lang, prefs: { hudFolded: false } });
    const before = o.counts!().withSignals;
    o.render(id, post("header"), { status: "done", result: base(id, { explanation: "Why.", articleSignals: [{ key: "one_sided_framing", score: 0.5 }] }) });
    const hud = fixed("fedo-hud")!;
    const label = lang === "de" ? "Einseitige Darstellung · eine Schätzung" : "One-sided framing · an estimate";
    assert.equal(text(hud.querySelector(".who .chip.est")), label);
    const art = hud.querySelector(".panel .art")!;
    assert.equal(art.previousElementSibling!.className, "explain", "under the explanation");
    assert.equal(text(art.querySelector(".arth")), label);
    assert.match(text(art), lang === "de" ? /Schätzung eines KI-Modells: Dieser Artikel zeigt eine Seite/ : /An AI model's estimate: this article gives one side/);
    assert.match(text(art.querySelector(".fx")), lang === "de" ? /^Was das mit dir macht Du hörst nur eine Seite\./ : /^What it does to you You only hear one side\./);
    assert.ok(!/\d\s?%/.test(text(art)) && !art.querySelector(".meter"), "no number, no bar");
    assert.equal(o.counts!().withSignals, before, "not counted as a technique");
    o.clear();
  }
  const id = nextId("web");
  const o = overlay("hud", { prefs: { hudFolded: false } });
  o.render(id, post("header"), { status: "done", result: base(id, { articleSignals: [{ key: "one_sided_framing", score: 0.49 }] }) });
  assert.equal(fixed("fedo-hud")!.querySelector(".art"), null);
  assert.equal(fixed("fedo-hud")!.querySelector(".chip.est"), null);
  o.clear();
});

// ── task 9: video state ──────────────────────────────────────────────────────────────────
test("videoNote: one short text for every phase and every reason, in both languages; nothing without progress", () => {
  const p = (x: Partial<VideoProgress>): VideoProgress => ({ phase: "unavailable", coveredSec: 0, ...x });
  assert.equal(videoNote("en"), "");
  assert.equal(videoNote("en", p({ phase: "muted" })), "Unmute the video to analyze the speech");
  assert.equal(videoNote("en", p({ phase: "listening" })), "Listening to the video");
  assert.equal(videoNote("en", p({ phase: "listening", coveredSec: 12, durationSec: 60 })), "Listening · 00:12 / 01:00");
  assert.equal(videoNote("en", p({ phase: "transcribing" })), "Listening… first result in a few seconds");
  assert.equal(videoNote("en", p({ phase: "transcribing", coveredSec: 75 })), "Listening · 01:15");
  // “done” only says the listening closed (also on pause, scroll or the budget): “whole” needs the duration covered
  assert.equal(videoNote("en", p({ phase: "done" })), "Video heard");
  assert.equal(videoNote("en", p({ phase: "done", coveredSec: 60, durationSec: 60 })), "Whole video analyzed");
  assert.equal(videoNote("en", p({ phase: "done", reason: "silent" })), "No speech heard in this video.");
  const en: Record<string, string> = {
    browser: "speech not analyzed in this browser", protected: "This player does not let Contra hear the video.", silent: "No speech heard in this video.",
    local: "Speech in videos needs Cloud mode.", setup: "Speech-to-text is not set up in this build.", failed: "Speech-to-text did not answer. The text was still checked.",
    embedded: "Embedded player: Contra cannot hear this video.", limit: "Daily limit for speech in videos reached. It starts again tomorrow.",
  };
  for (const [reason, said] of Object.entries(en)) assert.equal(videoNote("en", p({ reason: reason as VideoProgress["reason"] })), said, reason);
  assert.equal(videoNote("en", p({})), en.browser, "no reason known = what older glue meant");
  assert.equal(videoNote("en", p({ reason: "new-reason" as never })), en.browser, "an unknown reason from a newer glue");
  assert.equal(videoNote("de", p({ reason: "protected" })), "Dieser Player lässt Contra das Video nicht mithören.");
  assert.equal(videoNote("de", p({ reason: "embedded" })), "Eingebetteter Player: Contra kann dieses Video nicht hören.");
  assert.equal(videoNote("de", p({ reason: "failed" })), "Die Spracherkennung hat nicht geantwortet. Der Text wurde trotzdem geprüft.");
  assert.equal(videoNote("de", p({ reason: "limit" })), "Tageslimit für Sprache in Videos erreicht. Ab morgen geht es weiter.");
  assert.equal(videoNote("en", p({ reason: "limit", coveredSec: 40, durationSec: 90 })), en.limit, "also when part of the video was heard before");
  for (const lang of LANGS) for (const reason of Object.keys(en)) assert.ok(videoNote(lang, p({ reason: reason as VideoProgress["reason"] })).trim(), `${lang} ${reason}`);
});

test("video state shows in every layout: a tag in strip / hud / focus (done and pending), a ring and one note per post in the buddy", () => {
  const progress: VideoProgress = { phase: "unavailable", coveredSec: 0, reason: "protected" };
  const said = "This player does not let Contra hear the video.";
  for (const layout of ["strip", "hud", "focus"] as const) {
    const id = nextId();
    const o = overlay(layout);
    const a = post();
    o.render(id, a, { status: "pending", progress });
    if (layout !== "focus") assert.ok(html(layout === "strip" ? under(a) : fixed("fedo-hud")).includes(said), `${layout}: while pending`);
    o.render(id, a, { status: "done", result: base(id), progress });
    assert.ok(html(layout === "strip" ? under(a) : fixed(`fedo-${layout}`)).includes(said), `${layout}: with the result`);
    o.clear();
  }
  const id = nextId();
  const o = overlay("buddy");
  const a = post();
  o.render(id, a, { status: "done", result: base(id, { partial: true }), progress: { phase: "listening", coveredSec: 0 } });
  const root = fixed("fedo-buddy")!;
  assert.equal(root.querySelector("[data-orb]")!.getAttribute("data-ring"), "live");
  assert.equal(root.querySelector(".bubble"), null, "listening needs no sentence");
  o.render(id, a, { status: "done", result: base(id), progress: { phase: "muted", coveredSec: 0 } });
  assert.equal(text(root.querySelector(".say")), "Unmute the video to analyze the speech");
  o.render(id, a, { status: "done", result: base(id), progress: { phase: "muted", coveredSec: 3 } });
  assert.ok(root.querySelector(".say"), "a live update keeps the note on screen");
  // sound on: the note goes; muted again: it was said once for this post
  o.render(id, a, { status: "done", result: base(id, { partial: true }), progress: { phase: "listening", coveredSec: 3 } });
  o.render(id, a, { status: "done", result: base(id), progress: { phase: "muted", coveredSec: 3 } });
  assert.ok(!root.querySelector(".bubble") || root.querySelector(".bubble.out"), "not said twice");
  // the orb still opens it, with the note as the quiet second line
  click(root.querySelector("[data-orb]"));
  assert.equal(text(root.querySelector(".say")), "Nothing stands out in this post");
  assert.equal(text(root.querySelector(".vnote")), "Unmute the video to analyze the speech");
  o.clear();

  // a dismissed post stays quiet
  const id2 = nextId();
  const o2 = overlay("buddy");
  const b = post();
  o2.render(id2, b, { status: "done", result: base(id2), progress });
  assert.equal(text(fixed("fedo-buddy")!.querySelector(".say")), said);
  click(fixed("fedo-buddy")!.querySelector("[data-bclose]"));
  o2.render(id2, b, { status: "done", result: base(id2), progress });
  assert.ok(!fixed("fedo-buddy")!.querySelector(".bubble") || fixed("fedo-buddy")!.querySelector(".bubble.out"));
  o2.clear();
});

// ── round 2, task 4: possible scam link = a cover over the post (a box in the page layer), or a chip in the tab ─────
test("cover: block + hideScam on X → a cover box in the layer before the analysis is back; the post is untouched; no page rule", () => {
  const id = nextId();
  const layer = fakeLayer();
  const o = overlay("strip", { layer });
  const a = post();
  const before = a.innerHTML;
  try {
    o.render(id, a, { status: "pending", link: scam() });
    assert.equal(a.getAttribute("data-fedo-collapsed"), "", "the marker attribute (ui/scan.ts reads it)");
    assert.equal(a.innerHTML, before, "nothing is put into the post");
    assert.equal(a.parentNode, document.body, "the post element itself stays where it is");
    const box = layer.boxes.get(`cover:${id}`)!;
    assert.deepEqual([box.spec.kind, box.spec.target, box.spec.owner], ["cover", a, id]);
    assert.equal(box.node.tagName, "FEDO-BLOCK");
    assert.equal(box.node.dataset.layer, "cover");
    assert.equal(box.node.parentElement, layer.host);
    assert.equal(layer.host.parentElement, document.documentElement);
    assert.equal(text(bar(a)!.querySelector(".bt")), "Possible scam link · covered");
    assert.equal(text(bar(a)!.querySelector(".bp")), "Asks you to connect a wallet or claim tokens, through a shortened link (bit.ly).");
    assert.equal(text(bar(a)!.querySelector(".bn")), "A pattern match on wording and link. It can be wrong.");
    assert.equal(text(bar(a)!.querySelector("[data-show]")), "Show");
    assert.equal(document.documentElement.querySelector('style[data-fedo-style="collapse"]'), null, "no page rule hides anything: the post keeps its size");
    assert.equal(document.querySelector("style[data-fedo-style]"), null);
    assert.ok(!layer.has(`tab:${id}`), "while covered: no tab");
    assert.equal(o.counts!().hidden, 1, "covered posts are still counted as hidden");
    assert.ok(!/scammer|\d\s?%/i.test(text(bar(a))), "never a word about the account, never a percentage");
    // the finished result carries the same verdict: still covered, the same cover element
    o.render(id, a, { status: "done", result: base(id, { link: scam(), media: [{ mediaIndex: 0, type: "image", aiScore: 1, label: "likely_ai", provider: "platform-label" }] }) });
    assert.equal(a.getAttribute("data-fedo-collapsed"), "");
    assert.equal(layer.boxes.get(`cover:${id}`)!.node, box.node);
    assert.deepEqual([...layer.boxes.keys()], [`cover:${id}`], "one box: no tab, no badge, no veil behind a cover");
    o.clear();
    assert.equal(a.hasAttribute("data-fedo-collapsed"), false, "clear() takes the marker off");
    assert.equal(layer.boxes.size, 0);
    assert.equal(o.counts!().hidden, 0);
    assert.equal(a.innerHTML, before);
  } finally { o.clear(); layer.destroy(); }
});

test("cover: “Show” needs a real click, drops the cover and leaves the chip with “Hide again”; the choice is remembered after remove() + a new render()", () => {
  const id = nextId();
  const o = overlay("strip", { lang: "de" });
  const a = post();
  o.render(id, a, { status: "pending", link: scam() });
  assert.equal(text(bar(a)!.querySelector(".bt")), "Möglicher Betrugslink · abgedeckt");
  click(bar(a)!.querySelector("[data-show]"), false);
  assert.equal(a.getAttribute("data-fedo-collapsed"), "", "a script click is ignored");
  click(bar(a)!.querySelector("[data-show]"));
  assert.equal(a.hasAttribute("data-fedo-collapsed"), false);
  assert.equal(boxOf(a, "fedo-block"), null, "the cover is gone");
  const chip = under(a)!.querySelector('[data-chip="link"]')!;
  assert.equal(text(chip), "Möglicher Betrugslink", "a chip in the tab takes its place");
  assert.ok(chip.classList.contains("keep"));
  assert.equal(text(under(a)!.querySelector(".chipbox .ch")), "Möglicher Betrugslink");
  assert.equal(text(under(a)!.querySelector(".chipbox [data-hide]")), "Wieder ausblenden");
  assert.equal(o.counts!().hidden, 0);
  // the page rebuilds the post after the glue forgot it (a new element for the same id): the reader's choice holds
  o.remove(id);
  assert.equal(layerBoxes("fedo-overlay", id).length + layerBoxes("fedo-block", id).length, 0, "remove() takes every box away");
  const b = post();
  o.render(id, b, { status: "pending", link: scam() });
  assert.equal(b.hasAttribute("data-fedo-collapsed"), false, "still shown");
  assert.equal(under(b)!.querySelector(".chipbox"), null, "the box is closed until the reader asks");
  click(under(b)!.querySelector('[data-chip="link"]'));
  click(under(b)!.querySelector("[data-hide]"), false);
  assert.equal(b.hasAttribute("data-fedo-collapsed"), false, "a script click covers nothing");
  click(under(b)!.querySelector("[data-hide]"));
  assert.equal(b.getAttribute("data-fedo-collapsed"), "");
  assert.ok(bar(b)!.querySelector("[data-show]"));
  assert.equal(under(b), null);
  o.clear();
});

test("collapse: a rebuilt element is collapsed in its FIRST render, also when that render carries no verdict yet", () => {
  const id = nextId();
  const o = overlay("strip");
  o.render(id, post(), { status: "pending", link: scam() });
  const b = post();
  o.render(id, b, { status: "pending" });
  assert.equal(b.getAttribute("data-fedo-collapsed"), "", "the verdict remembered for this id");
  assert.ok(boxOf(b, "fedo-block"));
  o.clear();
});

test("cover: only on X; other platforms, a whole page, the switch off and a hint verdict get the chip in the tab; a post above the viewport is covered too", async () => {
  for (const id of ["tiktok:1", "reddit:1", "web:c1"]) {
    const o = overlay("strip");
    const a = post("div");
    o.render(id, a, { status: "pending", link: scam() });
    assert.equal(a.hasAttribute("data-fedo-collapsed"), false, id);
    assert.equal(boxOf(a, "fedo-block"), null, `${id}: no cover`);
    assert.equal(text(under(a)!.querySelector('[data-chip="link"]')), "Possible scam link", `${id}: the chip`);
    assert.ok(under(a)!.querySelector(".strip.pending"), `${id}: next to the pending line`);
    click(under(a)!.querySelector('[data-chip="link"]'));
    const box = under(a)!.querySelector(".chipbox")!;
    assert.deepEqual([...box.querySelectorAll("p")].map(text), ["Possible scam link", "Asks you to connect a wallet or claim tokens, through a shortened link (bit.ly).", "A pattern match on wording and link. It can be wrong."]);
    assert.equal(box.querySelector("button"), null, `${id}: nothing can be covered, so no button`);
    assert.equal(o.counts!().hidden, 0);
    o.clear();
  }
  // the chip shows in EVERY layout (hud / buddy / focus have no line under the post, but the chip must be visible)
  for (const layout of LAYOUTS) {
    const id = nextId();
    const o = overlay(layout);
    const a = post();
    o.render(id, a, { status: "done", result: base(id, { link: scam({ action: "hint" }) }) });
    assert.equal(a.hasAttribute("data-fedo-collapsed"), false, "a hint verdict never covers");
    assert.equal(text(under(a)!.querySelector('.bar > [data-chip="link"]')), "Possible scam link", layout);
    click(under(a)!.querySelector('[data-chip="link"]'));
    assert.equal(under(a)!.querySelector(".chipbox button"), null);
    click(under(a)!.querySelector('[data-chip="link"]'));
    assert.equal(under(a)!.querySelector(".chipbox"), null, "the chip toggles its box");
    o.clear();
  }
  // a cover changes no height: a post whose top edge is above the viewport is covered like any other
  const id2 = nextId();
  const o = overlay("strip");
  const b = post();
  (b as unknown as { getBoundingClientRect: unknown }).getBoundingClientRect = () => ({ top: -40, left: 0, width: 600, height: 300 });
  o.render(id2, b, { status: "pending", link: scam() });
  assert.equal(b.getAttribute("data-fedo-collapsed"), "");
  o.clear();
  // the reader switched "cover scam-link posts" off: the chip only
  const id5 = nextId();
  const forced = overlay("strip", { prefs: { hideScam: false } });
  const e = post();
  forced.render(id5, e, { status: "pending", link: scam() });
  assert.equal(e.hasAttribute("data-fedo-collapsed"), false);
  assert.ok(under(e)!.querySelector('[data-chip="link"]'));
  forced.clear();
  await withPrefs({ hideScam: false }, async () => {
    const id3 = nextId();
    const off = createOverlay({ layout: "strip", stats: false, lang: "en" });
    const c = post();
    off.render(id3, c, { status: "pending", link: scam() });
    assert.equal(c.hasAttribute("data-fedo-collapsed"), false, "nothing is covered before the saved switches are known");
    await tick();
    assert.equal(c.hasAttribute("data-fedo-collapsed"), false);
    assert.equal(boxOf(c, "fedo-block"), null);
    assert.equal(text(under(c)!.querySelector('[data-chip="link"]')), "Possible scam link");
    off.clear();
  });
  // …and with the saved switch on, the post is covered once the prefs are in
  await withPrefs({ hideScam: true }, async () => {
    const id4 = nextId();
    const on = createOverlay({ layout: "strip", stats: false, lang: "en" });
    const d = post();
    on.render(id4, d, { status: "pending", link: scam() });
    await tick();
    assert.equal(d.getAttribute("data-fedo-collapsed"), "");
    on.clear();
  });
});

test("cover: a finished result without a link verdict takes cover and marker away", () => {
  const id = nextId();
  const o = overlay("strip");
  const a = post();
  o.render(id, a, { status: "pending", link: scam() });
  assert.equal(a.getAttribute("data-fedo-collapsed"), "");
  o.render(id, a, { status: "done", result: base(id) });
  assert.equal(a.hasAttribute("data-fedo-collapsed"), false);
  assert.equal(boxOf(a, "fedo-block"), null);
  assert.ok(under(a)!.querySelector(".strip"), "the tab is back");
  assert.equal(o.counts!().hidden, 0);
  o.clear();
});

const slopLink: LinkVerdict = { action: "block", kind: "slop", reasons: ["bait_with_link"], provider: "rules" };
const notice = (p: Partial<SlopNotice> = {}): SlopNotice => ({ level: "label", ai: false, reasons: ["stock_hook", "list_scaffold"], provider: "rules", ...p });
/** what a reader can read in a shadow root (tags and attributes dropped) */
const words = (root: ShadowRoot | Element | null) => (root ? ("host" in root ? html(root as ShadowRoot) : (root as Element).innerHTML) : "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
const NO_AI = /\bAI\b|\bKI\b|KI-/;

test("slop link verdict: the reader's mode decides: collapse (the default) covers, label shows a chip, off shows nothing; no word “AI” without evidence", async () => {
  // nothing stored: the default mode is "collapse": a slop post that pushes a link is covered
  for (const [lang, title] of [["en", "Mass-produced pattern with a link push · covered"], ["de", "Massenware-Muster mit Link-Köder · abgedeckt"]] as const) {
    const id = nextId();
    const o = overlay("strip", { lang });
    const a = post();
    o.render(id, a, { status: "done", result: base(id, { link: slopLink }) });
    assert.equal(a.getAttribute("data-fedo-collapsed"), "", `${lang}: covered by default`);
    assert.equal(text(bar(a)!.querySelector(".bt")), title);
    assert.ok(!NO_AI.test(text(bar(a))), `${lang}: the cover does not say AI`);
    o.clear();
  }
  // "collapse", chosen explicitly, with a slop notice: cover; "Show" leaves the slop chip (ONE chip) with "Hide again" in its box
  const id = nextId();
  const o = overlay("strip", { prefs: { slopMode: "collapse" } });
  const a = post();
  const both = base(id, { link: slopLink, slop: notice({ level: "collapse", reasons: ["bait_with_link", "stock_hook"] }) });
  o.render(id, a, { status: "done", result: both });
  assert.equal(a.getAttribute("data-fedo-collapsed"), "");
  click(bar(a)!.querySelector("[data-show]"));
  assert.deepEqual([...under(a)!.querySelectorAll("[data-chip]")].map((c) => c.getAttribute("data-chip")), ["slop"], "with a notice the slop chip is the one chip");
  assert.equal(text(under(a)!.querySelector(".chipbox p:nth-of-type(2)")), "Asks for likes, replies or follows and carries a link, a stock opener or closer.");
  assert.equal(text(under(a)!.querySelector(".chipbox [data-hide]")), "Hide again");
  click(under(a)!.querySelector("[data-hide]"));
  assert.equal(a.getAttribute("data-fedo-collapsed"), "", "covered again");
  o.clear();
  // "label": never a cover. With a notice: the slop chip only. Without: the link chip.
  const label = overlay("strip", { prefs: { slopMode: "label" } });
  const id2 = nextId(), b = post();
  label.render(id2, b, { status: "done", result: { ...both, itemId: id2 } });
  assert.equal(b.hasAttribute("data-fedo-collapsed"), false);
  assert.equal(boxOf(b, "fedo-block"), null);
  assert.deepEqual([...under(b)!.querySelectorAll("[data-chip]")].map((c) => c.getAttribute("data-chip")), ["slop"]);
  click(under(b)!.querySelector('[data-chip="slop"]'));
  assert.equal(under(b)!.querySelector("[data-hide]"), null, "nothing was covered, so nothing to hide again");
  const id3 = nextId(), c = post();
  label.render(id3, c, { status: "done", result: base(id3, { link: slopLink }) });
  assert.deepEqual([...under(c)!.querySelectorAll("[data-chip]")].map(text), ["Mass-produced pattern with a link push"], "no notice: the link chip");
  label.clear();
  // "off": nothing at all
  const off = overlay("strip", { prefs: { slopMode: "off" } });
  const id4 = nextId(), d = post();
  off.render(id4, d, { status: "done", result: { ...both, itemId: id4 } });
  assert.equal(d.hasAttribute("data-fedo-collapsed"), false);
  assert.equal(boxOf(d, "fedo-block"), null);
  assert.equal(under(d)!.querySelector("[data-chip]"), null);
  off.clear();
  // a saved round-1 switch "off" still means off while no mode is stored
  await withPrefs({ slopCover: false }, async () => {
    const old = createOverlay({ layout: "strip", stats: false, lang: "en" });
    const id5 = nextId(), e = post();
    old.render(id5, e, { status: "done", result: { ...both, itemId: id5 } });
    await tick();
    assert.equal(e.hasAttribute("data-fedo-collapsed"), false);
    assert.equal(under(e)!.querySelector("[data-chip]"), null);
    old.clear();
  });
  assert.equal(document.querySelector("fedo-cover"), null, "the hint bar of round 1 is gone");
});

// ── round 2, task 5: the slop label ──────────────────────────────────────────────────────────
test("slop label: “Mass-produced pattern”, the reasons in one sentence, the note; the word “AI” only with separate evidence; the technique row says “pattern”, never a percentage", () => {
  for (const layout of LAYOUTS) {
    const id = nextId();
    const o = overlay(layout, { minScore: 0.5 });
    const a = post();
    o.render(id, a, { status: "done", result: base(id, {
      overall: { level: "medium", score: 0.6 }, slop: notice({ quotes: ["Most people don't know this", "<b>1.</b> First", 7 as unknown as string] }),
      signals: [{ key: "possible_ai_slop", score: 0.9 }, { key: "fear_framing", score: 0.8, evidence: "destroying our country" }],
    }) });
    const chip = under(a)!.querySelector('.bar > [data-chip="slop"]')!;
    assert.equal(text(chip), "Mass-produced pattern", layout);
    assert.ok(chip.classList.contains("keep"));
    click(chip);
    const box = under(a)!.querySelector(".chipbox")!;
    assert.equal(text(box.querySelector(".ch")), "Mass-produced pattern");
    assert.equal(text(box.querySelectorAll("p")[1]), "A stock opener or closer, a list scaffold.");
    assert.deepEqual([...box.querySelectorAll("q")].map(text), ["Most people don't know this", "<b>1.</b> First"], "quotes: strings only, escaped");
    assert.equal(box.querySelector("q b"), null);
    assert.equal(text(box.querySelector(".cn")), t("en", "slop.note"));
    assert.equal(text(box.querySelector("[data-slop-dismiss]")), "Hide this label");
    assert.ok(!NO_AI.test(words(under(a))), `${layout}: no “AI” in the pill or the box`);
    if (layout === "strip") assert.ok(!words(under(a)!.querySelector(".strip")).includes("Mass-produced"), "the pattern is not named twice in the pill");
    // the technique row: its own name, the word "pattern", a bar (a rule score), and its own description
    click(under(a)!.querySelector('[data-chip="slop"]'));
    const panel = panelOf(layout, a);
    const row = [...panel.querySelectorAll(".row")].find((r) => r.querySelector('[data-why="possible_ai_slop"]'))!;
    assert.equal(text(row.querySelector(".name")), "Mass-produced pattern");
    assert.equal(text(row.querySelector(".val")), "match", "never the doubled “Mass-produced pattern pattern”");
    assert.ok(row.querySelector('.meter .fill[data-key="possible_ai_slop"]'));
    click(row.querySelector("[data-why]"));
    const open = [...panelOf(layout, a).querySelectorAll(".row")].find((r) => r.querySelector('[data-why="possible_ai_slop"]'))!;
    assert.equal(text(open.querySelector(".whybox p")), t("en", "desc.possible_ai_slop"));
    assert.ok(!NO_AI.test(words(open)) && !/\d\s?%/.test(words(open)), `${layout}: the row and its description`);
    o.clear();
  }
  assert.equal(document.querySelector("fedo-cover"), null, "no fedo-cover element is ever created");
});

test("slop label: AI evidence, a model's estimate, the repeat count, unknown reasons, the setting off, dismissal, German", () => {
  const show = (r: Partial<AnalysisResult>, p: Parameters<typeof createOverlay>[0] = {}) => {
    const id = nextId();
    const o = overlay("strip", p);
    const a = post();
    o.render(id, a, { status: "done", result: base(id, r) });
    const chip = under(a)!.querySelector('[data-chip="slop"]');
    if (chip) click(chip);
    return { id, o, a, chip: text(chip), box: under(a)!.querySelector(".chipbox") };
  };
  const ai = show({ slop: notice({ ai: true, reasons: ["chatbot_wording"] }) });
  assert.equal(ai.chip, "Possible AI slop");
  assert.equal(text(ai.box!.querySelector(".ch")), "Possible AI slop");
  assert.equal(text(ai.box!.querySelectorAll("p")[1]), "Chatbot wording left in the text.");
  assert.equal(text(ai.box!.querySelector(".cn")), t("en", "slop.note.ai"));
  ai.o.clear();
  const model = show({ slop: notice({ provider: "model" }) });
  assert.equal(model.chip, "Mass-produced pattern");
  assert.equal(text(model.box!.querySelector(".cn")), t("en", "slop.note.model"));
  model.o.clear();
  const seen = show({ slop: notice({ reasons: ["repeated_text"], repeats: { texts: 4, accounts: 3 } }) });
  assert.equal(text(seen.box!.querySelectorAll("p")[1]), "The same text 4 times this session, from 3 accounts.");
  seen.o.clear();
  assert.equal(slopSentence({ reasons: ["repeated_text", "cadence"] }, "en"), "A template rhythm (“It's not X. It's Y.”).", "no count, no repeat sentence");
  assert.equal(slopSentence({ reasons: ["future_reason" as never, "stock_phrase", "stock_hook", "list_scaffold", "cadence"] }, "en"),
    "Stock phrases that fit any topic, a stock opener or closer, a list scaffold.", "unknown reasons are skipped, three at most");
  assert.equal(slopSentence({ reasons: ["bait_with_link"] }, "de"), "Bittet um Likes, Antworten oder Follows und enthält einen Link.");
  // a notice this ui cannot word shows nothing
  for (const bad of [notice({ reasons: ["future_reason" as never] }), notice({ reasons: [] }), notice({ level: "cover" as never }), { level: "label" } as SlopNotice, "slop" as unknown as SlopNotice]) {
    const none = show({ slop: bad });
    assert.equal(none.chip, "", JSON.stringify(bad));
    assert.equal(isSlop(base("x:any", { slop: bad })), false);
    none.o.clear();
  }
  assert.equal(validSlop(notice())?.level, "label");
  assert.equal(isSlop(base("x:any", { slop: notice() })), true);
  assert.equal(isSlop(base("x:any", { signals: [{ key: "possible_ai_slop", score: 0.99 }] })), false, "a score alone is no notice (the 0.85 line of round 1 is gone)");
  // a live (partial) result: not yet
  const partial = show({ slop: notice(), partial: true });
  assert.equal(partial.chip, "");
  partial.o.clear();
  const off = show({ slop: notice() }, { prefs: { slopMode: "off" } });
  assert.equal(off.chip, "");
  off.o.clear();
  // dismissed: gone, and stays gone after a re-render
  const d = show({ slop: notice() });
  click(d.box!.querySelector("[data-slop-dismiss]"));
  assert.equal(under(d.a)!.querySelector('[data-chip="slop"]'), null);
  assert.equal(under(d.a)!.querySelector(".chipbox"), null);
  d.o.render(d.id, d.a, { status: "done", result: base(d.id, { slop: notice() }) });
  assert.equal(under(d.a)!.querySelector('[data-chip="slop"]'), null);
  d.o.clear();
  const de = show({ slop: notice() }, { lang: "de" });
  assert.equal(de.chip, "Massenware-Muster");
  assert.equal(text(de.box!.querySelector(".cn")), t("de", "slop.note"));
  assert.ok(!NO_AI.test(words(under(de.a))), "German: no „KI“ without evidence");
  de.o.clear();
  const deAi = show({ slop: notice({ ai: true }) }, { lang: "de" });
  assert.equal(deAi.chip, "Mögliche KI-Massenware");
  deAi.o.clear();
  assert.equal(document.querySelector("fedo-cover"), null);
});

// ── round 2, task 6: calm mode = a veil in the layer, never a style on the post ──────────────
test("calm mode: a high post gets a veil box and keeps its own style attribute; “Dimmed · Show” in every layout takes the veil away", () => {
  for (const layout of LAYOUTS) {
    const id = nextId();
    const layer = fakeLayer();
    const o = overlay(layout, { calmMode: true, layer });
    const a = post();
    try {
      o.render(id, a, { status: "done", result: { ...loud, itemId: id, overall: { level: "high", score: 0.9 } } });
      assert.equal(a.getAttribute("style"), null, `${layout}: no inline style on the post`);
      const veil = layer.boxes.get(`veil:${id}`)!;
      assert.deepEqual([veil.spec.kind, veil.spec.target, veil.spec.owner], ["veil", a, id]);
      assert.equal(veil.node.tagName, "FEDO-VEIL");
      assert.equal(veil.node.style.getPropertyValue("pointer-events"), "none");
      assert.match(veil.node.style.getPropertyValue("background"), /^rgba\(/);
      const reveal = under(a)!.querySelector(".bar > [data-reveal]")!;
      assert.ok(reveal.classList.contains("keep"), `${layout}: the way back is in the tab`);
      click(reveal);
      assert.ok(!layer.has(`veil:${id}`), "revealed: the veil is dropped");
      assert.equal(under(a)?.querySelector("[data-reveal]") ?? null, null);
      assert.equal(a.getAttribute("style"), null);
      // a medium post is never veiled
      const id2 = nextId();
      o.render(id2, a, { status: "done", result: { ...loud, itemId: id2, overall: { level: "medium", score: 0.5 } } });
      assert.ok(!layer.has(`veil:${id2}`));
    } finally { o.clear(); layer.destroy(); }
  }
});

// ── round 2, task 7: re-mount without flicker; detached posts ───────────────────────────────
test("re-mount: the same id on a NEW element re-targets the one tab; no flash without a click, nothing counted again; the old element is as the page left it", () => {
  const animate = (window.HTMLElement.prototype as unknown as { animate?: unknown });
  const flashes: unknown[] = [];
  animate.animate = function (this: unknown, _f: unknown, opts: { iterations?: number }) { if (opts.iterations !== Infinity) flashes.push(this); return { cancel() {}, onfinish: null, oncancel: null }; };
  const layer = fakeLayer();
  const o = overlay("strip", { layer });
  try {
    const id = nextId();
    const a = post();
    const pristineA = a.outerHTML;
    const before = o.counts!().analysed;
    o.render(id, a, { status: "pending" });
    o.render(id, a, { status: "done", result: { ...loud, itemId: id } });
    assert.equal(flashes.length, 0, "a result alone draws no outline on the post");
    click(under(a)!.querySelector("[data-toggle]"));
    assert.ok(under(a)!.querySelector(".panel"));
    assert.deepEqual(flashes, [a], "opening the result lights its post up once: the reader's own action");
    const shown = flashes.length;
    const node = layer.boxes.get(`tab:${id}`)!.node;
    // X recycled the row: the same id arrives on another element
    const b = document.createElement("article") as unknown as HTMLElement;
    b.innerHTML = a.innerHTML;
    document.body.appendChild(b);
    o.render(id, b, { status: "done", result: { ...loud, itemId: id } });
    const tabs = [...layer.boxes].filter(([key]) => key.startsWith("tab:"));
    assert.equal(tabs.length, 1, "exactly one tab box");
    assert.equal(tabs[0]![1].spec.target, b, "its target is the new element");
    assert.equal(tabs[0]![1].node, node, "the same node: nothing was rebuilt");
    assert.equal(node.shadowRoot!.querySelector(".panel"), null, "the panel closed with the old element");
    assert.equal(b.dataset.fedoId, id);
    assert.equal(a.outerHTML.replace(` data-fedo-id="${id}"`, ""), pristineA, "the old element: only data-fedo-id stayed");
    assert.equal(flashes.length, shown, "no flash on the new element");
    assert.ok(!flashes.includes(b));
    assert.equal(o.counts!().analysed, before + 1, "not counted again");
    // the backstop: a glue that still sends "pending" for a known id starts no pulse and no second flash
    const pulses: unknown[] = [];
    animate.animate = function (this: unknown, _f: unknown, opts: { iterations?: number }) { (opts.iterations === Infinity ? pulses : flashes).push(this); return { cancel() {}, onfinish: null, oncancel: null }; };
    const c = document.createElement("article") as unknown as HTMLElement;
    document.body.appendChild(c);
    o.render(id, c, { status: "pending" });
    o.render(id, c, { status: "done", result: { ...loud, itemId: id } });
    assert.deepEqual([pulses.length, flashes.length], [0, shown]);
    assert.equal([...layer.boxes].filter(([key]) => key.startsWith("tab:")).length, 1);
  } finally { o.clear(); layer.destroy(); delete animate.animate; }
});

test("detached posts: one tick takes the boxes of a removed element out of the layer and brings them back when the SAME element returns; a dropped badge is put again", () => {
  const ticks: (() => void)[] = [];
  const realInterval = g.setInterval;
  g.setInterval = (fn: () => void) => { ticks.push(fn); return 1; };
  const raf = g.requestAnimationFrame;
  g.requestAnimationFrame = (f: () => void) => { f(); return 0; };
  const layer = fakeLayer();
  const o = overlay("strip", { layer, calmMode: true });
  try {
    const id = nextId();
    const a = post("article", `<div class="text">They are destroying our country.</div><img id="pic">`);
    const size = (el: Element, w: number, h: number) => { (el as unknown as { getBoundingClientRect: unknown }).getBoundingClientRect = () => ({ top: 0, left: 0, width: w, height: h, right: w, bottom: h, x: 0, y: 0 }); };
    size(a, 600, 400); size(a.querySelector("#pic")!, 300, 200);
    const result = { ...loud, itemId: id, overall: { level: "high" as const, score: 0.9 }, media: [{ mediaIndex: 0, type: "image" as const, aiScore: 1, label: "likely_ai" as const, provider: "platform-label" as const }] };
    o.render(id, a, { status: "done", result });
    assert.deepEqual([...layer.boxes.keys()].sort(), [`badge:${id}#0`, `tab:${id}`, `veil:${id}`]);
    const syncs = layer.syncs;
    ticks.forEach((fn) => fn());
    assert.ok(layer.syncs > syncs, "the ticker lets the layer follow the page");
    // the page takes the element out
    a.remove();
    ticks.forEach((fn) => fn());
    assert.equal(layer.boxes.size, 0, "no box of that owner");
    assert.equal(o.counts!().pending, 0, "the entry and its state stay (the glue decides when the id is forgotten)");
    // …and attaches the SAME element again
    document.body.appendChild(a);
    ticks.forEach((fn) => fn());
    assert.deepEqual([...layer.boxes.keys()].sort(), [`badge:${id}#0`, `tab:${id}`, `veil:${id}`], "everything is back");
    // X swapped the <img>: the layer dropped the badge; the next tick puts it again
    layer.drop(`badge:${id}#0`);
    const puts = layer.puts.length;
    ticks.forEach((fn) => fn());
    assert.ok(layer.has(`badge:${id}#0`), "the badge is back within a tick");
    assert.equal(layer.puts.slice(puts).filter((p) => p.key === `badge:${id}#0`).length, 1);
  } finally { o.clear(); layer.destroy(); g.setInterval = realInterval; g.requestAnimationFrame = raf; }
});

// ── round 2, task 8: estimates are not techniques; the item's meta; teaser cards ───────────────
test("a picture estimate is not a wording technique: the pill reads clean, nothing is counted, the flash on opening is the clean colour, the buddy is quiet; the panel still lists it", () => {
  const colors: string[] = [];
  const animate = (window.HTMLElement.prototype as unknown as { animate?: unknown });
  animate.animate = function (frames: { outlineColor: string }[], opts: { iterations?: number }) { if (opts.iterations !== Infinity) colors.push(frames[0]!.outlineColor); return { cancel() {}, onfinish: null, oncancel: null }; };
  try {
    const only = (id: string) => base(id, { overall: { level: "medium", score: 0.5 }, signals: [{ key: "synthetic_media", score: 0.8, evidence: "six fingers" }, { key: "fear_framing", score: 0.1 }] });
    const id = nextId(), cleanId = nextId();
    const o = overlay("strip", { minScore: 0.5 });
    const a = post();
    const before = o.counts!().withSignals;
    o.render(id, a, { status: "done", result: only(id) });
    const pill = text(under(a)!.querySelector(".strip .labs"));
    const b = post();
    o.render(cleanId, b, { status: "done", result: base(cleanId) });
    assert.equal(pill, text(under(b)!.querySelector(".strip .labs")), "what a clean post says");
    assert.equal(pill, "No strong signals");
    assert.equal(o.counts!().withSignals, before, "not a post “with signals”");
    assert.equal(colors.length, 0, "no flash without a click");
    // opening the result flashes the post once, in the colour of a clean post
    click(under(b)!.querySelector("[data-toggle]"));
    o.render(id, a, { status: "done", result: only(id) });
    click(under(a)!.querySelector("[data-toggle]"));
    assert.equal(colors.length, 2);
    assert.equal(colors[1], colors[0], "the flash of a clean post");
    // the open panel is the one place a single-look estimate shows: a row with the word "estimate", no number
    const c = post();
    o.render(id, c, { status: "done", result: only(id) });
    const row = [...panelOf("strip", c).querySelectorAll(".row")].find((r) => r.querySelector('[data-why="synthetic_media"]'))!;
    assert.equal(text(row.querySelector(".val")), "estimate");
    o.clear();
    const buddy = overlay("buddy", { minScore: 0.5, features: { ...DEFAULT_FEATURES, factCheck: false } });
    const id2 = nextId();
    buddy.render(id2, post(), { status: "done", result: base(id2, { signals: [{ key: "synthetic_media", score: 0.8 }], media: [{ mediaIndex: 0, type: "image", aiScore: 0.8, label: "possible_ai", provider: "vision" }] }) });
    assert.ok(!fixed("fedo-buddy")!.querySelector(".bubble"), "one look of a model: the buddy stays quiet");
    assert.equal(fixed("fedo-buddy")!.querySelector("[data-orb]")!.getAttribute("data-ring"), "quiet");
    buddy.clear();
  } finally { delete animate.animate; }
});

test("meta: the author in the fixed cards and the log entry come from what the glue knows, not from guessed markup", () => {
  const meta = { handle: "example", displayName: "Example User", url: "https://x.com/example/status/5", text: "The text the scraper read." };
  for (const layout of ["hud", "focus"] as const) {
    const id = nextId();
    const o = overlay(layout);
    const a = post("article", `<div lang="en">no test ids here</div>`);
    o.render(id, a, { status: "pending", meta });
    assert.equal(text(fixed(`fedo-${layout}`)!.querySelector(".who .name")), "Example User @example", `${layout}: while pending`);
    o.render(id, a, { status: "done", result: base(id), meta });
    assert.equal(text(fixed(`fedo-${layout}`)!.querySelector(".who .name")), "Example User @example");
    o.render(id, a, { status: "done", result: base(id) });
    assert.equal(text(fixed(`fedo-${layout}`)!.querySelector(".who .name")), "@unknown", "no meta: read from the page as before");
    o.clear();
  }
  const fake = { innerText: "page text", textContent: "page text", querySelector: () => null } as unknown as HTMLElement;
  assert.deepEqual(authorFrom(fake, "x:1", meta), { handle: "example", displayName: "Example User" });
  assert.deepEqual(authorFrom(fake, "x:1", { handle: " @example " }), { handle: "example", displayName: undefined });
  assert.deepEqual(authorFrom(fake, "x:1", { handle: "", displayName: "Only a name" }), { handle: "unknown", displayName: undefined }, "no handle in the meta: as before");
  const e = entryFrom("x:1", fake, base("x:1", { slop: { level: "label", ai: true, reasons: ["chatbot_wording"], provider: "rules" } }), true, meta);
  assert.deepEqual([e.handle, e.displayName, e.url, e.text, e.slop, e.slopAi], ["example", "Example User", "https://x.com/example/status/5", "The text the scraper read.", true, true]);
  const bad = entryFrom("x:1", fake, base("x:1"), false, { url: "javascript:alert(1)" });
  assert.deepEqual([bad.url, bad.text, "slopAi" in bad], ["https://x.com/i/status/1", "page text", false], "only http(s) from the meta; no notice, no slopAi");
});

test("bar wording: no reasons → title and note only; bait_with_link in EN and DE; two different texts at most; a domain text needs a domain", () => {
  const id = nextId();
  const o = overlay("strip");
  const a = post();
  o.render(id, a, { status: "pending", link: scam({ reasons: [] }) });
  assert.equal(text(bar(a)!.querySelector(".bt")), "Possible scam link · covered");
  assert.equal(bar(a)!.querySelector(".bp"), null, "no empty sentence");
  assert.equal(text(bar(a)!.querySelector(".bn")), "A pattern match on wording and link. It can be wrong.");
  assert.ok(!/(^|\s)\.(\s|$)/.test(text(bar(a))), "no stray full stop");
  o.clear();
  assert.equal(linkSentence({ reasons: [] }, "en"), "");
  assert.equal(linkSentence({ reasons: ["future_reason" as LinkReason] }, "en"), "", "an unknown reason from a newer producer");
  assert.equal(linkSentence({ reasons: ["shortened_link"] }, "en"), "", "only a domain text, and no domain");
  assert.equal(linkSentence({ reasons: ["bait_with_link"] }, "en"), "Asks for likes, replies or follows and carries a link.");
  assert.equal(linkSentence({ reasons: ["bait_with_link"] }, "de"), "Bittet um Likes, Antworten oder Follows und enthält einen Link.");
  assert.equal(linkSentence({ reasons: ["invest_pitch", "earnings_claim", "dm_ask", "seed_phrase"] }, "en"), "Promises trading profits, moves the conversation to DMs, Telegram or WhatsApp.", "the first two DIFFERENT texts");
  assert.equal(linkSentence({ reasons: ["lookalike_domain", "wallet_connect"], domain: "paypa1.com" }, "de"), "Die Adresse ähnelt einer bekannten Marke und gehört nicht zu den Domains dieser Marke, die Contra kennt (paypa1.com), fordert auf, eine Wallet zu verbinden oder Token abzuholen.");
  assert.equal(linkSentence({ reasons: ["shortened_link", "reward"] }, "en"), "Promises a giveaway or free tokens.");
  // every reason of the contract has a text in both languages (the lookup table itself is checked by the typecheck)
  const all: LinkReason[] = ["wallet_connect", "seed_phrase", "send_to_receive", "reward", "invest_pitch", "earnings_claim", "recovery_contact", "dm_ask", "invite_link", "off_platform_contact",
    "shortened_link", "lookalike_domain", "userinfo_trick", "obfuscated_words", "defanged_link", "link_elsewhere", "affiliate_link", "comment_to_get", "bait_with_link"];
  for (const lang of LANGS) for (const r of all) {
    const s = linkSentence({ reasons: [r], domain: "example.org" }, lang);
    assert.ok(s.length > 10 && s.endsWith(".") && !s.includes("{"), `${lang} ${r}: ${s}`);
    assert.ok(!/scammer|betrüger/i.test(s));
    assert.ok(DICTS[lang][`block.r.${r}`], `${lang}: block.r.${r}`);
  }
});

// ── task 2: counting, live settings, whole pages, compact strip ───────────────────────────
test("counts(): what the page shows; a second overlay on the same page (settings change, re-created glue) does not double anything", () => {
  const ids = [nextId(), nextId(), nextId()];
  const posts = ids.map(() => { const a = document.createElement("article"); a.innerHTML = `<div class="text">t</div>`; return a as unknown as HTMLElement; });
  document.body.innerHTML = "";
  for (const p of posts) document.body.appendChild(p);
  const o = overlay("strip");
  const before = o.counts!();
  const feed = (ov: ReturnType<typeof overlay>) => {
    ov.render(ids[0]!, posts[0]!, { status: "done", result: { ...loud, itemId: ids[0]! } });
    ov.render(ids[1]!, posts[1]!, { status: "done", result: base(ids[1]!) });
    ov.render(ids[2]!, posts[2]!, { status: "pending" });
  };
  feed(o);
  const first = o.counts!();
  assert.deepEqual([first.analysed - before.analysed, first.withSignals - before.withSignals, first.pending], [2, 1, 1]);
  feed(o);
  assert.deepEqual(o.counts!(), first, "rendering again counts nothing again");
  o.clear();
  assert.equal(o.counts!().pending, 0);
  const again = overlay("hud");
  feed(again);
  assert.deepEqual(again.counts!(), first, "a new overlay on the same page: the same numbers");
  again.clear();
});

test("the stored totals and the log get every id at most once per page, also across overlays", async () => {
  let stats = 0, logs = 0;
  const store: Record<string, unknown> = {};
  g.chrome = { storage: { local: {
    get: async (key: string) => ({ [key]: store[key] }),
    set: async (o: Record<string, unknown>) => { for (const k of Object.keys(o)) { store[k] = o[k]; if (k === "fedo.ui.stats") stats++; if (k === "fedo.ui.log") logs++; } },
  }, onChanged: { addListener() {}, removeListener() {} } } };
  try {
    const id = nextId();
    const a = post();
    const one = createOverlay({ layout: "strip", lang: "en" });
    one.render(id, a, { status: "done", result: { ...loud, itemId: id, link: scam({ action: "hint" }), ad: { kind: "hidden", pattern: "personal_recommendation" }, postKind: { key: "claim", score: 0.7, provider: "rules" } } });
    one.render(id, a, { status: "done", result: { ...loud, itemId: id } });
    one.configure!({ minScore: 0.3 });
    await tick(5);
    one.clear();
    const two = createOverlay({ layout: "strip", lang: "en" });
    two.render(id, a, { status: "done", result: { ...loud, itemId: id } });
    await tick(5);
    two.clear();
    assert.deepEqual([stats, logs], [1, 1]);
    const entry = (store["fedo.ui.log"] as { id: string; link?: unknown; ad?: unknown; postKind?: unknown }[])[0]!;
    assert.deepEqual([entry.id, entry.link, entry.ad, entry.postKind], [id, { action: "hint", kind: "scam" }, "hidden", "claim"], "the three new log fields come from the result");
  } finally {
    delete g.chrome;
  }
});

test("configure(): new settings apply to the living overlay: the open panel stays open, the threshold and the switches change", () => {
  const id = nextId();
  const o = overlay("strip", { cloud: false });
  const a = post();
  o.render(id, a, { status: "done", result: withClaim(id, { signals: [{ key: "fear_framing", score: 0.6, evidence: "destroying our country" }, { key: "anger_framing", score: 0.4, evidence: "wake up" }] }) });
  click(under(a)!.querySelector("[data-toggle]"));
  click(under(a)!.querySelector('[data-why="fear_framing"]'));
  const host = boxOf(a, "fedo-overlay");
  assert.equal(under(a)!.querySelectorAll(".panel .fx").length, 1);
  o.configure!({ minScore: 0.4 });
  assert.equal(boxOf(a, "fedo-overlay"), host, "the same host: nothing was destroyed");
  assert.ok(under(a)!.querySelector(".panel"), "the panel is still open");
  assert.ok(under(a)!.querySelector(".whybox"), "and so is the opened technique");
  assert.equal(under(a)!.querySelectorAll(".panel .fx").length, 2, "the lower threshold shows the second technique's effect");
  o.configure!({ features: { ...DEFAULT_FEATURES, factCheck: false } });
  assert.equal(under(a)!.querySelector("[data-fc-check]"), null);
  o.configure!({ features: DEFAULT_FEATURES, calmMode: true });
  assert.ok(under(a)!.querySelector("[data-fc-check]"));
  o.clear();
});

test("pill at the top switched off: whole-page items: the “strip” preference shows as the top-right card; nothing is appended to the page or the article", () => {
  const part = `<h1 data-fedo-part="ID">Headline</h1><p data-fedo-part="ID">Body paragraph one.</p>`;
  const cases: [string, () => HTMLElement, boolean][] = [
    ["body anchor", () => { document.body.innerHTML = "<p>page</p>"; return document.body as unknown as HTMLElement; }, true],
    ["web item anchored on <article>", () => post("article"), true],
    ["web item anchored on <main>", () => post("main"), true],
    ["web item whose <div> holds the body paragraphs", () => post("div", part), true],
    ["web item anchored on the headline block only", () => post("header", `<h1 data-fedo-part="ID">Headline</h1>`), false],
  ];
  for (const [name, make, whole] of cases) {
    const id = nextId("web");
    const o = overlay("strip", { cloud: true, prefs: { topPill: false } });
    const a = make();
    o.render(id, a, { status: "pending" });
    o.render(id, a, { status: "done", result: withClaim(id, { ad: { kind: "hidden", pattern: "paid_links" } }) });
    assert.equal(!!document.querySelector("fedo-hud"), whole, `${name}: hud`);
    assert.equal(under(a) === null, whole, `${name}: no tab for a whole page`);
    assert.equal(a.querySelector("fedo-overlay"), null, `${name}: nothing of ours in the page element`);
    if (whole) {
      const hud = fixed("fedo-hud")!;
      assert.equal(hud.querySelector("[data-fold]")!.getAttribute("aria-expanded"), "false", `${name}: the card starts folded`);
      assert.equal(hud.querySelector(".panel"), null, `${name}: folded = the summary line, not the panel`);
      click(hud.querySelector("[data-fold]"));
      assert.equal(hud.querySelectorAll(".claims [data-fc-check]").length, 2, `${name}: the opened card keeps all claims with their buttons`);
      assert.ok(hud.querySelector(".who .chip.ad.hidden"), `${name}: and shows the advertising chip`);
    } else {
      assert.ok(under(a)!.querySelector(".strip"), `${name}: an ordinary strip`);
    }
    o.clear();
  }
  // a teaser card is an ordinary post, whatever element it is
  const o = overlay("strip", { prefs: { topPill: false } });
  const card = post("article");
  o.render("web:c1", card, { status: "done", result: base("web:c1") });
  assert.equal(document.querySelector("fedo-hud"), null);
  assert.ok(under(card)!.querySelector(".strip"));
  // an article item arrives on the same page: the card's strip goes, the page uses the top-right card; when it leaves, the strip is back
  const art = document.createElement("main") as unknown as HTMLElement;
  document.body.appendChild(art);
  const id = nextId("web");
  o.render(id, art, { status: "done", result: base(id) });
  assert.ok(document.querySelector("fedo-hud"));
  assert.equal(under(card), null);
  o.remove(id);
  assert.equal(document.querySelector("fedo-hud"), null);
  assert.ok(under(card)!.querySelector(".strip"));
  o.clear();
  // round 2: teaser cards carry data-fedo-part on their headline and lead (for the marks), and a lead can be a <p>.
  // The prefix is exact now (cards web:c…, articles web:a…): such a card is NOT a whole page and keeps its tab.
  const cards = overlay("strip", { prefs: { topPill: false } });
  const teaser = post("div", `<h3 data-fedo-part="web:c0ffee">Headline</h3><p data-fedo-part="web:c0ffee">The lead of the teaser.</p>`);
  cards.render("web:c0ffee", teaser, { status: "done", result: base("web:c0ffee") });
  assert.equal(document.querySelector("fedo-hud"), null, "a card with a marked <p> lead is an ordinary post");
  assert.ok(under(teaser)!.querySelector(".strip"), "it keeps its tab");
  const article = post("div", part.replaceAll("ID", "web:a0ffee"));
  cards.render("web:a0ffee", article, { status: "done", result: base("web:a0ffee") });
  assert.ok(document.querySelector("fedo-hud"), "an article (web:a…) whose anchor holds the body paragraphs: the top-right card");
  assert.equal(under(article), null);
  cards.clear();
  // other layout preferences are not touched
  const b = overlay("buddy");
  document.body.innerHTML = "<p>page</p>";
  b.render("web:whole-buddy", document.body as unknown as HTMLElement, { status: "done", result: withClaim("web:whole-buddy") });
  assert.ok(document.querySelector("fedo-buddy"));
  assert.equal(document.querySelector("fedo-hud"), null);
  assert.equal(document.querySelector("fedo-overlay"), null, "never a tab for the page itself");
  b.clear();
});

test("compact tab: an anchor narrower than 360 px gets data-compact; 600 px and unknown (0) keep the normal form; same HTML either way", () => {
  const html: string[] = [];
  for (const [width, compact] of [[300, true], [600, false], [0, false]] as const) {
    const o = overlay("strip", { cloud: true });
    const a = post();
    (a as unknown as { getBoundingClientRect: unknown }).getBoundingClientRect = () => ({ top: 0, left: 0, width, height: 200 });
    o.render("web:c7", a, { status: "done", result: withClaim("web:c7") });
    const host = boxOf(a, "fedo-overlay")!;
    assert.equal(host.hasAttribute("data-compact"), compact, `${width}px`);
    assert.equal(host.shadowRoot!.querySelectorAll(".view > .bar").length, 1, `${width}px: one line`);
    html.push(host.shadowRoot!.querySelector(".view")!.innerHTML);
    o.clear();
  }
  assert.equal(html[0], html[1], "CSS only: the HTML of the normal form does not change");
  const o = overlay("hud");
  const a = post();
  (a as unknown as { getBoundingClientRect: unknown }).getBoundingClientRect = () => ({ top: 0, left: 0, width: 300, height: 200 });
  // hidden advertising: a chip that is on the post in every layout
  o.render("x:compact-hud", a, { status: "done", result: withClaim("x:compact-hud", { ad: { kind: "hidden", pattern: "personal_recommendation", provider: "rules" } }) });
  assert.equal(boxOf(a, "fedo-overlay")!.hasAttribute("data-compact"), true, "the narrow form (the quiet tags hidden, the small inset) holds in every layout");
  o.clear();
});

// ── picture badges: boxes in the layer, on the picture the scraper marked ─────────────────────
test("picture badge: media entry i is a box whose target is the element marked data-fedo-media=\"<id>#<i>\" (also outside the anchor); unmarked entries keep the DOM order; nothing is written into the page", () => {
  const raf = g.requestAnimationFrame;
  g.requestAnimationFrame = (f: () => void) => { f(); return 0; };
  const layer = fakeLayer();
  try {
    const id = nextId("web");
    const a = post("header", `<h1>Headline</h1><div class="lead"><img id="first"></div>`);
    const body = document.createElement("div");
    body.innerHTML = `<figure class="fig"><img id="marked" data-fedo-media="${id}#0"></figure>`;
    document.body.appendChild(body);
    const rect = (top: number, left: number, w: number, h: number) => () => ({ top, left, width: w, height: h, right: left + w, bottom: top + h, x: left, y: top });
    for (const [sel, r] of [[".lead", rect(0, 0, 600, 300)], ["#first", rect(0, 0, 600, 300)], [".fig", rect(400, 0, 600, 300)], ["#marked", rect(400, 20, 500, 300)]] as const)
      (document.querySelector(sel) as unknown as { getBoundingClientRect: unknown }).getBoundingClientRect = r;
    const page = document.body.innerHTML;
    const o = overlay("hud", { features: DEFAULT_FEATURES, layer });
    // the platform's label is a fact: it gets a badge whatever the reader's switches say
    const fact = { mediaIndex: 0, type: "image" as const, aiScore: 1, label: "likely_ai" as const, provider: "platform-label" as const };
    o.render(id, a, { status: "done", result: base(id, { media: [fact] }) });
    const put = layer.boxes.get(`badge:${id}#0`);
    assert.ok(put, "a badge box for media entry 0");
    assert.equal(put!.spec.target, document.querySelector("#marked"), "on the marked picture, outside the anchor");
    assert.deepEqual([put!.spec.kind, put!.spec.owner, put!.spec.post], ["badge", id, a]);
    assert.equal(put!.node.tagName, "FEDO-MEDIA");
    assert.equal(document.body.querySelector("fedo-media"), null, "no badge element inside the page");
    assert.equal(document.body.innerHTML.replace(/ data-fedo-id="[^"]*"/g, "").replace(/<fedo-hud[\s\S]*?<\/fedo-hud>/, ""), page, "the page is as it was (no position written on a picture's parent)");
    o.clear();
    assert.equal(layer.boxes.size, 0);
    // no mark: the DOM order
    const id2 = nextId();
    const b = post("article", `<div class="lead"><img id="only"></div>`);
    (b.querySelector(".lead") as unknown as { getBoundingClientRect: unknown }).getBoundingClientRect = rect(0, 0, 600, 300);
    (b.querySelector("#only") as unknown as { getBoundingClientRect: unknown }).getBoundingClientRect = rect(0, 0, 600, 300);
    const o2 = overlay("hud", { features: DEFAULT_FEATURES, layer });
    o2.render(id2, b, { status: "done", result: base(id2, { media: [fact] }) });
    assert.equal(layer.boxes.get(`badge:${id2}#0`)?.spec.target, b.querySelector("#only"));
    // the AI banner switched off: the badge goes
    o2.configure!({ features: { ...DEFAULT_FEATURES, mediaCheck: false } });
    assert.ok(!layer.has(`badge:${id2}#0`));
    o2.clear();
  } finally {
    g.requestAnimationFrame = raf;
    layer.destroy();
  }
});

// ── task 1: log helpers ──────────────────────────────────────────────────────────────────
test("log helpers: a three-member fake anchor is enough for non-web ids; web items use the page's host and address", () => {
  const fake = { innerText: "post x:1", textContent: "post x:1", querySelector: () => null } as unknown as HTMLElement;
  assert.deepEqual(authorFrom(fake), { handle: "unknown", displayName: undefined });
  assert.deepEqual(authorFrom(fake, "x:1"), { handle: "unknown", displayName: undefined });
  const e = entryFrom("x:1", fake, { itemId: "x:1", signals: [], source: "local", latencyMs: 1 }, false);
  assert.deepEqual([e.platform, e.text, e.url, e.link, e.ad, e.postKind], ["x", "post x:1", "https://x.com/i/status/1", undefined, undefined, undefined]);
  assert.ok(!("link" in e) && !("ad" in e) && !("postKind" in e), "older results add no empty fields");
  const full = entryFrom("x:2", fake, { itemId: "x:2", signals: [], source: "local", latencyMs: 1, link: scam(), ad: { kind: "labelled", by: "platform" }, postKind: { key: "news", score: 0.9, provider: "model" } }, false);
  assert.deepEqual([full.link, full.ad, full.postKind], [{ action: "block", kind: "scam" }, "labelled", "news"]);

  const had = Object.getOwnPropertyDescriptor(g, "location");
  Object.defineProperty(g, "location", { value: { hostname: "www.thesun.co.uk", href: "https://www.thesun.co.uk/news/123/story/" }, configurable: true });
  try {
    assert.deepEqual(authorFrom(fake, "web:abc"), { handle: "thesun.co.uk" });
    assert.equal(postUrl("web:abc", fake), "https://www.thesun.co.uk/news/123/story/");
    const card = { querySelector: (sel: string) => (sel === "a[href]" ? { href: "https://www.thesun.co.uk/sport/9/teaser/" } : null) } as unknown as HTMLElement;
    assert.equal(postUrl("web:c4", card), "https://www.thesun.co.uk/sport/9/teaser/", "a teaser card links to its own article");
    assert.equal(postUrl("web:c5", fake), "https://www.thesun.co.uk/news/123/story/", "a card without a link falls back to the page");
    const scripted = { querySelector: () => ({ href: "javascript:alert(1)" }) } as unknown as HTMLElement;
    assert.equal(postUrl("web:c6", scripted), "https://www.thesun.co.uk/news/123/story/", "only http(s)");
    assert.equal(entryFrom("web:abc", fake, { itemId: "web:abc", signals: [], source: "local", latencyMs: 1 }, false).handle, "thesun.co.uk");
    // non-web ids never read the page address
    assert.deepEqual(authorFrom(fake, "x:1"), { handle: "unknown", displayName: undefined });
  } finally {
    if (had) Object.defineProperty(g, "location", had); else delete g.location;
  }
});

// ── marks: the overlay only tells the marker (ui/marks.ts) the state of each post; a recording fake stands in ─────────
function fakeMarker(can = true) {
  const m = {
    updates: [] as ({ id: string } & MarkerState)[], dropped: [] as string[], focused: [] as [string, string | undefined][], cleared: 0,
    why: new Map<string, Missing>(),
    can: () => can,
    update(id: string, s: MarkerState) { m.updates.push({ id, ...s }); },
    drop(id: string) { m.dropped.push(id); },
    missing: (id: string, key: string) => m.why.get(`${id}|${key}`),
    focus(id: string, key: string | undefined) { m.focused.push([id, key]); return undefined; },
    clear() { m.cleared++; },
    last: (id: string) => [...m.updates].reverse().find((u) => u.id === id)!,
  };
  return m;
}

test("marks wiring: every render tells the marker anchor, result, on screen, open and blocked; covered, dimmed and unfinished posts are blocked", () => {
  const marker = fakeMarker();
  const id = nextId();
  const o = overlay("strip", { marker, minScore: 0.5 });
  const a = post();
  const result = base(id, { overall: { level: "medium", score: 0.6 }, signals: [
    { key: "fear_framing", score: 0.8, evidence: "destroying our country" },
    { key: "urgency_language", score: 0.7, evidence: "act before midnight" },
    { key: "anger_framing", score: 0.65, evidence: "a caption in the picture" },
    { key: "sensationalism", score: 0.6, evidence: "cut off" },
    { key: "scapegoating", score: 0.55, evidence: "somewhere else" },
  ] });
  o.render(id, a, { status: "pending" });
  assert.deepEqual([marker.last(id).result, marker.last(id).blocked, marker.last(id).anchor === a], [undefined, true, true], "pending: no result, blocked");
  o.render(id, a, { status: "done", result });
  assert.deepEqual([marker.last(id).result, marker.last(id).onScreen, marker.last(id).open, marker.last(id).blocked], [result, true, false, false], "always-on marks need no open panel");
  click(under(a)!.querySelector("[data-toggle]"));
  assert.equal(marker.last(id).open, true, "the panel is open");
  // why a quote is not marked: one quiet line per reason, right under that quote
  marker.why.set(`${id}|urgency_language`, "spoken");
  marker.why.set(`${id}|anger_framing`, "inPicture");
  marker.why.set(`${id}|sensationalism`, "notShown");
  marker.why.set(`${id}|scapegoating`, "notInText");
  o.render(id, a, { status: "done", result });
  const rows = [...under(a)!.querySelectorAll(".panel .row")];
  assert.equal(rows[0]!.querySelector(".nit"), null, "found in the text: nothing to explain");
  assert.deepEqual(rows.slice(1, 5).map((r) => text(r.querySelector(".nit"))), [t("en", "panel.spoken"), t("en", "panel.inPicture"), t("en", "panel.notShown"), t("en", "panel.notInText")]);
  assert.equal(rows[1]!.querySelector(".nit")!.previousElementSibling!.className, "ev", "right under that quote");
  // a technique row: its phrase gets the stronger mark; closing the row clears it
  click(under(a)!.querySelector('[data-why="fear_framing"]'));
  assert.deepEqual(marker.focused.at(-1), [id, "fear_framing"]);
  click(under(a)!.querySelector('[data-why="fear_framing"]'));
  assert.deepEqual(marker.focused.at(-1), [id, undefined]);
  // the legend of the marks sits under the technique rows while marks are on and possible
  assert.ok(under(a)!.querySelector(".panel .rows + .legend"), "the legend");
  click(under(a)!.querySelector("[data-toggle]"));
  assert.equal(marker.last(id).open, false, "closed again");
  // a possible scam link covers the post: blocked, and its marks are dropped
  o.render(id, a, { status: "done", result: { ...result, link: scam() } });
  assert.equal(a.getAttribute("data-fedo-collapsed"), "");
  assert.equal(marker.last(id).blocked, true);
  assert.ok(marker.dropped.includes(id));
  o.render(id, a, { status: "done", result });
  assert.equal(marker.last(id).blocked, false);
  o.render(id, a, { status: "error", message: "x" });
  assert.deepEqual([marker.last(id).result, marker.last(id).blocked], [undefined, true]);
  const drops = marker.dropped.length;
  o.remove(id);
  assert.equal(marker.dropped.length, drops + 1, "remove() drops the post's marks");
  o.clear();
  assert.equal(marker.cleared, 1, "clear() clears the marker");

  // calm mode dims a high post: blocked until the reader reveals it
  const calm = fakeMarker();
  const id2 = nextId();
  const c = overlay("strip", { marker: calm, calmMode: true });
  const b = post();
  c.render(id2, b, { status: "done", result: { ...result, itemId: id2, overall: { level: "high", score: 0.9 } } });
  assert.equal(calm.last(id2).blocked, true);
  click(under(b)!.querySelector("[data-reveal]"));
  assert.equal(calm.last(id2).blocked, false);
  c.clear();

  // the top-right card: "open" = the open card's post; folding the card closes it; no legend when marks are off or impossible
  for (const [prefs, can, legend] of [[{ marks: "always" }, true, true], [{ marks: "off" }, true, false], [{ marks: "always" }, false, false]] as const) {
    const hm = fakeMarker(can);
    const id3 = nextId();
    const hud = overlay("hud", { marker: hm, prefs: { ...prefs, hudFolded: false } });
    hud.render(id3, post(), { status: "done", result: { ...result, itemId: id3 } });
    assert.equal(hm.last(id3).open, true, "the card is open for the post in view");
    assert.equal(!!fixed("fedo-hud")!.querySelector(".legend"), legend, JSON.stringify(prefs));
    click(fixed("fedo-hud")!.querySelector("[data-fold]"));
    assert.equal(hm.last(id3).open, false, "folded card");
    hud.clear();
  }
  // a marker that throws never breaks a render
  const broken = { ...fakeMarker(), update() { throw new Error("marks"); }, missing() { throw new Error("marks"); }, drop() { throw new Error("marks"); }, clear() { throw new Error("marks"); } };
  const id4 = nextId();
  const safe = overlay("strip", { marker: broken as never });
  const d = post();
  assert.doesNotThrow(() => { safe.render(id4, d, { status: "done", result: { ...result, itemId: id4 } }); click(under(d)!.querySelector("[data-toggle]")); safe.remove(id4); safe.clear(); });
});

// ══ review fixes 2026-12-09 ══════════════════════════════════════════════════════════════════════════
test("K4: advertising that rests on a model's answer reads as an estimate on the chip, in its title and in the panel (EN + DE); a rule's finding and a platform label stay plain", () => {
  for (const lang of LANGS) {
    const word = lang === "de" ? "Schätzung" : "estimate";
    const starts = lang === "de" ? "Schätzung eines KI-Modells: " : "An AI model's estimate: ";
    for (const kind of ["labelled", "hidden"] as const) {
      const plain = kind === "hidden" ? (lang === "de" ? "Versteckte Werbung" : "Hidden advertising") : lang === "de" ? "Gekennzeichnete Werbung" : "Labelled advertising";
      const ad = (provider: "model" | "rules"): AnalysisResult["ad"] => (kind === "hidden" ? { kind, pattern: "personal_recommendation", provider } : { kind, by: "author", provider });
      for (const layout of LAYOUTS) {
        const id = nextId();
        const o = overlay(layout, { lang });
        const a = post();
        o.render(id, a, { status: "done", result: base(id, { ad: ad("model") }) });
        const panel = panelOf(layout, a);
        // every chip that names the advertising: in the tab (hidden: all layouts; labelled: strip) and in the panel's own row
        const chips = [...(under(a)?.querySelectorAll(".chip.ad") ?? []), ...panel.querySelectorAll(".chips .chip.ad")];
        assert.ok(chips.length >= 1, `${lang} ${layout} ${kind}: a chip`);
        for (const chip of chips) {
          assert.equal(text(chip), `${plain} · ${lang === "de" ? "eine Schätzung" : "an estimate"}`, `${lang} ${layout} ${kind}`);
          assert.ok(chip.getAttribute("title")!.includes(word) && chip.getAttribute("title")!.startsWith(starts), `${lang} ${layout} ${kind}: the title says estimate`);
        }
        assert.ok(text(panel.querySelector(".adbox")).startsWith(starts), `${lang} ${layout} ${kind}: the box starts with the estimate wording`);
        assert.ok(!text(panel.querySelector(".adbox")).includes(t(lang, "ad.labelled.authorPlain")), "never the flat sentence");
        o.clear();
      }
      // rules: the chip is unchanged
      const id = nextId();
      const o = overlay("strip", { lang });
      const a = post();
      o.render(id, a, { status: "done", result: base(id, { ad: ad("rules") }) });
      assert.equal(text(under(a)!.querySelector(".chip.ad")), plain);
      assert.ok(!words(under(a)).includes(word), `${lang} ${kind}: no “estimate” for a rule's finding`);
      o.clear();
    }
    // a platform label is a fact about the item, whoever passed it on
    const id = nextId();
    const o = overlay("strip", { lang });
    const a = post();
    o.render(id, a, { status: "done", result: base(id, { ad: { kind: "labelled", by: "platform", provider: "model" } }) });
    assert.equal(text(under(a)!.querySelector(".chip.ad")), lang === "de" ? "Gekennzeichnete Werbung" : "Labelled advertising");
    assert.equal(under(a)!.querySelector(".chip.ad")!.getAttribute("title"), t(lang, "ad.labelled.platform"));
    o.clear();
  }
  // the log entry carries the fact that it is a model's notice (the dashboard words its tag the same way)
  const anchor = { innerText: "post", textContent: "post", querySelector: () => null } as unknown as HTMLElement;
  assert.equal(entryFrom("x:1", anchor, base("x:1", { ad: { kind: "hidden", provider: "model" } }), false).adModel, true);
  assert.equal(entryFrom("x:1", anchor, base("x:1", { ad: { kind: "hidden", provider: "rules" } }), false).adModel, undefined);
  assert.equal(entryFrom("x:1", anchor, base("x:1", { ad: { kind: "labelled", by: "platform", provider: "model" } }), false).adModel, undefined);
});

// ── the fixed cards remember the reader's fold choice (UiPrefs.hudFolded / focusFolded) ─────────────────────────────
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

test("pill at the top switched off: the top-right card on a news article starts folded; the reader's choice is stored and holds on the next page", async () => {
  try {
    // default prefs: the article (web:a…, anchor <article>) gets the card, folded to its header and one summary line
    const store = prefStorage({ topPill: false });
    const o = createOverlay({ stats: false, lang: "en" });
    await tick();
    const id = nextId("web:a");
    const a = post("article");
    o.render(id, a, { status: "done", result: { ...loud, itemId: id } });
    let hud = fixed("fedo-hud")!;
    assert.ok(hud, "a whole-page item: the top-right card");
    assert.equal(hud.querySelector("[data-fold]")!.getAttribute("aria-expanded"), "false", "folded");
    assert.equal(hud.querySelector(".panel"), null, "not the panel");
    assert.ok(hud.querySelector(".view .strip .labs"), "the one-line summary");
    // the reader opens it: stored
    click(hud.querySelector("[data-fold]"));
    assert.ok(hud.querySelector(".panel"));
    await tick();
    assert.equal(store.last().hudFolded, false, "the choice is written");
    assert.equal(store.last().layout, "strip", "with the other prefs as they were");
    o.clear();
    await tick();

    // the next page: the stored choice holds
    prefStorage({ hudFolded: false, topPill: false });
    const next = createOverlay({ stats: false, lang: "en" });
    await tick();
    const id2 = nextId("web:a");
    next.render(id2, post("article"), { status: "done", result: { ...loud, itemId: id2 } });
    hud = fixed("fedo-hud")!;
    assert.equal(hud.querySelector("[data-fold]")!.getAttribute("aria-expanded"), "true", "starts open");
    assert.ok(hud.querySelector(".panel"));
    // folding it again is stored too
    const again = prefStorage({ hudFolded: false, topPill: false });
    click(hud.querySelector("[data-fold]"));
    await tick();
    assert.equal(again.last().hudFolded, true);
    next.clear();
    await tick();

    // prefs forced by the options (playground, tests) are never written
    const forced = prefStorage({ topPill: false });
    const fixedOne = createOverlay({ stats: false, lang: "en", prefs: { hudFolded: false, topPill: false } });
    const id3 = nextId("web:a");
    fixedOne.render(id3, post("article"), { status: "done", result: { ...loud, itemId: id3 } });
    click(fixed("fedo-hud")!.querySelector("[data-fold]"));
    await tick();
    assert.equal(forced.sets.length, 0);
    fixedOne.clear();
  } finally { delete g.chrome; await tick(); }
});

test("pill at the top switched off: the card waits for the saved prefs: a stored open card is never drawn folded first; prefs that cannot be read give the default", async () => {
  const made: ReturnType<typeof createOverlay>[] = [];
  try {
    prefStorage({ hudFolded: false, topPill: false });
    const o = createOverlay({ stats: false, lang: "en" });
    made.push(o);
    // the glue renders right after it created the overlay, while the saved prefs are still on their way
    const id = nextId("web:a");
    o.render(id, post("article"), { status: "done", result: { ...loud, itemId: id } });
    assert.equal(!!document.querySelector("fedo-hud"), false, "no card before the prefs are in");
    await tick();
    const hud = fixed("fedo-hud")!;
    assert.ok(hud, "drawn once they are in");
    assert.equal(hud.querySelector("[data-fold]")!.getAttribute("aria-expanded"), "true", "open, as stored");
    o.clear();
    await tick();

    g.chrome = { storage: { local: { get: async () => { throw new Error("no storage"); }, set: async () => {} }, onChanged: { addListener() {}, removeListener() {} } } };
    const broken = createOverlay({ stats: false, lang: "en" });
    made.push(broken);
    const id2 = nextId("web:a");
    broken.render(id2, post("article"), { status: "done", result: { ...loud, itemId: id2 } });
    await tick();
    // the default has the pill at the top on (no prefs could be read, so topPill:false cannot be stored here): the card comes with a
    // press on the pill, and it is folded, the default
    assert.equal(document.querySelector("fedo-hud"), null, "the default: no card by itself on an article");
    click(fixed("fedo-top")?.querySelector("[data-pill]"));
    assert.equal(fixed("fedo-hud")?.querySelector("[data-fold]")?.getAttribute("aria-expanded"), "false", "the default: folded");
  } finally { for (const o of made) o.clear(); delete g.chrome; await tick(); }
});

test("focus: open by default; collapsing into the orb and opening again are stored and hold on the next page", async () => {
  try {
    const store = prefStorage({ layout: "focus" });
    const o = createOverlay({ stats: false, lang: "en" });
    await tick();
    const id = nextId();
    o.render(id, post(), { status: "done", result: { ...loud, itemId: id } });
    assert.ok(fixed("fedo-focus"), "open");
    click(fixed("fedo-focus")!.querySelector("[data-collapse]"));
    assert.equal(document.querySelector("fedo-focus"), null);
    await tick();
    assert.equal(store.last().focusFolded, true, "collapsing is written");
    click(fixed("fedo-buddy")!.querySelector("[data-orb]"));
    assert.ok(fixed("fedo-focus"), "the orb opens it again");
    await tick();
    assert.equal(store.last().focusFolded, false, "and so is opening");
    o.clear();
    await tick();

    prefStorage({ layout: "focus", focusFolded: true });
    const next = createOverlay({ stats: false, lang: "en" });
    await tick();
    const id2 = nextId();
    next.render(id2, post(), { status: "done", result: { ...loud, itemId: id2 } });
    assert.equal(document.querySelector("fedo-focus"), null, "starts collapsed");
    assert.ok(fixed("fedo-buddy")!.querySelector("[data-orb]"), "the orb is there to open it");
    next.clear();
  } finally { delete g.chrome; await tick(); }
});

test("hidden advertising, German: the limit note says what CONTRA may have missed, not that the post lacks a label", () => {
  const id = nextId();
  const o = overlay("hud", { lang: "de", prefs: { hudFolded: false } });
  o.render(id, post(), { status: "done", result: base(id, { ad: { kind: "hidden", pattern: "personal_recommendation", evidence: "Mit meinem Code GLOW20", provider: "rules" } }) });
  const cap = text(fixed("fedo-hud")!.querySelector(".adbox .cap"));
  assert.equal(cap, "Gelesen wurde nur der Text. Einen Hinweis im Bild oder Video kann Contra übersehen haben.");
  assert.ok(cap.includes("übersehen"));
  o.clear();
});

test("slop mode “Off” and “Hide this label” really take the pattern out of the result line (it is not named as a technique instead); nothing reads “pattern pattern”", () => {
  const slopResult = (id: string, more: AnalysisResult["signals"] = []) => base(id, { overall: { level: "low", score: 0.3 }, slop: notice(), signals: [{ key: "possible_ai_slop", score: 0.9 }, ...more] });
  for (const lang of LANGS) {
    const named = lang === "de" ? "Massenware" : "Mass-produced";
    // (1) the reader's setting "off" = nothing
    const id = nextId();
    const off = overlay("strip", { lang, prefs: { slopMode: "off" } });
    const a = post();
    off.render(id, a, { status: "done", result: slopResult(id) });
    assert.equal(under(a)!.querySelector('[data-chip="slop"]'), null, "no chip");
    assert.ok(!words(under(a)!.querySelector(".strip")).includes(named), `${lang} off: the line does not name the pattern`);
    assert.ok(!under(a)!.querySelector("[data-toggle]")!.getAttribute("aria-label")!.includes(named), `${lang} off: nor does its accessible name`);
    assert.ok(text(under(a)!.querySelector(".strip")).includes(t(lang, "focus.clean")), "nothing else was found: the line says so");
    off.clear();
    // (3) another loud technique next to it stays in the line
    const id3 = nextId();
    const off3 = overlay("strip", { lang, prefs: { slopMode: "off" } });
    const c = post();
    off3.render(id3, c, { status: "done", result: slopResult(id3, [{ key: "fear_framing", score: 0.8, evidence: "destroying our country" }]) });
    const line = words(under(c)!.querySelector(".strip"));
    assert.ok(!line.includes(named) && line.includes(lang === "de" ? "Angst-Framing" : "Fear framing"), line);
    off3.clear();
    // (2) mode "label": the chip shows (the line does not name the pattern a second time); after "Hide this label" it still does not
    const id2 = nextId();
    const lab = overlay("strip", { lang, prefs: { slopMode: "label" } });
    const b = post();
    lab.render(id2, b, { status: "done", result: slopResult(id2) });
    assert.ok(under(b)!.querySelector('[data-chip="slop"]'));
    assert.ok(!words(under(b)!.querySelector(".strip")).includes(named));
    assert.ok(!text(under(b)!.querySelector(".strip")).includes(t(lang, "focus.clean")), "beside the chip the line never says “No strong signals”");
    click(under(b)!.querySelector('[data-chip="slop"]'));
    click(under(b)!.querySelector("[data-slop-dismiss]"));
    assert.equal(under(b)!.querySelector('[data-chip="slop"]'), null, "dismissed");
    assert.ok(!words(under(b)!.querySelector(".strip")).includes(named), `${lang}: hidden means hidden, not “named as a technique instead”`);
    lab.render(id2, b, { status: "done", result: slopResult(id2) });
    assert.ok(!words(under(b)!.querySelector(".strip")).includes(named), "also after a re-render");
    lab.clear();
    // (4) wherever the pattern IS named (the panel's ranking, the folded hud card with the label on), its value word does not double its name
    for (const layout of LAYOUTS) {
      const id4 = nextId();
      const o = overlay(layout, { lang, prefs: { slopMode: "label" } });
      const d = post();
      o.render(id4, d, { status: "done", result: slopResult(id4, [{ key: "fear_framing", score: 0.8, evidence: "destroying our country" }]) });
      const all = `${words(under(d))} ${words(panelOf(layout, d))} ${under(d)?.querySelector("[data-toggle]")?.getAttribute("aria-label") ?? ""}`;
      assert.doesNotMatch(all, /pattern\s+pattern|Muster\s+Muster/, `${lang} ${layout}`);
      assert.match(words(panelOf(layout, d)), lang === "de" ? /Massenware-Muster\s+Treffer/ : /Mass-produced pattern\s+match/, `${lang} ${layout}: the panel row`);
      o.clear();
    }
  }
});

test("the old name is on screen nowhere: the focus panel's accessible name says Contra; no text or attribute value of any layout says “Fedo”", () => {
  const seen: string[] = [];
  for (const layout of LAYOUTS) {
    const id = nextId();
    const o = overlay(layout, { cloud: true });
    const a = post();
    o.render(id, a, { status: "done", result: withClaim(id, { ad: { kind: "hidden", pattern: "personal_recommendation", evidence: "Use my code GLOW20", provider: "rules" }, slop: notice() }) });
    if (layout === "focus") {
      const aside = fixed("fedo-focus")!.querySelector("aside.focus")!;
      assert.ok(aside.getAttribute("aria-label")!.startsWith("Contra"), aside.getAttribute("aria-label")!);
      assert.equal(aside.getAttribute("aria-label"), `Contra · ${t("en", "focus.title")}`);
    }
    panelOf(layout, a);
    for (const root of [under(a), fixed("fedo-hud"), fixed("fedo-focus"), fixed("fedo-buddy")]) if (root) seen.push(html(root));
    o.clear();
  }
  assert.ok(seen.length >= 6);
  // element and attribute NAMES keep the old prefix on purpose (fedo-hud, data-fedo-id): they are lower case and never shown
  for (const s of seen) assert.doesNotMatch(s, /\bFedo\b/);
});

test("a box the layer dropped between two ticks (tab, cover, veil) is put back by the next tick: exactly one put each, then nothing", () => {
  const ticks: (() => void)[] = [];
  const realInterval = g.setInterval;
  g.setInterval = (fn: () => void) => { ticks.push(fn); return 1; };
  const layer = fakeLayer();
  const o = overlay("strip", { layer, calmMode: true });
  try {
    const tabId = nextId(), coverId = nextId(), veilId = nextId();
    const mk = () => { const el = document.createElement("article"); el.innerHTML = `<div class="text">They are destroying our country.</div>`; document.body.appendChild(el); return el as unknown as HTMLElement; };
    document.body.innerHTML = "";
    const a = mk(), b = mk(), c = mk();
    o.render(tabId, a, { status: "done", result: base(tabId) });
    o.render(coverId, b, { status: "pending", link: scam() });
    o.render(veilId, c, { status: "done", result: { ...loud, itemId: veilId, overall: { level: "high", score: 0.9 } } });
    assert.ok(layer.has(`tab:${tabId}`) && layer.has(`cover:${coverId}`) && layer.has(`veil:${veilId}`) && layer.has(`tab:${veilId}`));
    assert.equal(b.getAttribute("data-fedo-collapsed"), "");
    // the page took the elements out and put the SAME nodes back within one second: the layer's own sync dropped the boxes,
    // the overlay's tick never saw them detached
    layer.drop(`tab:${tabId}`);
    layer.drop(`cover:${coverId}`);
    layer.drop(`veil:${veilId}`);
    const before = layer.puts.length;
    ticks.forEach((fn) => fn());
    const put = (key: string, from: number) => layer.puts.slice(from).filter((p) => p.key === key).length;
    assert.ok(layer.has(`tab:${tabId}`), "the tab is back");
    assert.ok(layer.has(`cover:${coverId}`), "a covered post is covered again (it never showed through for longer than a tick)");
    assert.ok(layer.has(`veil:${veilId}`), "the calm-mode veil is back");
    assert.deepEqual([put(`tab:${tabId}`, before), put(`cover:${coverId}`, before), put(`veil:${veilId}`, before)], [1, 1, 1]);
    const after = layer.puts.length;
    ticks.forEach((fn) => fn());
    assert.equal(layer.puts.slice(after).filter((p) => /^(tab|cover|veil):/.test(p.key)).length, 0, "a second tick puts nothing");
  } finally { o.clear(); layer.destroy(); g.setInterval = realInterval; }
});

test("a re-render of the tab keeps the keyboard where it was: the toggle after Enter, the fact-check card's button when the answer arrives; the focus ring fits inside the pill", async () => {
  const { OVERLAY_CSS } = await import("../styles");
  assert.match(OVERLAY_CSS, /:host\(\[data-layer="tab"\]\) \.bar > \.strip:focus-visible, :host\(\[data-layer="tab"\]\) \.bar > \.btn:focus-visible \{ outline-offset: -2px; \}/);
  const proto = window.HTMLElement.prototype as unknown as { focus?: unknown };
  const realFocus = proto.focus;
  const focused: Element[] = [];
  proto.focus = function (this: Element) { focused.push(this); };
  let answer!: (r: unknown) => void;
  const o = overlay("strip", { cloud: true, actions: { factCheck: () => new Promise((res) => { answer = res as (r: unknown) => void; }) } });
  try {
    const id = nextId();
    const a = post();
    o.render(id, a, { status: "done", result: withClaim(id) });
    const root = under(a)!;
    let active: Element | null = null;
    Object.defineProperty(root, "activeElement", { configurable: true, get: () => active });
    // the reader presses Enter on the summary line: the panel opens, the line is rebuilt, the focus goes to the NEW line
    const oldToggle = root.querySelector("[data-toggle]")!;
    active = oldToggle;
    focused.length = 0;
    click(oldToggle);
    const newToggle = root.querySelector("[data-toggle]")!;
    assert.notEqual(newToggle, oldToggle, "the line was rebuilt");
    assert.equal(newToggle.getAttribute("aria-expanded"), "true");
    assert.equal(focused.at(-1), newToggle, "focus() on the new toggle");
    // a second Enter closes it again and the focus stays on the toggle
    active = newToggle;
    click(newToggle);
    assert.equal(focused.at(-1), root.querySelector("[data-toggle]"));
    assert.equal(root.querySelector("[data-toggle]")!.getAttribute("aria-expanded"), "false");
    // a render from OUTSIDE (the fact-check answer) while the focus is on the card's close button
    click(root.querySelector("[data-fc-check]"));
    const oldClose = root.querySelector("[data-fc-close]")!;
    assert.ok(oldClose, "the pending card");
    active = oldClose;
    focused.length = 0;
    answer({ claim: "Crime is up 300%", verdict: "supported", confidence: 0.8, summary: "s", sources: [], checkedAt: 0, latencyMs: 1, status: "web" });
    await tick();
    const newClose = root.querySelector("[data-fc-close]")!;
    assert.notEqual(newClose, oldClose, "the card was rebuilt with the answer");
    assert.equal(focused.at(-1), newClose, "the keyboard stays on the same control");
    // nothing focused inside the tab: a render focuses nothing
    active = null;
    focused.length = 0;
    o.render(id, a, { status: "done", result: withClaim(id) });
    assert.equal(focused.length, 0);
  } finally { o.clear(); proto.focus = realFocus; await tick(); }
});

test("the panel of a card that is open (hud opened by the reader, focus) prints why a quote is not marked on the FIRST finished render: the marker is told before the view is built", () => {
  for (const layout of ["hud", "focus"] as const) {
    // a marker like the real one: it can only answer once it knows the result
    const m = fakeMarker();
    const knows = new Set<string>();
    const update = m.update.bind(m);
    m.update = (id: string, s: MarkerState) => { if (s.result) knows.add(id); else knows.delete(id); update(id, s); };
    m.missing = (id: string, key: string) => (knows.has(id) && key === "urgency_language" ? "spoken" : undefined);
    const id = nextId();
    const o = overlay(layout, { marker: m, minScore: 0.5, prefs: { hudFolded: false } });
    const a = post();
    o.render(id, a, { status: "pending" });
    o.render(id, a, { status: "done", result: base(id, { overall: { level: "medium", score: 0.6 }, signals: [{ key: "urgency_language", score: 0.7, evidence: "act before midnight" }] }) });
    const row = fixed(`fedo-${layout}`)!.querySelector(".panel .row")!;
    assert.equal(text(row.querySelector(".nit")), t("en", "panel.spoken"), `${layout}: the line is there without another render`);
    // the final state of the render is still told last
    assert.equal(m.last(id).open, true);
    o.clear();
  }
});

test("marks “Off” holds in calm mode too; calm mode only narrows “always” to “open”; the legend is drawn in the PANEL's theme, not the page's brightness", () => {
  const modeOf = (p: Parameters<typeof createOverlay>[0]) => {
    let mode: (() => string) | undefined;
    const o = overlay("strip", { ...p, createMarker: (opts) => { mode = opts.mode; return fakeMarker() as never; } });
    const got = mode!();
    o.clear();
    return got;
  };
  assert.equal(modeOf({ prefs: { marks: "off" }, calmMode: true }), "off", "the reader's Off is never replaced");
  assert.equal(modeOf({ prefs: { marks: "off" }, calmMode: false }), "off");
  assert.equal(modeOf({ prefs: { marks: "always" }, calmMode: true }), "open");
  assert.equal(modeOf({ prefs: { marks: "open" }, calmMode: true }), "open");
  assert.equal(modeOf({ prefs: { marks: "always" }, calmMode: false }), "always");
  assert.equal(modeOf({ calmMode: false }), "always", "the default");
  // the legend: a reader who forces the dark theme on a LIGHT page gets the dark-variant samples on the dark panel, and the other way round
  const realStyle = g.getComputedStyle;
  try {
    const legendOf = (theme: "dark" | "light", pageBg: string) => {
      g.getComputedStyle = (() => ({ position: "static", backgroundColor: pageBg })) as unknown as typeof getComputedStyle;
      const id = nextId();
      const o = overlay("hud", { theme, marker: fakeMarker() as never, prefs: { marks: "always", hudFolded: false } });
      o.render(id, post(), { status: "done", result: base(id, { signals: [{ key: "fear_framing", score: 0.8, evidence: "destroying our country" }] }) });
      const legend = fixed("fedo-hud")!.querySelector(".legend")!.innerHTML;
      o.clear();
      return legend;
    };
    assert.ok(legendOf("dark", "rgb(255, 255, 255)").includes("#ff8a4c5c"), "dark panel on a light page: the dark-variant fill");
    assert.ok(legendOf("light", "rgb(0, 0, 0)").includes("#ea5f2233"), "light panel on a dark page: the light-variant fill");
  } finally { g.getComputedStyle = realStyle; }
});
