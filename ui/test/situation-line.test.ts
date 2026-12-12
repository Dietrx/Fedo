/**
 * The context row in Details (ui/situation-line.ts, `AnalysisResult.situation`): the pure line, its strings and their wording guard,
 * and the overlay in a fake DOM (linkedom): one row after the About tags in Details, nothing anywhere else. The quiet rule: the resting
 * chip, the unfolded line, the fixed card outside Details and the buddy bubble are byte-identical with and without a situation.
 * NOT covered here (needs a real browser): how the row looks and wraps in a narrow panel.
 *   node --import tsx --test ui/test/situation-line.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { FIXTURE_RESULTS, isPostSituation, LANGS, POST_SITUATIONS, SITUATION_HEADING, SITUATION_HINTS, SITUATION_LABELS, SITUATION_NOTE, situationHint, situationLabel, type AnalysisResult, type LinkVerdict } from "@contracts";
import { situationLine, validSituation } from "../situation-line";
import { installDom, tabRoot } from "./dom-env";

const { window, document } = installDom();
const g = globalThis as Record<string, unknown>;
g.CSS = { escape: (s: string) => s.replace(/["\\]/g, "\\$&") };
const { createOverlay } = await import("../index");
const { OVERLAY_CSS } = await import("../styles");

const base: AnalysisResult = { itemId: "x:9", source: "jev", latencyMs: 420, overall: { level: "none", score: 0.04 }, signals: [] };
/** a result with whatever sits in `situation` (garbage included) */
const withSit = (situation: unknown): AnalysisResult => ({ ...base, situation } as unknown as AnalysisResult);
const unesc = (s: string) => s.replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)));
const titleOf = (html: string) => /title="([^"]*)"/.exec(html)?.[1];

// ── pure ─────────────────────────────────────────────────────────────────────────────────
test("situationLine: '' for no situation and for every malformed one, never a throw", () => {
  assert.equal(situationLine(base, "en"), "", "no situation");
  const garbage: unknown[] = [
    { key: "war", score: 0.9 },
    { key: "__proto__", score: 0.9 },
    { key: "constructor", score: 0.9 },
    { key: "election", score: Number.NaN },
    { key: "election", score: "0.9" },
    { key: "election", score: Number.POSITIVE_INFINITY },
    { key: "election", score: 1.5 },
    { key: "election", score: -0.1 },
    { key: "election" },
    { score: 0.9 },
    "x",
    "election",
    null,
    0,
    [],
  ];
  for (const g of garbage) {
    for (const lang of LANGS) assert.equal(situationLine(withSit(g), lang), "", `${JSON.stringify(g)} (${lang})`);
    assert.equal(validSituation(withSit(g)), undefined, JSON.stringify(g));
  }
  assert.equal(validSituation(undefined), undefined);
  assert.equal(validSituation({}), undefined);
  assert.equal(validSituation({ situation: { key: "legal_case", score: 0 } }), "legal_case", "0 and 1 are inside the range");
  assert.equal(validSituation({ situation: { key: "legal_case", score: 1 } }), "legal_case");
});

test("situationLine EN: 'Context' and 'Election or referendum · an estimate', the hint plus the note as the tooltip", () => {
  const html = situationLine(withSit({ key: "election", score: 0.88 }), "en");
  assert.equal(
    html,
    `<div class="tags sit"><span class="ab">Context</span><span class="topic" title="The post refers to a coming, running or just finished election or referendum. An AI model&#39;s reading of the post. It can be wrong.">Election or referendum · an estimate</span></div>`,
  );
  assert.equal(unesc(titleOf(html)!), `${situationHint("election", "en")} ${SITUATION_NOTE.en}`);
});

test("situationLine DE: 'Kontext' and 'Wahl oder Volksabstimmung · eine Schätzung'", () => {
  const html = situationLine(withSit({ key: "election", score: 0.88 }), "de");
  assert.match(html, /<span class="ab">Kontext<\/span>/);
  assert.match(html, />Wahl oder Volksabstimmung · eine Schätzung<\/span><\/div>$/);
  assert.equal(unesc(titleOf(html)!), `${situationHint("election", "de")} ${SITUATION_NOTE.de}`);
  for (const en of ["Context", "an estimate", SITUATION_LABELS.en.election, SITUATION_NOTE.en]) assert.ok(!unesc(html).includes(en), `no English "${en}"`);
});

test("situationLine: the title attribute is escaped (the EN note's apostrophe is no raw ' inside it); every key, every language", () => {
  for (const lang of LANGS) {
    for (const key of POST_SITUATIONS) {
      const html = situationLine(withSit({ key, score: 0.9 }), lang);
      const title = titleOf(html);
      assert.ok(title, `${key} (${lang}) has a title`);
      assert.ok(!/['<>]/.test(title!), `${key} (${lang}): no raw ' < > in the attribute`);
      assert.equal(unesc(title!), `${situationHint(key, lang)} ${SITUATION_NOTE[lang]}`);
      assert.equal((html.match(/class="topic"/g) ?? []).length, 1, "one tag");
      assert.ok(!/<button|data-|\d+ ?%/.test(html), `${key} (${lang}): no button, no data attribute, no number`);
    }
  }
  assert.match(titleOf(situationLine(withSit({ key: "fundraising", score: 0.9 }), "en"))!, /model&#39;s reading/);
});

// ── strings ──────────────────────────────────────────────────────────────────────────────
const EN_GUARD = /\b(wants?|intends?|agenda|propaganda|supporters?|left-wing|right-wing|liar|fake)\b/i;
const DE_GUARD = /\b(will|wollen|Absicht|Agenda|Propaganda|Anhänger|Lager|Lüge)\b/;
const stringsOf = (lang: "en" | "de") => [
  ...POST_SITUATIONS.flatMap((k) => [SITUATION_LABELS[lang][k], SITUATION_HINTS[lang][k]]),
  SITUATION_HEADING[lang],
  SITUATION_NOTE[lang],
];

test("strings: every situation has a non-empty label and hint in en and de, with no placeholder left", () => {
  for (const lang of ["en", "de"] as const) {
    for (const key of POST_SITUATIONS) {
      for (const s of [situationLabel(key, lang), situationHint(key, lang), SITUATION_LABELS[lang][key], SITUATION_HINTS[lang][key]]) {
        assert.equal(typeof s, "string");
        assert.ok(s.trim().length > 0, `${key} (${lang}) is not empty`);
        assert.ok(!s.includes("{"), `${key} (${lang}): no "{" left`);
      }
    }
    assert.ok(SITUATION_HEADING[lang].trim() && SITUATION_NOTE[lang].trim(), `heading and note (${lang})`);
  }
});

test("strings: wording guard (no camp, intention or 'liar/fake' words); German says 'Post', never 'Beitrag'", () => {
  for (const s of stringsOf("en")) assert.doesNotMatch(s, EN_GUARD, s);
  for (const s of stringsOf("de")) {
    assert.doesNotMatch(s, DE_GUARD, s);
    assert.ok(!s.includes("Beitrag"), s);
  }
});

test("isPostSituation rejects 'other', '', 1, null, 'constructor' and accepts the four keys", () => {
  for (const x of ["other", "", 1, null, "constructor", undefined, "__proto__", "Election"]) assert.equal(isPostSituation(x), false, String(x));
  for (const k of POST_SITUATIONS) assert.equal(isPostSituation(k), true, k);
});

// ── overlay ──────────────────────────────────────────────────────────────────────────────
const loud = FIXTURE_RESULTS.find((r) => r.itemId === "x:1001")!;
const FUND = { key: "fundraising", score: 0.9 } as const;
const click = (el: Element | null | undefined) => { assert.ok(el, "element exists"); el!.dispatchEvent(new window.Event("click", { bubbles: true })); };
function post() {
  document.body.innerHTML = "";
  const a = document.createElement("article");
  a.innerHTML = `<div class="author">Name <span class="handle">@handle</span></div><div class="text">post text</div>`;
  document.body.appendChild(a);
  return a as unknown as HTMLElement;
}
const shadow = (sel: string) => document.querySelector(sel)?.shadowRoot ?? null;
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
/** a shadow root's markup without its (static, huge) style sheet */
const markup = (root: ShadowRoot | null) => (root?.innerHTML ?? "").replace(/<style>[\s\S]*?<\/style>/, "");
/** the same markup with the context row taken out: what is left must equal the render without a situation (no gap, nothing else moved) */
const withoutRow = (root: ShadowRoot | null) => { root?.querySelector(".tags.sit")?.remove(); return markup(root); };
const sitCounts = (root: ShadowRoot | null) => ({ all: root?.querySelectorAll(".tags.sit").length ?? 0, inPanel: root?.querySelectorAll(".panel .tags.sit").length ?? 0 });
const scam: LinkVerdict = { action: "hint", kind: "scam", reasons: ["wallet_connect", "shortened_link"], domain: "bit.ly", provider: "rules" };

/** focus layout, one post: the open Details panel's markup and the context row in it */
function focusRun(result: AnalysisResult, lang: "en" | "de" = "en") {
  const o = createOverlay({ layout: "focus", theme: "light", stats: false, lang });
  o.render(result.itemId, post(), { status: "done", result });
  const root = shadow("fedo-focus")!;
  assert.ok(root, "the focus view is on the page");
  const out = { root, html: markup(root), counts: sitCounts(root) };
  return { ...out, done: () => o.clear() };
}

test("overlay focus: exactly one context row, right after the About tags, worded as an estimate with hint plus note as tooltip", () => {
  const r = focusRun({ ...loud, topics: [{ key: "politics", score: 0.7 }], situation: FUND });
  const tags = [...r.root.querySelectorAll(".tags.sit .topic")];
  assert.equal(tags.length, 1, "one context tag");
  assert.equal(text(tags[0]), "Call for donations · an estimate");
  assert.equal(tags[0]!.getAttribute("title"), `${SITUATION_HINTS.en.fundraising} ${SITUATION_NOTE.en}`);
  const row = r.root.querySelector(".tags.sit")!;
  assert.equal(text(row.querySelector(".ab")), "Context");
  assert.deepEqual([...row.children].map((x) => x.className), ["ab", "topic"], "the lead word and one tag, nothing else in the row");
  assert.equal(text(row), "ContextCall for donations · an estimate", "no number (the gap between the two is the row's CSS gap)");
  assert.equal(row.querySelectorAll("button, [data-sit], [tabindex]").length, 0, "nothing to press");
  const about = row.previousElementSibling;
  assert.ok(about && about.matches(".tags") && !about.matches(".sit"), "the row before it is a tags row");
  assert.equal(text(about!.querySelector(".ab")), "About");
  assert.deepEqual([...about!.querySelectorAll(".topic")].map((x) => text(x)), ["Politics"]);
  assert.deepEqual(r.counts, { all: 1, inPanel: 1 }, "inside the Details panel, nowhere else");
  r.done();
});

test("overlay focus: no situation → no row and no gap; the same render with the row taken out is byte-identical", () => {
  const without = focusRun({ ...loud, topics: [{ key: "politics", score: 0.7 }] });
  assert.equal(without.counts.all, 0, "no .tags.sit at all");
  assert.equal(without.root.querySelectorAll(".tags .topic").length, 1, "the About tags stay");
  const html = without.html;
  without.done();
  const withSitRun = focusRun({ ...loud, topics: [{ key: "politics", score: 0.7 }], situation: FUND });
  assert.equal(withoutRow(withSitRun.root), html, "only the one row differs");
  withSitRun.done();
});

test("overlay focus DE: 'Kontext' and 'Spendenaufruf · eine Schätzung', none of the English context strings", () => {
  const r = focusRun({ ...loud, topics: [{ key: "politics", score: 0.7 }], situation: FUND }, "de");
  const row = r.root.querySelector(".tags.sit")!;
  assert.equal(text(row.querySelector(".ab")), "Kontext");
  assert.equal(text(row.querySelector(".topic")), "Spendenaufruf · eine Schätzung");
  assert.equal(row.querySelector(".topic")!.getAttribute("title"), `${SITUATION_HINTS.de.fundraising} ${SITUATION_NOTE.de}`);
  const panel = r.root.querySelector(".panel")!;
  const seen = `${panel.textContent ?? ""}\n${[...panel.querySelectorAll("[title], [aria-label]")].map((x) => `${x.getAttribute("title") ?? ""} ${x.getAttribute("aria-label") ?? ""}`).join("\n")}`;
  for (const en of [SITUATION_HEADING.en, SITUATION_LABELS.en.fundraising, "an estimate", SITUATION_HINTS.en.fundraising, SITUATION_NOTE.en]) {
    assert.ok(!seen.includes(en), `no English "${en}" in the German panel`);
  }
  r.done();
});

test("overlay focus: a garbage situation renders nothing and does not throw", () => {
  const plain = focusRun({ ...loud, topics: [{ key: "politics", score: 0.7 }] });
  const html = plain.html;
  plain.done();
  for (const bad of [{ key: "war", score: 1 }, { key: "election", score: Number.NaN }, { key: "election", score: "0.9" }, "x", null]) {
    const r = focusRun({ ...loud, topics: [{ key: "politics", score: 0.7 }], situation: bad } as unknown as AnalysisResult);
    assert.equal(r.counts.all, 0, `${JSON.stringify(bad)}: no row`);
    assert.equal(r.html, html, `${JSON.stringify(bad)}: the panel is as without a situation`);
    r.done();
  }
});

// ── the quiet rule ───────────────────────────────────────────────────────────────────────
/** strip/tab layout: the resting chip, the unfolded line, then the opened Details */
function stripRun(result: AnalysisResult) {
  const o = createOverlay({ layout: "strip", theme: "dark", stats: false, lang: "en" });
  const a = post();
  o.render(result.itemId, a, { status: "done", result });
  const root = tabRoot(a)!;
  assert.ok(root, "the tab is on the page");
  const qc = root.querySelector(".qc");
  const bar = root.querySelector(".view > .bar");
  assert.ok(qc && bar, "a resting chip and an unfolded line");
  const rest = { qc: qc!.outerHTML, aria: qc!.getAttribute("aria-label"), bar: bar!.innerHTML, counts: sitCounts(root) };
  click(root.querySelector("[data-toggle]"));
  assert.ok(root.querySelector(".panel"), "Details opened");
  const open = { counts: sitCounts(root), html: markup(root), without: withoutRow(root) };
  o.clear();
  return { rest, open };
}

test("quiet rule (strip/tab): the resting chip (aria-label too) and the unfolded line are byte-identical with and without a situation; the row lives only in Details", () => {
  const plain = stripRun(loud);
  const sit = stripRun({ ...loud, situation: { key: "election", score: 0.88 } });
  assert.equal(sit.rest.qc, plain.rest.qc, "resting chip, outerHTML");
  assert.equal(sit.rest.aria, plain.rest.aria, "resting chip, aria-label");
  assert.equal(sit.rest.bar, plain.rest.bar, "unfolded line, innerHTML");
  assert.deepEqual(sit.rest.counts, { all: 0, inPanel: 0 }, "no row before Details open");
  assert.deepEqual(plain.open.counts, { all: 0, inPanel: 0 });
  assert.deepEqual(sit.open.counts, { all: 1, inPanel: 1 }, "one row, inside .panel");
  assert.equal(sit.open.without, plain.open.html, "open: with the row taken out, byte-identical");
  assert.ok(!plain.rest.qc.includes("Context") && !plain.rest.bar.includes("Context"));
});

test("quiet rule (hud): the fixed card outside Details and a post's tab are byte-identical with and without a situation", () => {
  const hudRun = (result: AnalysisResult) => {
    const o = createOverlay({ layout: "hud", theme: "dark", stats: false, lang: "en", prefs: { hudFolded: false } });
    const a = post();
    o.render(result.itemId, a, { status: "done", result });
    const card = shadow("fedo-hud");
    assert.ok(card, "the fixed card is on the page");
    const tab = tabRoot(a);
    const out = {
      counts: sitCounts(card), html: markup(card), without: withoutRow(card),
      qc: tab?.querySelector(".qc")?.outerHTML, bar: tab?.querySelector(".view > .bar")?.innerHTML, tabCounts: sitCounts(tab),
    };
    o.clear();
    return out;
  };
  // a plain loud post: the card only (the fixed layouts draw no tab for it)
  const plain = hudRun(loud);
  const sit = hudRun({ ...loud, situation: { key: "election", score: 0.88 } });
  assert.deepEqual(plain.counts, { all: 0, inPanel: 0 });
  assert.deepEqual(sit.counts, { all: 1, inPanel: 1 }, "one row, inside the card's .panel");
  assert.equal(sit.without, plain.html, "with the row taken out, the card is byte-identical");
  // a post with a must-read chip: the fixed layouts draw a tab under it, and that tab does not change either
  const plainTab = hudRun({ ...loud, link: scam });
  const sitTab = hudRun({ ...loud, link: scam, situation: { key: "election", score: 0.88 } });
  assert.ok(plainTab.qc && plainTab.bar, "the tab has a chip and a line");
  assert.equal(sitTab.qc, plainTab.qc, "tab chip, outerHTML (aria-label included)");
  assert.equal(sitTab.bar, plainTab.bar, "tab line, innerHTML");
  assert.deepEqual(sitTab.tabCounts, { all: 0, inPanel: 0 }, "no row in the tab");
});

test("quiet rule (buddy): the bubble is byte-identical with and without a situation; the row shows only in its 'why' view", () => {
  const buddyRun = (result: AnalysisResult) => {
    const o = createOverlay({ layout: "buddy", theme: "dark", stats: false, lang: "en" });
    o.render(result.itemId, post(), { status: "done", result });
    const root = shadow("fedo-buddy")!;
    assert.ok(root.querySelector(".bubble .say"), "the buddy speaks for a loud post");
    const bubble = markup(root);
    click(root.querySelector("[data-bwhy]"));
    assert.ok(root.querySelector(".bview .panel"), "Why? opens the panel content");
    const out = { bubble, counts: sitCounts(root), why: markup(root), without: withoutRow(root) };
    o.clear();
    return out;
  };
  const plain = buddyRun(loud);
  const sit = buddyRun({ ...loud, situation: { key: "election", score: 0.88 } });
  assert.equal(sit.bubble, plain.bubble, "bubble before 'why'");
  assert.deepEqual(sit.counts, { all: 1, inPanel: 1 }, "one row, inside the 'why' panel");
  assert.equal(sit.without, plain.why, "the 'why' view with the row taken out is byte-identical");
});

test("the context row wraps instead of overflowing: one rule for its tag, and it sets no colour of its own", () => {
  const at = OVERLAY_CSS.indexOf(".tags.sit .topic {");
  assert.ok(at >= 0, "the rule exists");
  assert.equal(OVERLAY_CSS.slice(at, OVERLAY_CSS.indexOf("}", at) + 1), ".tags.sit .topic { flex: 0 1 auto; min-width: 0; white-space: normal; }");
  assert.equal(OVERLAY_CSS.split(".tags.sit").length - 1, 1, "no other rule for the row");
});
