/**
 * A post with a video, taken apart (`result.videoPost`, 2026-12-10): the quiet control "Learn more" on the resting chip of a video
 * Contra heard, and the section "Video and text" in Details. Fake DOM (linkedom), no browser, no network.
 *   node --max-old-space-size=768 --import tsx --test ui/test/video-post.test.ts
 * NOT covered here (needs a real browser): how wide "Mehr erfahren" really is on the chip (linkedom has no layout).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_FEATURES, FIXTURE_VIDEO_POST, type AnalysisResult, type LinkVerdict, type MediaVerdict, type OverlayState, type VideoPostSummary, type VideoProgress } from "@contracts";
import { installDom, tabRoot } from "./dom-env";

const { window, document } = installDom();
const g = globalThis as Record<string, unknown>;
g.CSS = { escape: (s: string) => s.replace(/["\\]/g, "\\$&") };

const { createOverlay, heardWhole, learnMore, relationSentence, validVideoPost, videoNote, videoShort, VIDEO_LEARN_MORE } = await import("../index");
const { DICTS, techniqueLabel } = await import("../i18n");

type Opts = NonNullable<Parameters<typeof createOverlay>[0]>;
let n = 0;
const nextId = () => `tiktok:${88000 + ++n}`;
const heard: VideoProgress = { phase: "done", coveredSec: 30, durationSec: 30 };
const vp = (p: Partial<VideoPostSummary> = {}): VideoPostSummary => ({ text: [], spoken: [], shown: [], relation: "none", ...p });
const result = (id: string, p: Partial<AnalysisResult> = {}): AnalysisResult => ({ ...FIXTURE_VIDEO_POST, itemId: id, ...p });
const without = (r: AnalysisResult): AnalysisResult => { const { videoPost: _gone, ...rest } = r; return rest; };
const done = (r: AnalysisResult, progress: VideoProgress = heard): OverlayState => ({ status: "done", result: r, progress });
const media = (p: Partial<MediaVerdict>): MediaVerdict => ({ mediaIndex: 0, type: "video", aiScore: 0.6, label: "possible_ai", provider: "vision", ...p });
const scam: LinkVerdict = { action: "hint", kind: "scam", reasons: ["wallet_connect"], domain: "bit.ly", provider: "rules" };

function post(): HTMLElement {
  document.body.innerHTML = "";
  const a = document.createElement("article");
  a.innerHTML = `<div class="author">Name <span class="handle">@handle</span></div><div class="text">THEY want you scared. Watch before it's gone.</div>`;
  document.body.appendChild(a);
  return a as unknown as HTMLElement;
}
const overlay = (p: Opts = {}) => createOverlay({ layout: "strip", theme: "dark", stats: false, lang: "en", minScore: 0.5, ...p });
const chip = (a: HTMLElement) => tabRoot(a)!.querySelector<HTMLElement>("[data-rest-chip]")!;
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
function click(el: Element | null | undefined) {
  assert.ok(el, "element exists");
  const ev = new window.Event("click", { bubbles: true });
  Object.defineProperty(ev, "isTrusted", { value: true });
  el!.dispatchEvent(ev);
}
/** The chip of one render: its html, words, number, accessible name. */
function chipOf(state: OverlayState, opts: Opts = {}) {
  const o = overlay(opts);
  const a = post();
  const id = state.status === "done" ? state.result.itemId : nextId();
  o.render(id, a, state);
  const c = chip(a);
  const out = { html: c.innerHTML, words: [...c.querySelectorAll(".qw")].map((w) => text(w)), count: text(c.querySelector(".qn")), ear: !!c.querySelector(".qe"), label: c.getAttribute("aria-label") ?? "", dot: c.querySelector(".qd")?.className ?? "" };
  o.clear();
  return out;
}
/** Details of one render (the chip's click, as a reader opens them), or the focus panel. */
function details(state: OverlayState, opts: Opts = {}) {
  const o = overlay(opts);
  const a = post();
  const id = state.status === "done" ? state.result.itemId : nextId();
  o.render(id, a, state);
  click(chip(a));
  const panel = tabRoot(a)!.querySelector<HTMLElement>(".panel");
  return { o, a, id, panel, section: panel?.querySelector<HTMLElement>("[data-video-post]") ?? null };
}

// ── “done” is not “the whole video” (2026-12-10, review) ─────────────────────────────────────
test("heardWhole: done, not silent, a known duration, covered to within 2 s of it; the texts say only what was heard", () => {
  const p = (x: Partial<VideoProgress>): VideoProgress => ({ phase: "done", coveredSec: 0, ...x });
  assert.equal(heardWhole(p({ coveredSec: 30, durationSec: 30 })), true);
  assert.equal(heardWhole(p({ coveredSec: 28, durationSec: 30 })), true, "within 2 s of the end");
  assert.equal(heardWhole(p({ coveredSec: 27.9, durationSec: 30 })), false);
  assert.equal(heardWhole(p({ coveredSec: 40, durationSec: 90 })), false, "paused, scrolled away or the 180 s budget");
  assert.equal(heardWhole(p({ coveredSec: 30 })), false, "no duration known");
  for (const durationSec of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) assert.equal(heardWhole(p({ coveredSec: 30, durationSec })), false, String(durationSec));
  assert.equal(heardWhole(p({ coveredSec: 30, durationSec: 30, reason: "silent" })), false, "silent");
  for (const phase of ["listening", "transcribing", "muted", "unavailable"] as const) assert.equal(heardWhole(p({ phase, coveredSec: 30, durationSec: 30 })), false, phase);
  assert.equal(heardWhole(undefined), false);
  // the long note
  assert.equal(videoNote("en", p({ coveredSec: 30, durationSec: 30 })), "Whole video analyzed");
  assert.equal(videoNote("en", p({ coveredSec: 40, durationSec: 90 })), "Video heard up to 00:40");
  assert.equal(videoNote("en", p({ coveredSec: 75 })), "Video heard up to 01:15");
  assert.equal(videoNote("en", p({})), "Video heard");
  assert.equal(videoNote("en", p({ coveredSec: 30, durationSec: 30, reason: "silent" })), "No speech heard in this video.");
  assert.equal(videoNote("de", p({ coveredSec: 30, durationSec: 30 })), "Ganzes Video analysiert");
  assert.equal(videoNote("de", p({ coveredSec: 40, durationSec: 90 })), "Video bis 00:40 gehört");
  assert.equal(videoNote("de", p({})), "Video gehört");
  // the chip's short form
  assert.equal(videoShort("en", p({ coveredSec: 30, durationSec: 30 }))!.text, "video heard");
  assert.equal(videoShort("en", p({ coveredSec: 40, durationSec: 90 }))!.text, "part heard");
  assert.equal(videoShort("en", p({ coveredSec: 40 }))!.text, "part heard");
  assert.equal(videoShort("en", p({}))!.text, "video heard");
  assert.equal(videoShort("de", p({ coveredSec: 40, durationSec: 90 }))!.text, "Teil gehört");
  assert.equal(videoShort("en", p({ reason: "silent" }))!.text, "no speech");
  // the full line while the post is analysed again after the listening closed (pending + done)
  const o = overlay();
  const a = post();
  o.render(nextId(), a, { status: "pending", progress: p({ coveredSec: 40, durationSec: 90 }) });
  assert.equal(text(tabRoot(a)!.querySelector(".view .strip.pending .muted")), "Video heard up to 00:40");
  o.clear();
});

// ── the rule (pure) ──────────────────────────────────────────────────────────────────────────
test("learnMore: only a final result of a video Contra finished listening to whose techniques sit in the text or the video; kill constant and calm mode keep today's chip", () => {
  assert.equal(VIDEO_LEARN_MORE, true, "on by default");
  const id = nextId();
  const r = result(id);
  assert.equal(learnMore(true, false, done(r)), true, "relation text");
  // a partly heard video: the section says how far Contra heard it, so “Learn more” may lead there
  assert.equal(learnMore(true, false, done(r, { phase: "done", coveredSec: 10, durationSec: 30 })), true, "partly heard");
  assert.equal(learnMore(true, false, done(r, { phase: "done", coveredSec: 10 })), true, "no duration known");
  // the relation is derived from the lists, never taken from the wire
  assert.equal(learnMore(true, false, done(result(id, { videoPost: vp({ relation: "none", text: [{ key: "fear_framing", score: 0.8 }] }) }))), true, "wire “none”, a technique in the text");
  assert.equal(learnMore(true, false, done(result(id, { videoPost: vp({ relation: "text" }) }))), false, "wire “text”, empty lists");
  for (const relation of ["video", "shared", "different"] as const) {
    const parts = { text: [{ key: "fear_framing" as const, score: 0.8 }], spoken: [{ key: relation === "different" ? "us_vs_them" as const : "fear_framing" as const, score: 0.7, t: 3 }] };
    const v = relation === "video" ? vp({ relation, spoken: parts.spoken }) : vp({ relation, ...parts });
    assert.equal(learnMore(true, false, done(result(id, { videoPost: v }))), true, relation);
  }
  // the kill constant off and calm mode: today's chip, whatever the state
  assert.equal(learnMore(false, false, done(r)), false, "kill constant off");
  assert.equal(learnMore(true, true, done(r)), false, "calm mode");
  // not heard to the end, or nothing heard
  for (const progress of [
    { phase: "listening", coveredSec: 4 }, { phase: "transcribing", coveredSec: 8 }, { phase: "muted", coveredSec: 0 },
    { phase: "unavailable", coveredSec: 0, reason: "local" }, { phase: "unavailable", coveredSec: 0, reason: "limit" }, { phase: "done", coveredSec: 30, reason: "silent" },
  ] as VideoProgress[]) assert.equal(learnMore(true, false, done(r, progress)), false, `${progress.phase} ${progress.reason ?? ""}`);
  assert.equal(learnMore(true, false, { status: "done", result: r }), false, "no video progress");
  assert.equal(learnMore(true, false, done({ ...r, partial: true })), false, "a partial result");
  assert.equal(learnMore(true, false, done(result(id, { videoPost: vp({ relation: "none" }) }))), false, "relation none keeps “video heard”");
  assert.equal(learnMore(true, false, done(without(r))), false, "no videoPost");
  assert.equal(learnMore(true, false, done(result(id, { videoPost: { relation: "text" } as never }))), false, "malformed");
  assert.equal(learnMore(true, false, { status: "pending", progress: heard }), false);
  assert.equal(learnMore(true, false, { status: "error", message: "x" }), false);
});

test("validVideoPost: the contract's shape or nothing (arrays, known technique keys, finite numbers, a known relation); never throws", () => {
  const good = FIXTURE_VIDEO_POST.videoPost!;
  assert.equal(validVideoPost(good), good);
  assert.ok(validVideoPost(vp()), "relation none with empty lists");
  assert.ok(validVideoPost(vp({ relation: "video", spoken: [{ key: "fear_framing", score: 0.7 }] })), "a video part without a time");
  const bad: unknown[] = [
    undefined, null, 5, "text", [], {},
    { ...good, relation: "maybe" },
    { ...good, relation: undefined },
    { ...good, spoken: undefined },
    { ...good, shown: "none" },
    { ...good, text: [null] },
    { ...good, text: [{ key: "not_a_technique", score: 0.8 }] },
    { ...good, text: [{ key: "fear_framing", score: Number.NaN }] },
    { ...good, text: [{ key: "fear_framing", score: "0.8" }] },
    { ...good, text: [{ key: "fear_framing", score: 0.8, evidence: 42 }] },
    { ...vp({ relation: "video" }), spoken: [{ key: "fear_framing", score: 0.8, t: Number.POSITIVE_INFINITY }] },
    { ...vp({ relation: "video" }), spoken: [{ key: "fear_framing", score: 0.8, t: -1 }] },
  ];
  for (const x of bad) assert.equal(validVideoPost(x), undefined, JSON.stringify(x));
  // the relation from the wire is not trusted: it is derived from the validated lists by the contract's rule
  // (before: a "shared" without a common key was dropped as malformed; now it is what the lists say, "different")
  const fear = { key: "fear_framing" as const, score: 0.8 }, them = { key: "us_vs_them" as const, score: 0.7, t: 2 };
  assert.equal(validVideoPost(vp({ relation: "shared", text: [fear], spoken: [them] }))?.relation, "different");
  assert.equal(validVideoPost(vp({ relation: "none", text: [fear] }))?.relation, "text");
  assert.equal(validVideoPost(vp({ relation: "text", shown: [them] }))?.relation, "video");
  assert.equal(validVideoPost(vp({ relation: "different", text: [fear], spoken: [{ ...fear, t: 1 }] }))?.relation, "shared");
  assert.equal(validVideoPost(vp({ relation: "shared" }))?.relation, "none");
  assert.deepEqual(validVideoPost(vp({ relation: "none", text: [fear] })), vp({ relation: "text", text: [fear] }));
});

test("relationSentence: one sentence per relation, English and German word for word; “shared” names at most two techniques; a video not heard to the end gets the part variants", () => {
  const fear = { key: "fear_framing" as const, score: 0.8 }, them = { key: "us_vs_them" as const, score: 0.7 }, urge = { key: "urgency_language" as const, score: 0.6 };
  const de = (v: VideoPostSummary, whole = true) => relationSentence(v, "de", whole), en = (v: VideoPostSummary, whole = true) => relationSentence(v, "en", whole);
  assert.equal(de(vp({ relation: "text", text: [fear] })), "Die Techniken stehen im Text zum Video. Im Video selbst hat Contra sie nicht gefunden.");
  // “video” never calls a text calm that may not exist (a video without a caption), whole or not
  assert.equal(de(vp({ relation: "video", spoken: [fear] })), "Die Techniken kommen aus dem Video. Im Text dazu hat Contra keine gefunden.");
  assert.equal(de(vp({ relation: "shared", text: [fear, them], spoken: [{ ...fear, t: 2 }] })), "Text und Video nutzen dieselbe Technik: Angst-Framing.");
  assert.equal(de(vp({ relation: "shared", text: [fear, them, urge], spoken: [urge, fear], shown: [them] })), `Text und Video nutzen dieselben Techniken: Angst-Framing, ${techniqueLabel("us_vs_them", "de")}.`, "two of three, in the text's order");
  assert.equal(de(vp({ relation: "different", text: [fear], shown: [them] })), "Text und Video nutzen verschiedene Techniken.");
  assert.equal(de(vp({ relation: "none" })), "Weder im Text noch im Video starke Signale.");
  assert.equal(en(vp({ relation: "text", text: [fear] })), "The techniques are in the text that comes with the video. Contra did not find them in the video itself.");
  assert.equal(en(vp({ relation: "video", shown: [fear] })), "The techniques come from the video. Contra found none in the text with it.");
  assert.equal(en(vp({ relation: "shared", text: [fear], shown: [fear] })), "Text and video use the same technique: Fear framing.");
  assert.equal(en(vp({ relation: "shared", text: [them, fear], spoken: [fear, them] })), `Text and video use the same techniques: ${techniqueLabel("us_vs_them", "en")}, Fear framing.`);
  assert.equal(en(vp({ relation: "different", text: [fear], spoken: [them] })), "Text and video use different techniques.");
  assert.equal(en(vp({ relation: "none" })), "No strong signals in the text or in the video.");
  // not heard to the end: nothing is claimed about the part Contra did not hear
  assert.equal(en(vp({ relation: "text", text: [fear] }), false), "The techniques are in the text that comes with the video. Contra did not find them in the part of the video it heard.");
  assert.equal(de(vp({ relation: "text", text: [fear] }), false), "Die Techniken stehen im Text zum Video. Im gehörten Teil des Videos hat Contra sie nicht gefunden.");
  assert.equal(en(vp({ relation: "none" }), false), "No strong signals in the text or in the part of the video Contra heard.");
  assert.equal(de(vp({ relation: "none" }), false), "Weder im Text noch im gehörten Teil des Videos starke Signale.");
  for (const v of [vp({ relation: "video", spoken: [fear] }), vp({ relation: "shared", text: [fear], shown: [fear] }), vp({ relation: "different", text: [fear], spoken: [them] })]) {
    for (const lang of ["en", "de"] as const) assert.equal(relationSentence(v, lang, false), relationSentence(v, lang, true), `${v.relation} ${lang}: one text for both`);
  }
  // the relation comes from the lists, not from the wire
  assert.equal(en(vp({ relation: "none", text: [fear] })), en(vp({ relation: "text", text: [fear] })));
  // never a claim about the unheard part, never “real”, never an intention
  for (const lang of ["en", "de"] as const) for (const k of ["vp.rel.text.part", "vp.rel.none.part", "vp.rel.video", "vp.unplaced"] as const) assert.doesNotMatch(DICTS[lang][k], /\breal\b|\becht|\bwant|\bwill\b|\bwoll/i, `${lang} ${k}`);
});

// ── the resting chip ─────────────────────────────────────────────────────────────────────────
test("chip on a heard video (relation not none): dot · number · “Learn more”; every advertising word and every finding keeps its word; only “Opinion” and the technique's name give way", () => {
  const id = nextId();
  // the technique's name (today: “Us vs. them +1”) gives way: the number of techniques and the one word
  const named = chipOf(done(result(id)));
  assert.deepEqual(named.words, ["Learn more"]);
  assert.equal(named.count, "2", "the number of techniques, not a name");
  assert.equal(named.ear, false, "no ear");
  assert.ok(!named.html.includes("video heard"), "no “video heard” beside it");
  assert.match(named.label, /Whole video analyzed\. Learn more: video and text$/, "the accessible name gains the words");
  assert.equal(chipOf(done(without(result(id)))).words[0], techniqueLabel("us_vs_them", "en"), "without videoPost: today's chip names the technique");
  // the quiet word “Opinion” gives way
  const opinion = chipOf(done(result(id, { postKind: { key: "opinion", score: 0.9, provider: "rules" } })));
  assert.deepEqual(opinion.words, ["Learn more"]);
  assert.equal(opinion.count, "2");
  assert.match(opinion.label, /Opinion/, "the kind stays in the accessible name");
  // a partly heard video: “Learn more”, and the accessible name says how far Contra heard it
  const part = chipOf(done(result(id), { phase: "done", coveredSec: 10, durationSec: 30 }));
  assert.deepEqual(part.words, ["Learn more"]);
  assert.match(part.label, /Video heard up to 00:10\. Learn more: video and text$/);
  // every advertising word (labelled, open, hidden) and every finding keeps its word: the link pattern, a video with a platform label
  // (before: labelled advertising, a quiet word, gave way to “Learn more”)
  for (const [p, word] of [
    [{ ad: { kind: "labelled", by: "platform", provider: "rules" } }, "Ad"],
    [{ ad: { kind: "open", provider: "rules" } }, "Ad"],
    [{ link: scam }, "Link?"],
    [{ ad: { kind: "hidden", pattern: "personal_recommendation", evidence: "Use my code GLOW20", provider: "rules" } }, "Ad?"],
    [{ media: [media({ label: "likely_ai", provider: "platform-label", aiScore: 1 })] }, "AI"],
  ] as [Partial<AnalysisResult>, string][]) {
    const c = chipOf(done(result(id, p)));
    assert.deepEqual(c.words, [word], word);
    assert.equal(c.count, "2", `${word}: dot · number · word as before`);
    assert.ok(!c.label.includes("Learn more"), `${word}: nothing about “Learn more”`);
    assert.equal(c.html, chipOf(done(without(result(id, p)))).html, `${word}: exactly today's chip`);
  }
  // no technique at or above the reader's threshold (clean, or a weak signal): exactly today's chip, “video heard”
  // (before: the plain dot and “Learn more”)
  for (const [p, why] of [[{}, "clean"], [{ weakSignal: { key: "fear_framing", score: 0.45, evidence: "scared" } }, "weak"]] as [Partial<AnalysisResult>, string][]) {
    const quiet = chipOf(done(result(id, p)), { minScore: 0.9 });
    assert.deepEqual(quiet.words, ["video heard"], why);
    assert.equal(quiet.html, chipOf(done(without(result(id, p))), { minScore: 0.9 }).html, `${why}: today's chip`);
    assert.equal(quiet.label, chipOf(done(without(result(id, p))), { minScore: 0.9 }).label, `${why}: today's name`);
  }
  // German
  assert.deepEqual(chipOf(done(result(id)), { lang: "de" }).words, ["Mehr erfahren"]);
  assert.match(chipOf(done(result(id)), { lang: "de" }).label, /Mehr erfahren: Video und Text$/);
});

test("chip: every other case is today's chip (relation none, malformed, muted, unavailable, silent, still listening, partial, calm mode)", () => {
  const id = nextId();
  const same = (state: OverlayState, opts: Opts = {}, why = "") => {
    const now = chipOf(state, opts);
    const r = (state as Extract<OverlayState, { status: "done" }>).result;
    const today = chipOf({ ...state, result: without(r) } as OverlayState, opts);
    assert.equal(now.html, today.html, why);
    assert.equal(now.label, today.label, why);
    assert.ok(!now.words.includes("Learn more"), why);
  };
  same(done(result(id, { videoPost: vp({ relation: "none" }) })), {}, "relation none");
  assert.deepEqual(chipOf(done(result(id, { signals: [], overall: { level: "none", score: 0 }, videoPost: vp({ relation: "none" }) }))).words, ["video heard"], "relation none keeps “video heard”");
  for (const bad of [{ relation: "text" }, { ...FIXTURE_VIDEO_POST.videoPost, text: [{ key: "nope", score: 1 }] }, "text", 7]) same(done(result(id, { videoPost: bad as never })), {}, `malformed ${JSON.stringify(bad)}`);
  for (const progress of [
    { phase: "muted", coveredSec: 0 }, { phase: "unavailable", coveredSec: 0, reason: "local" }, { phase: "done", coveredSec: 30, reason: "silent" },
    { phase: "listening", coveredSec: 4, nextAt: Date.now() + 5000 },
  ] as VideoProgress[]) same(done(result(id), progress), {}, progress.phase);
  same(done(result(id, { partial: true }), { phase: "transcribing", coveredSec: 8 }), {}, "partial");
  same(done(result(id)), { calmMode: true }, "calm mode");
});

// ── Details: the section "Video and text" ────────────────────────────────────────────────────
test("Details: the chip's click opens Details; the section sits right after the summary and before the techniques (relation text)", () => {
  const { o, panel, section } = details(done(result(nextId())));
  assert.ok(panel, "the chip's click opens Details as before");
  assert.ok(section, "data-video-post");
  assert.equal(section!.getAttribute("data-relation"), "text");
  const html = panel!.innerHTML;
  assert.ok(html.indexOf('class="sum"') < html.indexOf("data-video-post") && html.indexOf("data-video-post") < html.indexOf('class="rows"'), "after .sum, before the techniques");
  assert.equal(text(section!.querySelector(".sec")), "Video and text");
  assert.equal(text(section!.querySelector(".vpr")), "The techniques are in the text that comes with the video. Contra did not find them in the video itself.");
  const groups = [...section!.querySelectorAll(".vpg")];
  assert.deepEqual(groups.map((x) => x.getAttribute("data-part")), ["text"], "only non-empty groups");
  assert.equal(text(groups[0]!.querySelector(".vph")), "In the text");
  const lines = [...groups[0]!.querySelectorAll(".vpl > div")];
  assert.deepEqual(lines.map((l) => text(l)), [`${techniqueLabel("us_vs_them", "en")} · THEY want you scared`, `${techniqueLabel("urgency_language", "en")} · Watch before it's gone`]);
  assert.equal(lines[0]!.querySelector(".t"), null, "the post's own words have no time");
  assert.equal(text(lines[0]!.querySelector("q")), "THEY want you scared", "the verbatim quote in <q>");
  assert.ok(lines[0]!.querySelector("[data-group] .k"), "the technique's mark, as the timeline draws it");
  const caps = [...section!.children].filter((x) => x.classList.contains("cap")).map((x) => text(x));
  assert.ok(caps.includes("Contra compares wording only. It does not check whether the text describes the video correctly."), "the limit line, always");
  assert.ok(caps.includes(DICTS.en["vp.ai.unchecked"]), "no AI verdict for the video: not checked");
  o.clear();
});

test("Details: all five relations, the video parts with their time, three lines per group then “+N more”, German", () => {
  const fear = { key: "fear_framing" as const, score: 0.9, evidence: "they are coming" };
  const them = { key: "us_vs_them" as const, score: 0.8, evidence: "us against them" };
  const urge = { key: "urgency_language" as const, score: 0.7, evidence: "now" };
  const scape = { key: "scapegoating" as const, score: 0.65, evidence: "their fault" };
  const sens = { key: "sensationalism" as const, score: 0.6, evidence: "SHOCKING" };
  const cases: [VideoPostSummary, string[]][] = [
    [vp({ relation: "video", spoken: [{ ...fear, t: 4 }, { ...them, t: 65 }], shown: [{ ...urge, t: 12 }] }), ["spoken", "shown"]],
    [vp({ relation: "shared", text: [fear], spoken: [{ ...fear, t: 2 }] }), ["text", "spoken"]],
    [vp({ relation: "different", text: [them], shown: [{ ...fear, t: 9 }] }), ["text", "shown"]],
    [vp({ relation: "none" }), []],
    [vp({ relation: "text", text: [fear, them, urge, scape, sens] }), ["text"]],
  ];
  for (const [v, parts] of cases) {
    for (const lang of ["en", "de"] as const) {
      const { o, section } = details(done(result(nextId(), { videoPost: v })), { lang });
      assert.ok(section, `${v.relation} ${lang}`);
      assert.equal(text(section!.querySelector(".vpr")), relationSentence(v, lang, true), `${v.relation} ${lang}: the one sentence`);
      assert.equal(text(section!.querySelector(".sec")), lang === "de" ? "Video und Text" : "Video and text");
      assert.deepEqual([...section!.querySelectorAll(".vpg")].map((x) => x.getAttribute("data-part")), parts, `${v.relation}: only non-empty groups`);
      const heads = [...section!.querySelectorAll(".vph")].map((x) => text(x));
      const want = { text: lang === "de" ? "Im Text" : "In the text", spoken: lang === "de" ? "Im Video gesagt" : "Said in the video", shown: lang === "de" ? "Im Video eingeblendet" : "Shown in the video" };
      assert.deepEqual(heads, parts.map((p) => want[p as keyof typeof want]));
      assert.ok([...section!.querySelectorAll(".cap")].some((x) => text(x) === DICTS[lang]["vp.limit"]), "the limit line");
      if (v.relation === "video") {
        const times = [...section!.querySelectorAll(".vpg[data-part='spoken'] .t")].map((x) => text(x));
        assert.deepEqual(times, ["00:04", "01:05"], "the time of each video part");
        assert.equal(text(section!.querySelector(".vpg[data-part='shown'] .t")), "00:12");
      }
      if (v.text.length === 5) {
        assert.equal(section!.querySelectorAll(".vpl > div").length, 3, "at most three lines");
        assert.equal(text(section!.querySelector(".vpg .cap")), lang === "de" ? "+2 weitere" : "+2 more");
        assert.equal(section!.querySelector(".vpg button"), null, "plain text, no new button");
      }
      o.clear();
    }
  }
  // German: the whole section in German
  const { o, section } = details(done(result(nextId())), { lang: "de" });
  assert.equal(text(section!.querySelector(".vpr")), "Die Techniken stehen im Text zum Video. Im Video selbst hat Contra sie nicht gefunden.");
  assert.ok(text(section).includes("Contra vergleicht nur die Wortwahl. Ob der Text das Video richtig wiedergibt, prüft es nicht."));
  assert.ok(text(section).includes("Ob dieses Video KI-erzeugt ist, hat Contra nicht geprüft. Ein Label der Plattform oder eine Angabe im Post stünde hier."));
  o.clear();
});

test("Details: a video Contra did not hear to the end (paused, scrolled away, the budget, the day's limit, no progress) gets the part sentences", () => {
  const fear = { key: "fear_framing" as const, score: 0.9, evidence: "they are coming" };
  const sentence = (state: OverlayState, lang: "en" | "de" = "en") => {
    const { o, section } = details(state, { lang });
    const out = text(section?.querySelector(".vpr"));
    o.clear();
    return out;
  };
  const textOnly = (id: string) => result(id, { videoPost: vp({ relation: "text", text: [fear] }) });
  const PART = "The techniques are in the text that comes with the video. Contra did not find them in the part of the video it heard.";
  for (const progress of [
    { phase: "done", coveredSec: 40, durationSec: 90 }, { phase: "done", coveredSec: 40 }, { phase: "done", coveredSec: 0 },
    { phase: "unavailable", coveredSec: 40, durationSec: 90, reason: "limit" },
  ] as VideoProgress[]) assert.equal(sentence(done(textOnly(nextId()), progress)), PART, JSON.stringify(progress));
  assert.equal(sentence({ status: "done", result: textOnly(nextId()) }), PART, "no video progress");
  assert.equal(sentence(done(textOnly(nextId()), { phase: "done", coveredSec: 40, durationSec: 90 }), "de"), "Die Techniken stehen im Text zum Video. Im gehörten Teil des Videos hat Contra sie nicht gefunden.");
  assert.equal(sentence(done(result(nextId(), { videoPost: vp({ relation: "none" }) }), { phase: "done", coveredSec: 40, durationSec: 90 })), "No strong signals in the text or in the part of the video Contra heard.");
  // heard to the end: the whole sentence
  assert.equal(sentence(done(textOnly(nextId()))), "The techniques are in the text that comes with the video. Contra did not find them in the video itself.");
});

test("Details: techniques the reader sees that are in none of the three lists get ONE muted line after the groups (the reader's threshold, never a dropped key)", () => {
  const S = (key: Parameters<typeof techniqueLabel>[0], score: number) => ({ key, score });
  // 4 techniques on the chip: 2 placed in the text, 2 in no list; a topic and the picture estimate never count here
  const r = (id: string, more: ReturnType<typeof S>[] = []) => result(id, {
    signals: [S("political_content", 0.88), S("us_vs_them", 0.81), S("urgency_language", 0.74), S("fear_framing", 0.7), S("scapegoating", 0.6), S("synthetic_media", 0.9), ...more],
  });
  const unplaced = (state: OverlayState, opts: Opts = {}) => {
    const { o, section } = details(state, opts);
    const line = section?.querySelector("[data-unplaced]");
    const out = { line: line ? text(line) : null, afterGroups: !!line && !!section && [...section.children].indexOf(line) > [...section.children].indexOf([...section.querySelectorAll(".vpg")].at(-1)!), muted: !!line?.classList.contains("cap"), sentence: text(section?.querySelector(".vpr")), chip: chipOf(state, opts).count };
    o.clear();
    return out;
  };
  const four = unplaced(done(r(nextId())));
  assert.equal(four.chip, "4", "the chip counts four");
  assert.equal(four.line, "2 more without a place: Contra cannot tell whether from the text or the video.");
  assert.equal(four.afterGroups, true);
  assert.equal(four.muted, true);
  // the relation sentence stays; the muted line says that it does not cover the two
  assert.equal(four.sentence, "The techniques are in the text that comes with the video. Contra did not find them in the video itself.");
  assert.equal(unplaced(done(r(nextId())), { lang: "de" }).line, "2 weitere ohne Zuordnung: Contra kann nicht sagen, ob aus dem Text oder dem Video.");
  // the reader's threshold: at 0.65 only fear framing (0.7) is on the chip and in no list
  assert.equal(unplaced(done(r(nextId())), { minScore: 0.65 }).line, "1 more without a place: Contra cannot tell whether from the text or the video.");
  assert.equal(unplaced(done(r(nextId())), { minScore: 0.72 }).line, null, "everything the reader sees has a place");
  // the slop form signal is on the chip, but the contract never places it: not counted as “cannot tell”
  const slop = unplaced(done(r(nextId(), [S("possible_ai_slop", 0.9)])));
  assert.equal(slop.chip, "5");
  assert.equal(slop.line, "2 more without a place: Contra cannot tell whether from the text or the video.");
  // every technique placed somewhere: no line
  assert.equal(unplaced(done(result(nextId()))).line, null);
});

test("Details: a quote with <b> stays text (escaped), and is never translated", () => {
  const v = vp({ relation: "text", text: [{ key: "fear_framing", score: 0.9, evidence: "Look <b>here</b> & <img src=x onerror=alert(1)>" }] });
  for (const lang of ["en", "de"] as const) {
    const { o, section } = details(done(result(nextId(), { videoPost: v })), { lang });
    const q = section!.querySelector("q")!;
    assert.equal(q.textContent, "Look <b>here</b> & <img src=x onerror=alert(1)>", lang);
    assert.equal(section!.querySelector("q b"), null, "no element from the quote");
    assert.equal(section!.querySelector("img"), null);
    assert.ok(q.innerHTML.includes("&lt;b&gt;"));
    o.clear();
  }
});

test("Details: a malformed or missing videoPost = no section and no throw; a partial result = no section", () => {
  const bad: unknown[] = [null, "text", 3, [], { relation: "text" }, { text: [], spoken: [], shown: [], relation: "?" }, { text: [{ key: "fear_framing", score: Infinity }], spoken: [], shown: [], relation: "text" }, { text: [{}], spoken: [], shown: [], relation: "text" }];
  for (const x of bad) {
    const { o, panel, section } = details(done(result(nextId(), { videoPost: x as never })));
    assert.ok(panel, `${JSON.stringify(x)}: Details still open`);
    assert.equal(section, null, JSON.stringify(x));
    o.clear();
  }
  const { o, section } = details(done(without(result(nextId()))));
  assert.equal(section, null, "no videoPost");
  o.clear();
  const live = details(done(result(nextId(), { partial: true }), { phase: "transcribing", coveredSec: 8 }));
  assert.ok(live.panel);
  assert.equal(live.section, null, "a partial result has no section");
  live.o.clear();
});

test("Details: the AI line, by the rules (feature on: a platform label or a statement is said in the media lines' words, anything else “not checked”; feature off: nothing)", () => {
  const aiLines = (p: Partial<AnalysisResult>, opts: Opts = {}) => {
    const { o, section } = details(done(result(nextId(), p)), opts);
    const out = [...section!.querySelectorAll("[data-ai]")].map((x) => [x.getAttribute("data-ai"), text(x)]);
    o.clear();
    return out;
  };
  assert.deepEqual(aiLines({}), [["unchecked", DICTS.en["vp.ai.unchecked"]]], "no verdict");
  assert.deepEqual(aiLines({ media: [media({})] }), [["unchecked", DICTS.en["vp.ai.unchecked"]]], "an estimate is not a check of the video");
  assert.deepEqual(aiLines({ media: [media({ label: "no_signs", aiScore: 0.1 })] }), [["unchecked", DICTS.en["vp.ai.unchecked"]]]);
  assert.deepEqual(aiLines({ media: [media({ type: "image", label: "likely_ai", provider: "platform-label", aiScore: 1 })] }), [["unchecked", DICTS.en["vp.ai.unchecked"]]], "a picture's label is not the video's");
  assert.deepEqual(aiLines({ media: [media({ label: "likely_ai", provider: "platform-label", aiScore: 1 })] }), [["fact", "Labelled as AI by the platform · platform label"]], "platform fact");
  assert.deepEqual(aiLines({ media: [media({ label: "unknown", provider: "vision", aiScore: 0, said: { by: "author", quote: "#aiart" } })] }), [["said", "Stated as AI-made · the post itself"]], "said");
  assert.deepEqual(aiLines({ media: [media({ label: "likely_ai", provider: "platform-label", aiScore: 1 })] }, { lang: "de" }).map((x) => x[0]), ["fact"]);
  assert.deepEqual(aiLines({}, { features: { ...DEFAULT_FEATURES, mediaCheck: false } }), [], "feature off: no AI line");
  assert.deepEqual(aiLines({ media: [media({ label: "likely_ai", provider: "platform-label", aiScore: 1 })] }, { features: { ...DEFAULT_FEATURES, mediaCheck: false } }), []);
  // the AI line never claims a check: no word of a verdict in the unchecked line
  for (const lang of ["en", "de"] as const) assert.doesNotMatch(DICTS[lang]["vp.ai.unchecked"], /\breal\b|\becht|fake|likely|wahrscheinlich/i);
});

test("Details: the timeline block keeps its rule from before the section (a live-tracked panel and the focus view show it); the section is there as well", () => {
  const timeline = [{ t: 4, key: "us_vs_them" as const, score: 0.81, evidence: "THEY want you scared" }];
  const videoPost = vp({ relation: "video", spoken: [{ key: "us_vs_them", score: 0.81, evidence: "THEY want you scared", t: 4 }] });
  // the live tracker first (a partial result starts it), then the final result
  const run = (final: AnalysisResult) => {
    const o = overlay();
    const a = post();
    o.render(final.itemId, a, done({ ...final, partial: true }, { phase: "transcribing", coveredSec: 4 }));
    click(chip(a));
    const livePanel = tabRoot(a)!.querySelector(".panel")!;
    const liveHtml = livePanel.innerHTML;
    o.render(final.itemId, a, done(final));
    const panel = tabRoot(a)!.querySelector(".panel")!;
    const out = { liveTimeline: liveHtml.includes("Timeline"), liveSection: liveHtml.includes("data-video-post"), timeline: panel.querySelectorAll(".log:not(.vpl)").length, section: panel.querySelectorAll("[data-video-post]").length };
    o.clear();
    return out;
  };
  const id = nextId();
  // before (2026-12-10, review): with the section, the timeline of the live-tracked panel was dropped, and with it every moment
  // the section's lists do not hold (they keep one entry per technique, at most five)
  assert.deepEqual(run(result(id, { timeline, videoPost })), { liveTimeline: true, liveSection: false, timeline: 1, section: 1 }, "with the section: the timeline stays");
  assert.deepEqual(run(without(result(nextId(), { timeline }))), { liveTimeline: true, liveSection: false, timeline: 1, section: 0 }, "without it: the timeline as before");
  // the focus view: its full timeline and the section
  const o = createOverlay({ layout: "focus", theme: "light", stats: false, lang: "en", minScore: 0.5 });
  o.render(id, post(), done(result(id, { timeline, videoPost })));
  const root = document.querySelector("fedo-focus")!.shadowRoot!;
  assert.equal(root.querySelectorAll("[data-video-post]").length, 1);
  assert.equal(root.querySelectorAll(".log:not(.vpl)").length, 1, "focus keeps its timeline");
  o.clear();
});
