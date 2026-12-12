/**
 * What a listened video says (`result.videoSummary`, 2026-12-10): the only door `validVideoSummary`, the merged list, and the
 * section "In the video" in Details. Fake DOM (linkedom), no browser, no network.
 *   node --max-old-space-size=768 --import tsx --test ui/test/video-summary.test.ts
 * NOT covered here (needs a real browser): how the 240 px scroll box looks and scrolls (linkedom has no layout).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { FIXTURE_VIDEO_SUMMARY, type AnalysisResult, type LinkVerdict, type OverlayState, type TimelineEvent, type VideoProgress, type VideoSummary } from "@contracts";
import { installDom, tabRoot } from "./dom-env";

const { window, document } = installDom();
const g = globalThis as Record<string, unknown>;
g.CSS = { escape: (s: string) => s.replace(/["\\]/g, "\\$&") };

const { createOverlay, videoSummaryOf, VIDEO_SUMMARY_UI } = await import("../index");
const { mergeVideoSummary, validVideoSummary, VS_LIVE_LINES, VS_LIVE_MOMENTS } = await import("../video-summary");
const { DICTS, techniqueLabel } = await import("../i18n");
const { OVERLAY_CSS } = await import("../styles");

type Opts = NonNullable<Parameters<typeof createOverlay>[0]>;
let n = 0;
const nextId = () => `tiktok:${77000 + ++n}`;
const FX = FIXTURE_VIDEO_SUMMARY;
const VS = FX.videoSummary!;
const heard: VideoProgress = { phase: "done", coveredSec: 45, durationSec: 45 };
const listening: VideoProgress = { phase: "transcribing", coveredSec: 36, durationSec: 90 };
const result = (id: string, p: Partial<AnalysisResult> = {}): AnalysisResult => ({ ...FX, itemId: id, ...p });
const without = (r: AnalysisResult): AnalysisResult => { const { videoSummary: _gone, ...rest } = r; return rest; };
/** `null` = a result without video progress (an `undefined` would take the default) */
const done = (r: AnalysisResult, progress: VideoProgress | null = heard): OverlayState => (progress ? { status: "done", result: r, progress } : { status: "done", result: r });
const scam: LinkVerdict = { action: "block", kind: "scam", reasons: ["wallet_connect", "shortened_link"], domain: "bit.ly", provider: "rules" };
const show = (x: unknown) => String(JSON.stringify(x));

function post(): HTMLElement {
  document.body.innerHTML = "";
  const a = document.createElement("article");
  a.innerHTML = `<div class="author">Name <span class="handle">@handle</span></div><div class="text">Watch this before the banks take it down.</div>`;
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
/** The chip of one render and the unfolded line under it (before Details open): their html and the chip's accessible name. */
function restOf(state: OverlayState, opts: Opts = {}) {
  const o = overlay(opts);
  const a = post();
  o.render(state.status === "done" ? state.result.itemId : nextId(), a, state);
  const c = chip(a);
  const out = { html: c.innerHTML, label: c.getAttribute("aria-label") ?? "", line: tabRoot(a)!.querySelector(".view")?.innerHTML ?? "" };
  o.clear();
  return out;
}
/** Details of one render (the chip's click, as a reader opens them). */
function details(state: OverlayState, opts: Opts = {}) {
  const o = overlay(opts);
  const a = post();
  o.render(state.status === "done" ? state.result.itemId : nextId(), a, state);
  click(chip(a));
  const panel = tabRoot(a)!.querySelector<HTMLElement>(".panel");
  return { o, a, panel, section: panel?.querySelector<HTMLElement>("[data-video-summary]") ?? null };
}
/** The focus view's panel for one final result. */
function focusPanel(r: AnalysisResult, opts: Opts = {}) {
  const o = createOverlay({ layout: "focus", theme: "light", stats: false, lang: "en", minScore: 0.5, ...opts });
  o.render(r.itemId, post(), done(r));
  const panel = document.querySelector("fedo-focus")!.shadowRoot!.querySelector<HTMLElement>(".panel")!;
  const out = { html: panel.innerHTML, section: panel.querySelector("[data-video-summary]"), timeline: panel.querySelectorAll(".log:not(.vpl):not(.vsl)").length, timelineHead: text(panel).includes("Timeline") };
  o.clear();
  return out;
}
const entries = (section: Element | null) => [...(section?.querySelectorAll(".vsl > div") ?? [])].map((d) => ({ kind: d.getAttribute("data-vs"), t: text(d.querySelector(".t")), why: d.querySelector(".vsw") ? text(d.querySelector(".vsw")) : null, el: d }));
const capsOf = (section: Element) => [...section.children].filter((x) => x.classList.contains("cap")).map((x) => text(x));

// ── the only door (pure) ───────────────────────────────────────────────────────────────────
test("validVideoSummary: the fixture passes as a cleaned copy; a container that is not the contract's shape is missing; nothing left of about and lines is missing", () => {
  const good = validVideoSummary(VS);
  assert.deepEqual(good, VS);
  assert.notEqual(good, VS, "a new object, never the wire's");
  assert.deepEqual(validVideoSummary({ about: "A talk about bank fees.", lines: [], lang: "en" }), { about: "A talk about bank fees.", lines: [], lang: "en" }, "about only (nothing heard in lines yet)");
  assert.deepEqual(validVideoSummary({ lines: [{ t: 0, text: "He says hello." }], lang: "de" }), { lines: [{ t: 0, text: "He says hello." }], lang: "de" }, "lines only");
  const bad: unknown[] = [
    undefined, null, 0, "about", true, [], [VS], {},
    { ...VS, lines: undefined }, { ...VS, lines: "line" }, { ...VS, lines: {} },
    { ...VS, lang: undefined }, { ...VS, lang: 7 }, { ...VS, lang: null },
    { ...VS, reasons: "why" }, { ...VS, reasons: {} }, { ...VS, reasons: null },
    { lines: [], lang: "en" }, { about: " \n\t ", lines: [], lang: "en" }, { about: 5, lines: [], lang: "en" },
    { lines: [{ t: 0, text: "" }, { t: 1, text: "   " }], lang: "en" },
  ];
  for (const x of bad) assert.equal(validVideoSummary(x), undefined, show(x));
});

test("validVideoSummary: wrong types inside are dropped one by one (t finite and >= 0, text / why non-empty strings, a known technique key); about of the wrong type is missing", () => {
  const v = validVideoSummary({
    about: 42,
    lines: [
      { t: 5, text: "He says the fees are new." }, { t: -1, text: "negative" }, { t: Number.NaN, text: "nan" }, { t: Number.POSITIVE_INFINITY, text: "inf" },
      { t: "3", text: "a string time" }, { t: 2, text: 7 }, { t: 2, text: "   " }, { t: 2 }, { text: "no time" }, null, "a line", [1, "x"],
    ],
    reasons: [
      { key: "fear_framing", t: 5, why: "The words present a threat." }, { key: "not_a_technique", t: 5, why: "w" }, { key: "fear_framing", t: -2, why: "w" },
      { key: "fear_framing", t: 5, why: "" }, { key: "fear_framing", t: 5, why: 9 }, { key: 3, t: 5, why: "w" }, { key: "fear_framing", why: "w" }, null, "why",
    ],
    lang: " en ",
  });
  assert.deepEqual(v, { lines: [{ t: 5, text: "He says the fees are new." }], reasons: [{ key: "fear_framing", t: 5, why: "The words present a threat." }], lang: "en" });
  // extra fields on the wire are not carried over
  assert.deepEqual(validVideoSummary({ lines: [{ t: 1, text: "x", html: "<b>x</b>" }], lang: "en", extra: 1 }), { lines: [{ t: 1, text: "x" }], lang: "en" });
  // no reasons left: the field is left out
  assert.equal(validVideoSummary({ lines: [{ t: 1, text: "x" }], reasons: [{ key: "nope", t: 1, why: "w" }], lang: "en" })!.reasons, undefined);
});

test("validVideoSummary: lines sorted by time (stable), at most 40 lines and 12 reasons, text cut to 160 characters (whole characters), whitespace collapsed", () => {
  const sorted = validVideoSummary({ lines: [{ t: 30, text: "c" }, { t: 0, text: "a" }, { t: 12, text: "b1" }, { t: 12, text: "b2" }], lang: "en" })!;
  assert.deepEqual(sorted.lines.map((l) => l.text), ["a", "b1", "b2", "c"]);
  const many = validVideoSummary({
    lines: Array.from({ length: 50 }, (_, i) => ({ t: 50 - i, text: `line ${50 - i}` })),
    reasons: Array.from({ length: 20 }, (_, i) => ({ key: "fear_framing", t: i, why: `why ${i}` })),
    lang: "en",
  })!;
  assert.equal(many.lines.length, 40);
  assert.deepEqual([many.lines[0]!.t, many.lines[39]!.t], [1, 40], "sorted first, then the first 40");
  assert.equal(many.reasons!.length, 12);
  assert.equal(many.reasons![11]!.why, "why 11");
  const cut = validVideoSummary({
    about: "  A\n\tlong    about  ",
    lines: [{ t: 1, text: "word ".repeat(60) }, { t: 2, text: "😀".repeat(200) }],
    reasons: [{ key: "us_vs_them", t: 1, why: "x".repeat(400) }],
    lang: "en",
  })!;
  assert.equal(cut.about, "A long about");
  assert.equal(cut.lines[0]!.text, "word ".repeat(32).trimEnd(), "cut at 160, no trailing space");
  assert.equal(cut.lines[1]!.text, "😀".repeat(160), "160 whole characters: never half an emoji");
  assert.equal(cut.reasons![0]!.why.length, 160);
});

test("mergeVideoSummary: one list by time, the summary line first at the same time; a reason only for the moment with the same key and time", () => {
  const vs = validVideoSummary(VS)!;
  const m = mergeVideoSummary(vs, FX.timeline);
  assert.deepEqual(m.map((x) => [x.kind, x.t]), [["line", 0], ["line", 12], ["moment", 12], ["line", 24], ["line", 31], ["moment", 31]]);
  const moments = m.filter((x) => x.kind === "moment") as Extract<(typeof m)[number], { kind: "moment" }>[];
  assert.deepEqual(moments.map((x) => [x.ev.key, x.why]), [["fear_framing", VS.reasons![0]!.why], ["us_vs_them", VS.reasons![1]!.why]]);
  // the same key at another time, another key at a reason's time: no reason
  const more: TimelineEvent[] = [...FX.timeline!, { t: 20, key: "fear_framing", score: 0.6, evidence: "again" }, { t: 12, key: "urgency_language", score: 0.6 }];
  const m2 = mergeVideoSummary(vs, more).filter((x) => x.kind === "moment") as typeof moments;
  assert.deepEqual(m2.map((x) => [x.t, x.ev.key, x.why ?? null]), [[12, "fear_framing", VS.reasons![0]!.why], [12, "urgency_language", null], [20, "fear_framing", null], [31, "us_vs_them", VS.reasons![1]!.why]]);
  // malformed moments are left out (a quote that is not a string too); no timeline = the lines alone
  const odd = mergeVideoSummary(vs, [null, "x", { t: Number.NaN, key: "fear_framing" }, { t: 3, key: "nope" }, { t: -1, key: "fear_framing" }, { t: 3, key: "fear_framing", evidence: 5 }]);
  assert.deepEqual(odd.filter((x) => x.kind === "moment").map((x) => (x as (typeof moments)[number]).ev), [{ t: 3, key: "fear_framing", score: 0 }]);
  assert.deepEqual(mergeVideoSummary(vs, undefined).map((x) => x.kind), ["line", "line", "line", "line"]);
  assert.deepEqual(mergeVideoSummary(vs, "timeline").length, 4);
});

// ── Details: the section "In the video" ──────────────────────────────────────────────────────
test("Details of a finished video: heading, the about sentence, ONE list by time in the scroll box, each reason under its moment, the limit line last; after “Video and text”, before the techniques", () => {
  const { o, panel, section } = details(done(result(nextId())));
  assert.ok(section, "data-video-summary");
  assert.equal(section!.getAttribute("data-live"), "false");
  const html = panel!.innerHTML;
  assert.ok(html.indexOf('class="sum"') < html.indexOf("data-video-post"), "after .sum");
  assert.ok(html.indexOf("data-video-post") < html.indexOf("data-video-summary"), "after “Video and text”");
  assert.ok(html.indexOf("data-video-summary") < html.indexOf('class="rows"'), "before the techniques");
  assert.equal(text(section!.querySelector(".sec")), "In the video");
  assert.equal(section!.querySelector(".sec")!.nextElementSibling!.className, "vsa", "the about sentence first");
  assert.equal(text(section!.querySelector(".vsa")), VS.about);
  const list = entries(section);
  assert.deepEqual(list.map((x) => [x.kind, x.t]), [["line", "00:00"], ["line", "00:12"], ["moment", "00:12"], ["line", "00:24"], ["line", "00:31"], ["moment", "00:31"]]);
  assert.deepEqual(list.filter((x) => x.kind === "line").map((x) => text(x.el.querySelector(".vst"))), VS.lines.map((l) => l.text));
  // a technique moment keeps the timeline's look (time, mark, label, quote) and gets its reason, muted, under it
  const fear = list[2]!.el;
  assert.ok(fear.querySelector('[data-group] .k'), "the technique's mark");
  assert.equal(text(fear.querySelector("[data-group]")), `${techniqueLabel("fear_framing", "en")} · they are coming for your savings`);
  assert.equal(text(fear.querySelector("q")), "they are coming for your savings");
  assert.deepEqual(list.map((x) => x.why), [null, null, VS.reasons![0]!.why, null, null, VS.reasons![1]!.why], "a reason under its own moment only");
  assert.ok(fear.querySelector(".vsw")!.previousElementSibling === fear.querySelector("[data-group]"), "right under the label");
  // final: every entry, in the box with its own scrolling; no “earlier” line, no button
  const box = section!.querySelector(".vsl")!;
  assert.ok(box.classList.contains("vsall"), "the scroll box");
  assert.equal(list.length, 6);
  assert.equal(section!.querySelector("[data-earlier]") === null, true);
  assert.equal(section!.querySelector("button") === null, true, "no new control");
  // heard whole: no “up to” line; the limit line always, last
  assert.equal(section!.querySelector("[data-upto]") === null, true);
  assert.equal(text(section!.lastElementChild), "Written by an AI from what Contra heard. It can contain errors and says nothing about whether it is true.");
  assert.ok(section!.lastElementChild!.classList.contains("cap"), "muted");
  o.clear();
  // the scroll box is CSS only: about 240 px, its own scrolling, never hands the wheel on to the page; no animation in the section's rules
  assert.ok(OVERLAY_CSS.includes(".vs .log.vsall { max-height: 240px; overflow-y: auto; overscroll-behavior: contain; }"));
  const vsRules = OVERLAY_CSS.split("\n").filter((l) => /^\s*\.(vs|vsa|vst|vsb|vsw|log\.vsl)\b/.test(l));
  assert.ok(vsRules.length >= 6, "the section's rules are in the overlay CSS");
  for (const rule of vsRules) assert.doesNotMatch(rule, /animation|transition|#[0-9a-f]{3,8}\b|rgb\(/i, `tokens only, no motion: ${rule}`);
});

test("Details while the video is listened to: the newest 3 lines and 3 moments under one muted “+N earlier” line, no scroll box, no second LIVE badge; the final result then shows every entry", () => {
  const lines = Array.from({ length: 8 }, (_, i) => ({ t: i * 5, text: `Line ${i}.` }));
  const id = nextId();
  const final = result(id, { videoSummary: { ...VS, lines } });
  const o = overlay();
  const a = post();
  o.render(id, a, done({ ...final, partial: true }, listening));
  click(chip(a));
  let panel = tabRoot(a)!.querySelector(".panel")!;
  let section = panel.querySelector("[data-video-summary]")!;
  assert.ok(section, "shown while the video is listened to");
  assert.equal(section.getAttribute("data-live"), "true");
  assert.deepEqual([VS_LIVE_LINES, VS_LIVE_MOMENTS], [3, 3]);
  const live = entries(section);
  assert.deepEqual(live.map((x) => x.t), ["00:12", "00:25", "00:30", "00:31", "00:35"], "the newest 3 of 8 lines and both moments, by time");
  assert.equal(live[3]!.why, VS.reasons![1]!.why, "a reason also while live");
  const earlier = section.querySelector("[data-earlier]")!;
  assert.equal(text(earlier), "+5 earlier");
  assert.ok(earlier.classList.contains("cap"), "muted");
  assert.ok(earlier.nextElementSibling!.classList.contains("vsl"), "above the list");
  assert.ok(!section.querySelector(".vsl")!.classList.contains("vsall"), "no scroll box while live");
  assert.equal(section.querySelector("button") === null, true, "no button");
  assert.equal(panel.querySelectorAll(".live").length, 1, "the panel's own LIVE status, no second badge");
  assert.equal(section.querySelectorAll(".live, [data-live-badge]").length, 0);
  assert.equal(text(section.querySelector("[data-upto]")), "Covers the video up to 00:36.");
  assert.equal(panel.querySelectorAll(".log:not(.vpl):not(.vsl)").length, 0, "the live tracker's timeline block is replaced");
  assert.ok(!text(panel).includes("Timeline"));
  // the final result in the same open panel: every entry in the scroll box
  o.render(id, a, done(final));
  panel = tabRoot(a)!.querySelector(".panel")!;
  section = panel.querySelector("[data-video-summary]")!;
  assert.equal(section.getAttribute("data-live"), "false");
  assert.equal(entries(section).length, 10);
  assert.equal(section.querySelector("[data-earlier]") === null, true);
  assert.ok(section.querySelector(".vsl")!.classList.contains("vsall"));
  assert.equal(panel.querySelectorAll(".log:not(.vpl):not(.vsl)").length, 0, "still no timeline block");
  o.clear();
  // three lines and three moments or fewer while live: no “earlier” line
  const few = details(done(result(nextId(), { partial: true, videoSummary: { ...VS, lines: VS.lines.slice(1) } }), listening));
  assert.equal(entries(few.section).length, 5);
  assert.equal(few.section!.querySelector("[data-earlier]") === null, true);
  few.o.clear();
});

test("Details: “Covers the video up to …” only when Contra did not hear the whole video and the covered time is known; always before the limit line", () => {
  const upto = (progress: VideoProgress | null, lang: "en" | "de" = "en") => {
    const { o, section } = details(done(result(nextId()), progress), { lang });
    const line = section!.querySelector("[data-upto]");
    const out = line ? { text: text(line), beforeLimit: line.nextElementSibling === section!.lastElementChild } : null;
    o.clear();
    return out;
  };
  assert.equal(upto(heard), null, "heard whole");
  assert.equal(upto({ phase: "done", coveredSec: 44, durationSec: 45 }), null, "within 2 s of the end = whole");
  assert.deepEqual(upto({ phase: "done", coveredSec: 40, durationSec: 90 }), { text: "Covers the video up to 00:40.", beforeLimit: true }, "paused / scrolled away / the budget");
  assert.deepEqual(upto({ phase: "done", coveredSec: 75 }), { text: "Covers the video up to 01:15.", beforeLimit: true }, "no duration known");
  assert.deepEqual(upto({ phase: "done", coveredSec: 40, durationSec: 90 }, "de"), { text: "Reicht bis 00:40 im Video.", beforeLimit: true });
  // no covered time to name: no line (the limit line still says the text comes from what Contra heard)
  assert.equal(upto({ phase: "done", coveredSec: 0 }), null);
  assert.equal(upto(null), null, "no video progress");
});

test("Details: the old timeline block is gone where the section stands (focus, live tracker) and byte-for-byte as before without a usable summary", () => {
  const id = nextId();
  const withVs = focusPanel(result(id));
  assert.ok(withVs.section, "focus shows the section");
  assert.equal(withVs.timeline, 0, "no second list of the same moments");
  assert.equal(withVs.timelineHead, false);
  // without a summary, or with a malformed one: exactly today's focus panel, timeline block included
  const today = focusPanel(without(result(id)));
  assert.equal(today.section === null, true);
  assert.equal(today.timeline, 1, "today's timeline block");
  assert.equal(today.timelineHead, true);
  for (const bad of [{ lines: "x", lang: "en" }, { about: "", lines: [], lang: "en" }, null, 7]) {
    const r = { ...result(id), videoSummary: bad as unknown as VideoSummary };
    assert.equal(focusPanel(r).html, today.html, `malformed ${show(bad)}: today's panel`);
  }
  // the live tracker without a summary: its timeline block as before
  const o = overlay();
  const a = post();
  const r = without(result(nextId()));
  o.render(r.itemId, a, done({ ...r, partial: true }, listening));
  click(chip(a));
  const panel = tabRoot(a)!.querySelector(".panel")!;
  assert.equal(panel.querySelector("[data-video-summary]") === null, true);
  assert.equal(panel.querySelectorAll(".log:not(.vpl):not(.vsl)").length, 1);
  assert.ok(text(panel).includes("Timeline"));
  o.clear();
});

test("Details: HTML in the model's text stays text (escaped) in about, lines and reasons", () => {
  const evil = "Look <b>here</b> & <img src=x onerror=alert(1)>";
  const r = result(nextId(), { videoSummary: { about: evil, lines: [{ t: 0, text: evil }], reasons: [{ key: "fear_framing", t: 12, why: evil }], lang: "en" } });
  for (const lang of ["en", "de"] as const) {
    const { o, section } = details(done(r), { lang });
    assert.equal(section!.querySelector("img") === null, true, lang);
    assert.equal(section!.querySelector(".vsa b, .vst b, .vsw b") === null, true, "no element from the model's text");
    assert.equal(section!.querySelector(".vsa")!.textContent, evil);
    assert.equal(section!.querySelector(".vst")!.textContent, evil);
    assert.equal(section!.querySelector(".vsw")!.textContent, evil);
    assert.ok(section!.querySelector(".vsa")!.innerHTML.includes("&lt;img"));
    o.clear();
  }
});

test("kill constant and missing field: VIDEO_SUMMARY_UI off or no usable summary = no section, nothing thrown", () => {
  assert.equal(VIDEO_SUMMARY_UI, true, "on by default");
  const r = result(nextId());
  assert.deepEqual(videoSummaryOf(true, r), VS);
  assert.equal(videoSummaryOf(false, r), undefined, "kill constant off: nothing");
  assert.equal(videoSummaryOf(true, without(r)), undefined);
  assert.equal(videoSummaryOf(true, { ...r, videoSummary: { lines: [], lang: "en" } }), undefined);
  const { o, panel, section } = details(done(without(result(nextId()))));
  assert.ok(panel, "Details still open");
  assert.equal(section === null, true, "no videoSummary: no section");
  o.clear();
  for (const bad of [null, "text", 3, [], {}, { lines: [{ t: "0", text: 1 }], lang: "en" }]) {
    const d = details(done(result(nextId(), { videoSummary: bad as unknown as VideoSummary })));
    assert.ok(d.panel, `${show(bad)}: Details still open`);
    assert.equal(d.section === null, true, show(bad));
    d.o.clear();
  }
});

test("the resting chip and the unfolded line are byte-identical with and without a summary (final, part heard, live, calm mode, German)", () => {
  const cases: [OverlayState, Opts, string][] = [
    [done(result(nextId())), {}, "final, heard whole"],
    [done(result(nextId()), { phase: "done", coveredSec: 40, durationSec: 90 }), {}, "part heard"],
    [done(result(nextId(), { partial: true }), listening), {}, "live"],
    [done(result(nextId())), { calmMode: true }, "calm mode"],
    [done(result(nextId())), { lang: "de" }, "German"],
  ];
  for (const [state, opts, why] of cases) {
    const r = (state as Extract<OverlayState, { status: "done" }>).result;
    const now = restOf(state, opts);
    const today = restOf({ ...state, result: without(r) } as OverlayState, opts);
    assert.equal(now.html, today.html, `${why}: chip`);
    assert.equal(now.label, today.label, `${why}: accessible name`);
    assert.ok(now.line.includes('class="strip') && now.html.includes('class="qd'), `${why}: the line and the chip were drawn`);
    assert.equal(now.line, today.line, `${why}: unfolded line`);
    assert.ok(!now.html.includes(VS.about!) && !now.line.includes(VS.about!), `${why}: the summary only in Details`);
  }
});

test("a covered post shows nothing of the summary; calm mode keeps the section, as it keeps “Video and text”", () => {
  // a possible scam link covers a post on X (the cover is for X only in this round)
  const id = `x:${77000 + ++n}`;
  const o = overlay();
  const a = post();
  o.render(id, a, done(result(id, { link: scam })));
  assert.equal(a.hasAttribute("data-fedo-collapsed"), true, "covered");
  assert.equal(tabRoot(a) === null, true, "covered: no tab");
  const everything = [...document.querySelectorAll("fedo-layer > *")].map((h) => (h as HTMLElement).shadowRoot?.innerHTML ?? "").join("");
  assert.ok(everything.includes("Possible scam link"), "the cover is there");
  assert.ok(!everything.includes("data-video-summary") && !everything.includes(VS.about!) && !everything.includes(VS.lines[0]!.text), "nothing of the summary on the cover");
  o.clear();
  const f = createOverlay({ layout: "focus", theme: "light", stats: false, lang: "en", minScore: 0.5 });
  const b = post();
  f.render(id, b, done(result(id, { link: scam })));
  assert.equal(b.hasAttribute("data-fedo-collapsed"), true, "covered");
  const root = document.querySelector("fedo-focus")!.shadowRoot!;
  assert.equal(root.querySelector("[data-video-summary]") === null, true, "focus on a covered post: the cover's line only");
  assert.ok(!root.innerHTML.includes(VS.about!));
  f.clear();
  const calm = details(done(result(nextId())), { calmMode: true });
  assert.ok(calm.section, "calm mode: the section");
  assert.ok(calm.panel!.querySelector("[data-video-post]"), "as “Video and text”");
  calm.o.clear();
});

test("German: the whole section in German; the new strings word for word, and none claims truth or an intention", () => {
  const lines = Array.from({ length: 8 }, (_, i) => ({ t: i * 5, text: `Zeile ${i}.` }));
  const { o, section } = details(done(result(nextId(), { partial: true, videoSummary: { ...VS, lines, lang: "de" } }), listening), { lang: "de" });
  assert.equal(text(section!.querySelector(".sec")), "Im Video");
  assert.equal(text(section!.querySelector("[data-earlier]")), "+5 frühere");
  assert.equal(text(section!.querySelector("[data-upto]")), "Reicht bis 00:36 im Video.");
  assert.equal(text(section!.lastElementChild), "Von einer KI aus dem Gehörten geschrieben. Kann Fehler enthalten und sagt nichts darüber, ob es stimmt.");
  assert.ok(capsOf(section!).every((c) => !/\b(earlier|Covers|Written)\b/.test(c)), "no English line");
  o.clear();
  assert.deepEqual(
    (["vs.title", "vs.limit", "vs.upto", "vs.earlier"] as const).map((k) => [DICTS.en[k], DICTS.de[k]]),
    [
      ["In the video", "Im Video"],
      ["Written by an AI from what Contra heard. It can contain errors and says nothing about whether it is true.", "Von einer KI aus dem Gehörten geschrieben. Kann Fehler enthalten und sagt nichts darüber, ob es stimmt."],
      ["Covers the video up to {at}.", "Reicht bis {at} im Video."],
      ["+{n} earlier", "+{n} frühere"],
    ],
  );
  // never “real”, never an intention
  for (const lang of ["en", "de"] as const) for (const k of ["vs.title", "vs.limit", "vs.upto", "vs.earlier"] as const) assert.doesNotMatch(DICTS[lang][k], /\breal\b|\becht|\bwant|\bwill\b|\bwoll/i, `${lang} ${k}`);
});

// ── fixes 2026-12-12 (review of the real run) ─────────────────────────────────────────────────
test("Details: without a timeline from the analyzer the section merges the live tracker's own log, so no moment the reader saw disappears", () => {
  const id = nextId();
  const o = overlay();
  const a = post();
  // the analyzer sent no timeline: the old block showed the tracker's log (signals crossing 0.5 while the video plays)
  o.render(id, a, done(result(id, { partial: true, timeline: [] }), listening));
  click(chip(a));
  let section = tabRoot(a)!.querySelector(".panel")!.querySelector("[data-video-summary]");
  let moments = entries(section).filter((x) => x.kind === "moment");
  assert.deepEqual(moments.map((x) => text(x.el.querySelector("[data-group]"))), [`${techniqueLabel("fear_framing", "en")} · they are coming for your savings`, `${techniqueLabel("us_vs_them", "en")} · people like us against the elites`], "the log's moments, live");
  // the final result of the same video, still without a timeline: the log stays in the list
  o.render(id, a, done(result(id, { timeline: [] })));
  section = tabRoot(a)!.querySelector(".panel")!.querySelector("[data-video-summary]");
  moments = entries(section).filter((x) => x.kind === "moment");
  assert.equal(moments.length, 2, "final: the log's moments too");
  assert.equal(entries(section).length, 6, "4 lines + 2 moments");
  o.clear();
});

test("Details while live: the newest 3 summary lines and the newest 3 technique moments, merged by time, under “+N earlier” counting everything hidden", () => {
  const lines = Array.from({ length: 8 }, (_, i) => ({ t: i * 5, text: `Line ${i}.` }));
  const timeline: TimelineEvent[] = [31, 32, 33, 34, 36].map((t) => ({ t, key: "fear_framing", score: 0.7, evidence: `quote ${t}` }));
  const { o, section } = details(done(result(nextId(), { partial: true, timeline, videoSummary: { ...VS, lines } }), listening));
  const live = entries(section);
  assert.deepEqual(live.map((x) => `${x.kind} ${x.t}`), ["line 00:25", "line 00:30", "moment 00:33", "moment 00:34", "line 00:35", "moment 00:36"]);
  assert.equal(text(section!.querySelector("[data-earlier]")), "+7 earlier", "13 entries, 6 shown");
  o.clear();
});

test("Details: “Covers the video up to …” names the smaller of the summary's upTo and the heard time; also on a video heard whole when the summary stopped more than 3 s early", () => {
  const upto = (upTo: unknown, progress: VideoProgress | null) => {
    const { o, section } = details(done(result(nextId(), { videoSummary: { ...VS, upTo } as VideoSummary }), progress));
    const line = section!.querySelector("[data-upto]");
    const out = line ? text(line) : null;
    o.clear();
    return out;
  };
  assert.equal(upto(30, heard), "Covers the video up to 00:30.", "heard whole, the summary stopped at 00:30");
  assert.equal(upto(42.5, heard), null, "heard whole, the summary within 3 s of the end");
  assert.equal(upto(25, { phase: "done", coveredSec: 40, durationSec: 90 }), "Covers the video up to 00:25.", "part heard, the summary behind it");
  assert.equal(upto(60, { phase: "done", coveredSec: 40, durationSec: 90 }), "Covers the video up to 00:40.", "never past the heard time");
  assert.equal(upto(20, listening), "Covers the video up to 00:20.", "live");
  for (const bad of [-1, Number.NaN, Number.POSITIVE_INFINITY, "30", null]) {
    assert.equal(upto(bad, { phase: "done", coveredSec: 40, durationSec: 90 }), "Covers the video up to 00:40.", `${show(bad)}: today's rule`);
    assert.equal(upto(bad, heard), null, `${show(bad)}: heard whole, today's rule`);
  }
  assert.equal(upto(30, null), null, "no video progress: no line");
});

test("validVideoSummary keeps upTo only when it is a finite number >= 0", () => {
  assert.equal(validVideoSummary({ ...VS, upTo: 12.5 })!.upTo, 12.5);
  assert.equal(validVideoSummary({ ...VS, upTo: 0 })!.upTo, 0);
  for (const bad of [-0.5, Number.NaN, Number.POSITIVE_INFINITY, "12", null, {}]) assert.equal("upTo" in validVideoSummary({ ...VS, upTo: bad })!, false, show(bad));
});
