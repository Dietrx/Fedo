/**
 * Honest AI display: the reader sees what a picture/video verdict means and never a percentage.
 *   fact        the platform (or content credentials) labels it as AI: a badge on the picture
 *   estimate    a detector or vision model sees possible signs, whatever label or score the verdict arrives with. Round 2: ONE look
 *               is a quiet line in the focus panel only; a badge needs two looks AND the reader's experimental switch
 *   not checked nobody looked: no badge, and the focus list names no source
 * The badge is a box in the page layer (never inside the post). The `synthetic_media` signal is the same model guess in another
 * place: worded as an estimate, no number, and (round 2) no longer a label in the result line.
 *   node --import tsx --test ui/test/*.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_FEATURES, LANGS, type AnalysisResult, type MediaVerdict } from "@contracts";
import { installDom, tabRoot } from "./dom-env";

const { window, document } = installDom();
const g = globalThis as Record<string, unknown>;
g.CSS = { escape: (s: string) => s.replace(/["\\]/g, "\\$&") };
g.requestAnimationFrame = (cb: () => void) => { cb(); return 0; };
const { createOverlay } = await import("../index");
const { buddyMessage } = await import("../buddy-logic");
const { mediaKind, mediaLabel, pillDetail, visibleSign } = await import("../media-banner");
const { estimateOnly, t, techniqueLabel, techniqueSentence } = await import("../i18n");

const PROVIDERS = ["platform-label", "c2pa", "detector", "vision"] as const;
const LABELS = ["likely_ai", "possible_ai", "no_signs", "unknown"] as const;
const TYPES = ["image", "video", "gif"] as const;
/** A digit followed by "%" or " %": a percentage in English or German typography. */
const PERCENT = /\d\s?%/;
/** Reasons as they can arrive: none, a visible feature, and the detector's old "NN %" sentence from a cached result. */
const REASONS = [undefined, "warped hands", "AI-image detector: 87 %"];
const ALL: MediaVerdict[] = PROVIDERS.flatMap((provider) => LABELS.flatMap((label) => TYPES.flatMap((type) => REASONS.map((reason) => ({ mediaIndex: 0, type, aiScore: provider === "platform-label" ? 1 : 0.87, label, reason, provider })))));
const quiet: AnalysisResult = { itemId: "x:5", source: "combined", latencyMs: 1, overall: { level: "none", score: 0 }, signals: [{ key: "fear_framing", score: 0.1 }] };
const ON = { minScore: 0.5, features: { factCheck: true, mediaCheck: true } };
const SOURCES = (lang: (typeof LANGS)[number]) => PROVIDERS.map((p) => t(lang, `provider.${p}`));

/** A post with one picture and one video that have a size (no layout engine here): a badge needs an element to sit on. */
function post() {
  document.body.innerHTML = "";
  const a = document.createElement("article");
  a.innerHTML = `<div class="author">Name <span class="handle">@handle</span></div><div class="text">post text</div><div class="media"><img id="pic"><video id="vid"></video></div>`;
  document.body.appendChild(a);
  const size = (sel: string, top: number) => { (a.querySelector(sel) as unknown as { getBoundingClientRect: unknown }).getBoundingClientRect = () => ({ top, left: 10, width: 400, height: 240, right: 410, bottom: top + 240, x: 10, y: top }); };
  size("#pic", 40); size("#vid", 300);
  return a as unknown as HTMLElement;
}
/** What the reader gets from a badge (a box in the page layer): its visible text (closed and opened) and what a screen reader says. */
function pillText(a: HTMLElement): string | undefined {
  assert.equal(a.querySelector("fedo-media"), null, "never a badge element inside the post");
  const root = document.querySelector("fedo-layer > fedo-media")?.shadowRoot;
  if (!root) return undefined;
  return [...root.querySelectorAll(".mp")].map((mp) => `${mp.textContent} | ${mp.querySelector(".mpill")!.getAttribute("aria-label")}`).join("\n");
}
/** Renders one result in the focus layout and returns the badge text and the "Pictures and videos" section of the panel. `badge` = the reader's experimental "AI?" switch. */
function render(r: AnalysisResult, lang: (typeof LANGS)[number], badge = false) {
  const o = createOverlay({ layout: "focus", theme: "dark", stats: false, lang, prefs: { aiEstimateBadge: badge }, features: { ...DEFAULT_FEATURES, mediaCheck: true } });
  const a = post();
  o.render(r.itemId, a, { status: "done", result: r });
  const media = document.querySelector("fedo-focus")!.shadowRoot!.querySelector(".media");
  const out = { pill: pillText(a), rows: [...(media?.querySelectorAll(".mline") ?? [])], section: media?.textContent ?? "" };
  o.clear();
  assert.equal(document.querySelector("fedo-layer > fedo-media"), null, "clear() takes the badge out of the layer");
  return out;
}
const twice = (v: MediaVerdict, second: MediaVerdict["provider"] = "vision"): MediaVerdict => ({ ...v, looks: 2, second });

test("no percentage for any provider and label: label, opened pill, buddy sentence", () => {
  for (const lang of LANGS) {
    for (const v of ALL) {
      const said = [mediaLabel(v, lang), ...pillDetail(v, lang), buddyMessage({ ...quiet, media: [v] }, ON, lang)?.text ?? ""];
      for (const s of said) assert.doesNotMatch(s, PERCENT, `${lang} ${v.provider} ${v.label}: ${s}`);
    }
  }
});

test("no percentage for any provider and label: the rendered pill (text and aria-label) and the focus row", () => {
  for (const lang of LANGS) {
    for (const v of ALL.filter((x) => x.type !== "gif")) {
      const { pill, section } = render({ ...quiet, media: [v] }, lang);
      // rewritten in round 2: by default a badge only for the platform's label; one look of a model gets none
      assert.equal(pill !== undefined, mediaKind(v) === "fact", `${v.provider} ${v.label}: a badge only for a fact`);
      assert.doesNotMatch(pill ?? "", PERCENT, `${lang} ${v.provider} ${v.label}: badge`);
      assert.ok(section, "the focus panel lists every verdict");
      assert.doesNotMatch(section, PERCENT, `${lang} ${v.provider} ${v.label}: focus row`);
      // the reader's experimental switch and two looks: the estimate gets its badge too, still without a number
      const on = render({ ...quiet, media: [twice(v)] }, lang, true);
      assert.equal(on.pill !== undefined, mediaKind(v) !== undefined, `${v.provider} ${v.label}: with the switch, a badge for fact or estimate`);
      assert.doesNotMatch(on.pill ?? "", PERCENT, `${lang} ${v.provider} ${v.label}: badge with the switch`);
      assert.doesNotMatch(on.section, PERCENT);
      assert.equal(render({ ...quiet, media: [v] }, lang, true).pill !== undefined, mediaKind(v) === "fact", "the switch alone (one look) changes nothing");
    }
  }
});

test("fact: only the platform's own label, said as what the platform states, with the note and without a reason", () => {
  const v: MediaVerdict = { mediaIndex: 0, type: "image", aiScore: 1, label: "likely_ai", reason: "Labelled as AI-generated by the platform", provider: "platform-label" };
  assert.equal(mediaKind(v), "fact");
  assert.deepEqual(pillDetail(v, "de"), ["Von der Plattform als KI gekennzeichnet", "Herkunft: Plattform-Label", "Das Label der Plattform gilt auch für Inhalte, die mit KI bearbeitet wurden."]);
  assert.equal(buddyMessage({ ...quiet, media: [v] }, ON, "en")!.text, "The platform labels this picture as AI");
  assert.equal(buddyMessage({ ...quiet, media: [{ ...v, type: "video" }] }, ON, "en")!.text, "The platform labels this video as AI");
  assert.equal(buddyMessage({ ...quiet, media: [v] }, ON, "de")!.text, "Die Plattform kennzeichnet dieses Bild als KI");
  assert.equal(buddyMessage({ ...quiet, media: [{ ...v, type: "gif" }] }, ON, "de")!.text, "Die Plattform kennzeichnet dieses Video als KI");
  const { pill, rows } = render({ ...quiet, media: [v] }, "en");
  assert.match(pill!, /^\s*AI · label\s/, "the short text on the picture");
  assert.match(pill!, /\sLabelled as AI by the platformSource: platform label/, "the full phrase and the source in the card");
  assert.match(pill!, /\| Labelled as AI by the platform\. Show details$/, "and for a screen reader");
  assert.match(pill!, /The platform's label also covers content that was edited with AI\./);
  assert.doesNotMatch(pill!, /Reason|estimate/);
  assert.equal(rows[0]!.getAttribute("data-kind"), "fact");
  assert.doesNotMatch(rows[0]!.textContent!, /Labelled as AI-generated/, "the hard-coded reason is not repeated under the row");
});

// rewritten in round 2: one look = a quiet line in the focus panel, no badge, the buddy stays quiet; two looks + the reader's switch = a badge
test("estimate: a detector or vision verdict is never a fact and never 'likely', also when it arrives as likely_ai (stale or foreign); one look gets no badge", () => {
  for (const provider of ["detector", "vision"] as const) {
    for (const [label, aiScore] of [["likely_ai", 0.99], ["likely_ai", 1], ["possible_ai", 0.5]] as const) {
      const v: MediaVerdict = { mediaIndex: 0, type: "image", aiScore, label, reason: "smooth, repeating textures", provider };
      assert.equal(mediaKind(v), "estimate");
      for (const lang of LANGS) {
        // one look (a verdict without `looks` is one look): the focus row says so; no badge, the buddy is quiet
        const one = render({ ...quiet, media: [v] }, lang);
        assert.equal(one.pill, undefined, `${provider} ${label} ${lang}: no badge for one look`);
        assert.equal(render({ ...quiet, media: [v] }, lang, true).pill, undefined, "also with the reader's switch");
        assert.equal(buddyMessage({ ...quiet, media: [v] }, ON, lang), undefined);
        assert.equal(one.rows[0]!.getAttribute("data-kind"), "estimate");
        assert.ok(one.section.includes(t(lang, "media.oneLook")) && one.section.includes(t(lang, "media.hint")), `${provider} ${label} ${lang}: one-look wording and hint`);
        // two looks and the switch: a badge, worded as an estimate that can be wrong
        const two = render({ ...quiet, media: [twice(v)] }, lang, true);
        const said = buddyMessage({ ...quiet, media: [twice(v)] }, { ...ON, estimateBadge: true }, lang)!.text;
        const all = [one.section, two.pill!, two.section, ...pillDetail(v, lang), ...pillDetail(twice(v), lang), said].join("\n");
        assert.doesNotMatch(all, /likely|wahrscheinlich|Labelled|gekennzeichnet|kennzeichnet/i, `${provider} ${label} ${lang}`);
        assert.ok(two.pill!.includes(t(lang, "badge.estimate")), `${provider} ${label} ${lang}: the badge says "AI? · estimate"`);
        assert.ok(two.pill!.includes(t(lang, provider === "vision" ? "media.estimate2same" : "media.estimate2")) && two.pill!.includes(t(lang, "media.hint")), `${provider} ${label} ${lang}: how many checks, and the hint`);
        assert.equal(two.rows[0]!.getAttribute("data-kind"), "estimate");
      }
    }
  }
  const stale: MediaVerdict = { mediaIndex: 0, type: "video", aiScore: 0.9, label: "likely_ai", reason: "face morphs between frames", provider: "vision" };
  assert.deepEqual(pillDetail(stale, "de"), [t("de", "media.oneLook"), "Grund: face morphs between frames", "Herkunft: KI-Modell", "Schätzung eines KI-Modells, kein Beweis. Bei echten Fotos kann sie falsch liegen."]);
  assert.deepEqual(pillDetail(twice(stale), "de"), [t("de", "media.estimate2same"), "Grund: face morphs between frames", "Herkunft: KI-Modell", "Schätzung eines KI-Modells, kein Beweis. Bei echten Fotos kann sie falsch liegen."]);
  assert.equal(pillDetail(twice(stale, "detector"), "en")[0], t("en", "media.estimate2"), "two different tools");
  const BADGE = { ...ON, estimateBadge: true };
  assert.equal(buddyMessage({ ...quiet, media: [stale] }, BADGE, "en"), undefined, "one look: quiet, also with the switch");
  assert.equal(buddyMessage({ ...quiet, media: [twice(stale)] }, ON, "en"), undefined, "two looks: quiet without the switch");
  assert.equal(buddyMessage({ ...quiet, media: [twice(stale)] }, BADGE, "en")!.text, "This video may show signs of AI · an estimate");
  assert.equal(buddyMessage({ ...quiet, media: [twice(stale)] }, BADGE, "de")!.text, "Dieses Video zeigt mögliche KI-Anzeichen · eine Schätzung");
  assert.equal(buddyMessage({ ...quiet, media: [twice({ ...stale, type: "image" })] }, BADGE, "de")!.text, "Dieses Bild zeigt mögliche KI-Anzeichen · eine Schätzung");
  // the detector's old reason was nothing but its number → the line is dropped, not shown
  assert.deepEqual(pillDetail({ ...stale, provider: "detector", reason: "AI-image detector: 87 %" }, "en"), [t("en", "media.oneLook"), "Source: detector", "An AI model's estimate, not proof. It can be wrong on real photos."]);
});

// new in round 2: the third state
test("said: someone we can name says it is AI-made: a badge, who says it and their words, never a fact and never a percentage", () => {
  const v: MediaVerdict = { mediaIndex: 0, type: "image", aiScore: 0, label: "unknown", provider: "vision", said: { by: "author", quote: "made with Midjourney #AIart" } };
  assert.equal(mediaKind(v), "said");
  for (const lang of LANGS) {
    const { pill, rows, section } = render({ ...quiet, media: [v] }, lang);
    assert.ok(pill!.includes(t(lang, "badge.said")), `${lang}: the badge`);
    assert.ok(pill!.includes("made with Midjourney #AIart"), `${lang}: their words, quoted`);
    assert.ok(pill!.includes(t(lang, "media.said.note")), `${lang}: a statement, not checked`);
    assert.doesNotMatch(`${pill}\n${section}`, PERCENT);
    assert.doesNotMatch(pill!, new RegExp(t(lang, "media.fact")), "not worded as the platform's label");
    assert.equal(rows[0]!.getAttribute("data-kind"), "said");
    assert.ok(section.includes(t(lang, "media.said")) && section.includes(t(lang, "media.by.author")), `${lang}: the focus row names who says it`);
    assert.equal(buddyMessage({ ...quiet, media: [v] }, ON, lang)!.text, t(lang, "buddy.media.said.image", { who: t(lang, "media.by.author") }));
  }
});

test("not checked: no badge, and the focus row names no source and no number", () => {
  for (const lang of LANGS) {
    const unknown: MediaVerdict = { mediaIndex: 0, type: "image", aiScore: 0, label: "unknown", provider: "vision" };
    const { pill, rows } = render({ ...quiet, media: [unknown] }, lang);
    assert.equal(pill, undefined);
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.textContent!.trim(), `${t(lang, "media.image", { n: 1 })} · ${lang === "de" ? "Nicht geprüft" : "Not checked"}`);
    for (const source of SOURCES(lang)) assert.ok(!rows[0]!.textContent!.includes(source), `${lang}: "${source}" is not named`);
    assert.equal(buddyMessage({ ...quiet, media: [unknown] }, ON, lang), undefined);
  }
});

test("no signs: a quiet focus row with its source, worded as an estimate; no pill, the buddy stays quiet", () => {
  const none: MediaVerdict = { mediaIndex: 1, type: "video", aiScore: 0.12, label: "no_signs", provider: "detector" };
  const en = render({ ...quiet, media: [none] }, "en");
  assert.equal(en.pill, undefined);
  assert.match(en.rows[0]!.textContent!, /^\s*Video 2 · No signs found · an estimate\s*detector\s*$/);
  assert.match(render({ ...quiet, media: [none] }, "de").rows[0]!.textContent!, /^\s*Video 2 · Keine Anzeichen gefunden · eine Schätzung\s*Detektor\s*$/);
  assert.equal(buddyMessage({ ...quiet, media: [none] }, ON, "en"), undefined);
});

test("synthetic_media signal: an estimate without a number in the panel row; no label in the result line and no hint on the post any more", () => {
  assert.equal(techniqueSentence("synthetic_media", 0.9, "en"), "The media may show signs of AI · estimate");
  assert.equal(techniqueSentence("synthetic_media", 0.9, "de"), "Bild oder Video zeigt mögliche KI-Anzeichen · Schätzung");
  // changed on purpose in round 2 (was "This text shows patterns of generated content · 90%"): the mass-content pattern is a match on
  // the FORM of a post: its own sentence without "generated", and the word "pattern" instead of a percentage
  assert.equal(techniqueSentence("possible_ai_slop", 0.9, "en"), "This post follows a mass-content pattern · match");
  assert.equal(techniqueSentence("possible_ai_slop", 0.9, "de"), "Dieser Post folgt einem Massenware-Muster · Treffer");
  assert.equal(techniqueSentence("fear_framing", 0.9, "en"), "This post uses fear framing · 90%", "a wording technique keeps its number");
  for (const lang of LANGS) {
    const word = lang === "de" ? "Schätzung" : "estimate";
    const r: AnalysisResult = { itemId: "x:9", source: "combined", latencyMs: 1, overall: { level: "medium", score: 0.6 }, signals: [{ key: "synthetic_media", score: 0.9, evidence: "six fingers" }, { key: "possible_ai_slop", score: 0.4 }] };
    for (const layout of ["hud", "strip", "focus"] as const) {
      const o = createOverlay({ layout, theme: "dark", stats: false, lang, features: DEFAULT_FEATURES, prefs: { hudFolded: false } });
      const a = post();
      o.render(r.itemId, a, { status: "done", result: r });
      assert.equal(document.querySelector("fedo-cover"), null, `${lang} ${layout}: the hint bar of round 1 is gone`);
      assert.equal(a.innerHTML.includes("fedo-"), false, "nothing of ours in the post");
      const root = layout === "strip" ? tabRoot(a)! : document.querySelector(`fedo-${layout}`)!.shadowRoot!;
      if (layout === "strip") {
        // the picture estimate is not a wording technique: the result line does not name it
        assert.equal(root.querySelector(".lab"), null, `${lang}: no technique label in the line`);
        assert.ok(!root.querySelector(".strip")!.textContent!.includes(word), `${lang}: the line does not say "estimate"`);
        root.querySelector("[data-toggle]")!.dispatchEvent(new window.Event("click", { bubbles: true }));
      }
      const rows = [...root.querySelectorAll(".row")].map((row) => [row.querySelector(".rbtn")!.getAttribute("data-why"), row.querySelector(".val")!.textContent, row.querySelector(".fill")?.getAttribute("data-w") ?? "no bar"]);
      // the pattern row: the word "pattern" (no percentage), and its bar stays (a rule score, not an estimate)
      assert.deepEqual(rows, [["synthetic_media", word, "no bar"], ["possible_ai_slop", lang === "de" ? "Treffer" : "match", "40"]], `${lang} ${layout}: panel rows`);
      o.clear();
    }
  }
});

/** Renders one result and returns the open panel of the layout. */
function panelOf(r: AnalysisResult, layout: "hud" | "strip" | "focus", lang: (typeof LANGS)[number], minScore = 0.5) {
  const o = createOverlay({ layout, theme: "dark", stats: false, lang, minScore, features: { ...DEFAULT_FEATURES, mediaCheck: true }, prefs: { hudFolded: false } });
  const a = post();
  o.render(r.itemId, a, { status: "done", result: r });
  const root = layout === "strip" ? tabRoot(a)! : document.querySelector(`fedo-${layout}`)!.shadowRoot!;
  if (layout === "strip") root.querySelector("[data-toggle]")!.dispatchEvent(new window.Event("click", { bubbles: true }));
  const out = { root, text: root.querySelector(".panel")!.textContent!, keys: [...root.querySelectorAll(".rbtn")].map((b) => b.getAttribute("data-why")), strip: root.querySelector(".strip")?.textContent ?? "" };
  o.clear();
  return out;
}

test("synthetic_media signal: an ordinary photo gets no 'estimate' row, label or buddy sentence (the model found nothing)", () => {
  const floor = (["fear_framing", "anger_framing", "sensationalism"] as const).map((key) => ({ key, score: 0.02 }));
  for (const score of [0.1, 0.4, 0.49]) {
    const photo: AnalysisResult = { itemId: "x:11", source: "combined", latencyMs: 1, overall: { level: "none", score: 0 }, signals: [...floor, { key: "synthetic_media", score }], media: [{ mediaIndex: 0, type: "image", aiScore: score, label: "no_signs", provider: "vision" }] };
    for (const lang of LANGS) {
      // also for a reader who lowered the threshold below the score: "no signs found" is never listed as a technique
      for (const minScore of [0.5, 0.3]) {
        for (const layout of ["hud", "strip", "focus"] as const) {
          const p = panelOf(photo, layout, lang, minScore);
          assert.deepEqual(p.keys, ["fear_framing", "anger_framing", "sensationalism"], `${lang} ${layout} ${score}: rows`);
          assert.ok(!p.strip.includes(t(lang, "signal.estimate")) && !p.root.querySelector(".rows")!.textContent!.includes(t(lang, "signal.estimate")), `${lang} ${layout} ${score}: no bare "estimate"`);
          assert.equal(p.root.querySelectorAll(".rows .fill").length, 3, "the text techniques keep their bars");
        }
        assert.equal(buddyMessage(photo, { ...ON, minScore }, lang), undefined, "the buddy stays quiet");
      }
      // the media list of the focus panel is where the reader learns that the picture was looked at
      assert.ok(panelOf(photo, "focus", lang).root.querySelector(".media")!.textContent!.includes(t(lang, "media.none")));
    }
  }
});

test("synthetic_media signal: no bar anywhere shows its score, and tapping the row explains it as an estimate", () => {
  const r: AnalysisResult = { itemId: "x:12", source: "combined", latencyMs: 1, overall: { level: "medium", score: 0.6 }, signals: [{ key: "synthetic_media", score: 0.9, evidence: "six fingers" }, { key: "fear_framing", score: 0.7 }] };
  for (const lang of LANGS) {
    for (const layout of ["hud", "strip", "focus"] as const) {
      const o = createOverlay({ layout, theme: "dark", stats: false, lang, features: DEFAULT_FEATURES, prefs: { hudFolded: false } });
      const a = post();
      o.render(r.itemId, a, { status: "done", result: r });
      const root = layout === "strip" ? tabRoot(a)! : document.querySelector(`fedo-${layout}`)!.shadowRoot!;
      const host = { shadowRoot: root };
      if (layout === "strip") root.querySelector("[data-toggle]")!.dispatchEvent(new window.Event("click", { bubbles: true }));
      assert.deepEqual([...root.querySelectorAll(".fill")].map((f) => f.getAttribute("data-key")), ["overall", "fear_framing"], `${lang} ${layout}: bars`);
      assert.ok(![...root.querySelectorAll("[data-w], [style]")].some((el) => /\b90\b/.test(`${el.getAttribute("data-w")} ${el.getAttribute("style")}`)), "0.9 is in no attribute that draws");
      root.querySelector('[data-why="synthetic_media"]')!.dispatchEvent(new window.Event("click", { bubbles: true }));
      const why = host.shadowRoot!.querySelector(".whybox")!.textContent!;
      assert.equal(why, lang === "de" ? "Schätzung eines KI-Modells, ob Bild oder Video Anzeichen von KI-Erzeugung zeigt. Kein Beweis." : "An AI model's estimate of whether the picture or video shows signs of AI generation. Not proof.");
      assert.doesNotMatch(host.shadowRoot!.querySelector(".panel")!.textContent!, /shows signs of generation|zeigt Spuren|Spuren synthetischer/, `${lang} ${layout}: nothing states the finding as a fact`);
      o.clear();
    }
  }
  assert.equal(techniqueLabel("synthetic_media", "de"), "Mögliche KI-Medien");
});

test("overall level: when the picture estimate is the only thing that counted, the header shows no number and no bar", () => {
  // 0.9 × the signal's weight 0.6 = 0.54: the overall score is the model's guess in another place
  const only: AnalysisResult = { itemId: "x:13", source: "combined", latencyMs: 1, overall: { level: "medium", score: 0.54 }, signals: [{ key: "synthetic_media", score: 0.9, evidence: "six fingers" }, { key: "fear_framing", score: 0.05 }, { key: "political_content", score: 0.8 }] };
  const mixed: AnalysisResult = { ...only, itemId: "x:14", overall: { level: "medium", score: 0.71 }, signals: [{ key: "synthetic_media", score: 0.9 }, { key: "fear_framing", score: 0.8 }] };
  assert.equal(estimateOnly(only.signals), true, "a topic never counts");
  assert.equal(estimateOnly(mixed.signals), false);
  assert.equal(estimateOnly([{ key: "synthetic_media", score: 0.3 }]), false, "nothing counted at all");
  for (const lang of LANGS) {
    const word = t(lang, "signal.estimate");
    for (const layout of ["hud", "strip", "focus"] as const) {
      const a = panelOf(only, layout, lang).root;
      assert.equal(a.querySelector(".lv")!.textContent, `${t(lang, "level.medium")}${word}`, `${lang} ${layout}: the level word stays, the number does not`);
      assert.equal(a.querySelector(".meter.ov"), null, `${lang} ${layout}: no overall bar`);
      assert.doesNotMatch(a.querySelector(".lv")!.textContent!, /\d/);
      const b = panelOf(mixed, layout, lang).root;
      assert.equal(b.querySelector(".lv .score")!.textContent, lang === "de" ? "71 %" : "71%", "a text technique counted too: the number stays");
      assert.equal(b.querySelector(".meter.ov .fill")!.getAttribute("data-w"), "71");
    }
  }
});

test("a model's reason with a number or a word of certainty is not shown: badge, focus list, technique row, timeline", () => {
  const BAD = ["90% likely AI-generated, plastic skin", "87 percent sure", "confidence 0.87", "score: 87/100", "87％", "likely AI-generated: plastic skin", "probably generated", "wahrscheinlich KI", "eighty percent AI", "sicher KI-generiert"];
  for (const bad of BAD) {
    assert.equal(visibleSign(bad), undefined, bad);
    // two looks, so the badge exists with the reader's switch (a single look has no badge to leak anything through)
    const v: MediaVerdict = { mediaIndex: 0, type: "image", aiScore: 0.87, label: "possible_ai", reason: bad, provider: "vision", looks: 2, second: "vision" };
    const r: AnalysisResult = { itemId: "x:15", source: "combined", latencyMs: 1, overall: { level: "medium", score: 0.6 }, signals: [{ key: "synthetic_media", score: 0.87, evidence: bad }, { key: "fear_framing", score: 0.7, evidence: "90% of them will come for you" }], timeline: [{ t: 3, key: "synthetic_media", score: 0.87, evidence: bad }], media: [v] };
    for (const lang of LANGS) {
      assert.ok(!pillDetail(v, lang).some((line) => line.includes(bad)), `${lang} pill: ${bad}`);
      const { pill, section } = render(r, lang, true);
      const panel = panelOf(r, "focus", lang).text;
      for (const shown of [pill!, section, panel]) assert.ok(!shown.includes(bad), `${lang}: ${bad}`);
      assert.match(panel, /90% of them will come for you/, "a quote from the post's own text is untouched");
    }
  }
  for (const good of ["six fingers", "warped hands", "face morphs between frames"]) assert.equal(visibleSign(good), good);
});
