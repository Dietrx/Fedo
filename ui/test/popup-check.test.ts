/**
 * "Check this page" in the popup: a countdown to the hard deadline while the run goes, then a small result (ui/popup/check-view.ts).
 * Part 1: the pure words, from a fake clock. Part 2: the real popup.html + popup.ts in linkedom with a fake `chrome` and a fake clock:
 * a reopened popup, the tick that does not wait for the tab, the early end, German, the click, an older content script, failures.
 *   node --import tsx --test ui/test/popup-check.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseHTML } from "linkedom";
import type { PageCheck, PageCheckSummary } from "@contracts";
import { DICTS, LANGS, t, techniqueLabel } from "../i18n";
import { checkOf, checkView } from "../popup/check-view";
import { installDom } from "./dom-env";

const T = 1_765_000_000_000;
const running = (o: Partial<PageCheck> = {}): PageCheck => ({ startedAt: T, deadlineAt: T + 15_000, total: 8, done: 3, finished: false, ...o });
const finished = (summary: PageCheckSummary, o: Partial<PageCheck> = {}): PageCheck => ({ startedAt: T, deadlineAt: T + 15_000, total: 8, done: 8, finished: true, summary, ...o });
/** `topPill`: Contra at the top right (UiPrefs.topPill); undefined = on, as for a reader who never touched the switch */
const en = (now: number, c: PageCheck, layout: "strip" | "hud" | "buddy" | "focus" = "strip", factCheck = true, topPill?: boolean) => checkView(c, { now, lang: "en", layout, factCheck, topPill });
const de = (now: number, c: PageCheck, layout: "strip" | "hud" | "buddy" | "focus" = "strip", topPill?: boolean) => checkView(c, { now, lang: "de", layout, factCheck: true, topPill });

const FEED: PageCheckSummary = { checked: 8, withSignals: 3, unfinished: 0, top: [{ key: "fear_framing", n: 2 }, { key: "urgency_language", n: 2 }, { key: "us_vs_them", n: 1 }] };
const POST: PageCheckSummary = {
  checked: 7, withSignals: 3, unfinished: 1, listening: 1,
  top: [{ key: "fear_framing", n: 2 }, { key: "urgency_language", n: 2 }, { key: "us_vs_them", n: 1 }],
  main: { kind: "post", finished: true, level: "high", techniques: ["fear_framing", "us_vs_them", "factual_claim"], claims: 2 },
};

// ── part 1: the words ───────────────────────────────────────────────────────────────────────
test("checkOf: what the tab sent, made safe", () => {
  for (const bad of [undefined, null, "x", 7, {}, { startedAt: "x", deadlineAt: 1 }, { startedAt: 1 }, { startedAt: Number.NaN, deadlineAt: 1 }]) {
    assert.equal(checkOf(bad), undefined, JSON.stringify(bad));
  }
  assert.deepEqual(checkOf({ startedAt: T, deadlineAt: T + 15_000, total: Number.NaN, done: -3, finished: "yes" }), { startedAt: T, deadlineAt: T + 15_000, total: 0, done: 0, finished: false });
  assert.deepEqual(checkOf({ ...running({ total: 2.7, done: 1 }), collecting: true }), { ...running({ total: 2, done: 1 }), collecting: true });
  assert.deepEqual(checkOf(finished(FEED)), finished(FEED));
  assert.equal("summary" in checkOf({ ...finished(FEED), summary: "x" })!, false);
});

test("the countdown: the time to the hard deadline, one step per second, never below 0; the steady sentence never changes", () => {
  const c = running();
  const steady = t("en", "popup.run.running", { max: 15 });
  assert.equal(steady, "Contra is checking what is on and near the screen. The result appears here after 15 seconds at the latest.");
  const at: [number, string][] = [[0, "15"], [1, "15"], [999, "15"], [1000, "14"], [7_500, "8"], [14_001, "1"], [15_000, "0"], [20_000, "0"]];
  for (const [ms, s] of at) {
    const v = en(T + ms, c);
    assert.deepEqual(v, { running: true, count: `${s} s left · 3 of 8 checked`, msg: steady }, `${ms} ms`);
  }
  assert.equal(de(T + 3_000, c).count, "Noch 12 s · 3 von 8 geprüft");
  assert.equal(de(T + 3_000, c).msg, "Contra prüft, was auf dem Bildschirm und knapp darunter steht. Das Ergebnis steht spätestens nach 15 Sekunden hier.");
  const reading = running({ total: 0, done: 0, collecting: true });
  assert.equal(en(T, reading).count, "15 s left · reading the page");
  assert.equal(de(T, reading).count, "Noch 15 s · Seite wird gelesen");
  // the sentence names the run's own deadline, never a fixed 15
  assert.match(en(T, running({ deadlineAt: T + 20_000 })).msg, /after 20 seconds/);
  assert.equal(en(T, running({ done: 9 })).count, "15 s left · 8 of 8 checked", "never more done than total");
});

test("the result in English and German: a feed, a single post page, the variants", () => {
  // (a) a feed
  assert.deepEqual(en(T + 9_000, finished(FEED)), {
    running: false,
    count: "",
    msg: "Checked now: 8 · with signals: 3\nMost frequent: Fear framing (2) · Urgency (2) · Us vs. them (1)\nDetails: at the Contra mark under each post.",
  });
  const n = (k: "fear_framing" | "urgency_language" | "us_vs_them") => techniqueLabel(k, "de");
  assert.equal(de(T, finished(FEED)).msg,
    `Jetzt geprüft: 8 · mit Signalen: 3\nAm häufigsten: ${n("fear_framing")} (2) · ${n("urgency_language")} (2) · ${n("us_vs_them")} (1)\nDetails: am Contra-Zeichen unter jedem Post.`);
  assert.match(de(T, finished(FEED)).msg, /^Jetzt geprüft: 8 · mit Signalen: 3\nAm häufigsten: Angst-Framing \(2\) · /);
  // (b) a single post page: the main item first, then the page, then what is open, then where to read the details
  assert.equal(en(T, finished(POST)).msg, [
    "This post: techniques overall high · Fear framing, Us vs. them, Unsupported factual claim",
    "Checkable claims: 2. A fact-check starts only on your click, on the page.",
    "Checked now: 7 · with signals: 3",
    "Most frequent: Fear framing (2) · Urgency (2) · Us vs. them (1)",
    "Not finished: 1. A result that still arrives appears on the page.",
    "A video is still being listened to. What is said in it is added on the page.",
    "Details: at the Contra mark under each post.",
  ].join("\n"));
  assert.equal(de(T, finished(POST)).msg, [
    "Dieser Post: Techniken insgesamt hoch · Angst-Framing, Wir gegen die, Behauptung ohne Quelle",
    "Prüfbare Behauptungen: 2. Ein Faktencheck startet erst mit deinem Klick auf der Seite.",
    "Jetzt geprüft: 7 · mit Signalen: 3",
    "Am häufigsten: Angst-Framing (2) · Zeitdruck (2) · Wir gegen die (1)",
    "Nicht fertig: 1. Was noch fertig wird, erscheint auf der Seite.",
    "Ein Video wird noch gehört. Was darin gesagt wird, kommt auf der Seite dazu.",
    "Details: am Contra-Zeichen unter jedem Post.",
  ].join("\n"));
  // (c) fact-check switched off: no claims line
  assert.doesNotMatch(en(T, finished(POST), "strip", false).msg, /Checkable claims/);
  // (d) the main line's variants
  const main = (m: PageCheckSummary["main"]) => en(T, finished({ ...FEED, main: m })).msg.split("\n")[0];
  assert.equal(main({ kind: "post", finished: true, level: "low", techniques: [], claims: 0 }), "This post: no strong signals.");
  assert.equal(main({ kind: "post", finished: true, level: "none", techniques: [], claims: 0, insufficient: true }), "This post: not enough text to assess.");
  assert.equal(main({ kind: "post", finished: false }), "This post: not finished yet.");
  assert.equal(main({ kind: "post", finished: false, failed: true }), "This post: could not be checked.");
  assert.equal(main({ kind: "post", finished: true, level: "none", techniques: ["fear_framing"], claims: 0 }), "This post: signals for Fear framing");
  assert.equal(en(T, finished({ ...FEED, main: { kind: "post", finished: true, level: "low", techniques: [], claims: 3 } })).msg.split("\n")[1], "Checkable claims: 3. A fact-check starts only on your click, on the page.");
  assert.doesNotMatch(en(T, finished({ ...FEED, main: { kind: "post", finished: false, claims: 3 } })).msg, /Checkable claims/, "no result, no claims line");
  // (e) an article alone in the default strip: only its own line and where the details are. An article has no mark under it:
  // the pill at the top right carries its result (topPill not stored = on)
  const art = finished({ checked: 1, withSignals: 1, unfinished: 0, top: [{ key: "fear_framing", n: 1 }], main: { kind: "article", finished: true, level: "medium", techniques: ["fear_framing"], claims: 0 } }, { total: 1, done: 1 });
  assert.equal(en(T, art).msg, "This article: techniques overall medium · Fear framing\nDetails: click Contra at the top right of the page.");
  assert.equal(de(T, art).msg, "Dieser Artikel: Techniken insgesamt mittel · Angst-Framing\nDetails: oben rechts auf der Seite auf Contra drücken.");
  assert.equal(en(T, art, "strip", true, true).msg, en(T, art).msg, "topPill true says the same as not stored");
  // (e2) the same with the pill switched off: the article gets the card, as before
  assert.equal(en(T, art, "strip", true, false).msg, "This article: techniques overall medium · Fear framing\nDetails: in the Contra card on the page.");
  assert.equal(de(T, art, "strip", false).msg, "Dieser Artikel: Techniken insgesamt mittel · Angst-Framing\nDetails: in der Contra-Karte auf der Seite.");
  // the switch only matters for a whole page: a feed in the strip keeps the marks under each post, pill on or off
  assert.match(en(T, finished(FEED), "strip", true, false).msg, /\nDetails: at the Contra mark under each post\.$/);
  // (f) every layout but the strip: the card
  for (const layout of ["hud", "buddy", "focus"] as const) assert.match(en(T, finished(FEED), layout).msg, /\nDetails: in the Contra card on the page\.$/, layout);
  // …also for an article: the pill only exists under "Under each post"
  for (const layout of ["hud", "buddy", "focus"] as const) assert.match(en(T, art, layout).msg, /\nDetails: in the Contra card on the page\.$/, `article, ${layout}`);
  // (g) nothing found
  assert.equal(en(T, finished({ checked: 0, withSignals: 0, unfinished: 0, top: [] }, { total: 0, done: 0 })).msg, "Contra found nothing to check on or near the screen.");
  assert.equal(de(T, finished({ checked: 0, withSignals: 0, unfinished: 0, top: [] }, { total: 0, done: 0 })).msg, "Contra hat auf dem Bildschirm und knapp darunter nichts zum Prüfen gefunden.");
  // (h) nothing checked in time: no details line; failed and still running are told apart
  assert.equal(en(T, finished({ checked: 0, withSignals: 0, unfinished: 2, failed: 1, top: [] }, { total: 3, done: 1 })).msg,
    "Checked now: 0 · with signals: 0\nNot finished: 2. A result that still arrives appears on the page.\nNot checked: 1 (no answer from the analysis, or no longer on the page).");
  // (i) an unknown key (added to contracts later) is skipped, nothing throws
  const odd = finished({ ...FEED, top: [{ key: "new_thing" as never, n: 4 }, { key: "fear_framing", n: 2 }], main: { kind: "post", finished: true, level: "high", techniques: ["new_thing" as never, "us_vs_them"], claims: 0 } });
  assert.equal(en(T, odd).msg.split("\n")[0], "This post: techniques overall high · Us vs. them");
  assert.match(en(T, odd).msg, /\nMost frequent: Fear framing \(2\)\n/);
  // a finished run without a summary (cannot happen, but): nothing
  assert.deepEqual(en(T, { ...finished(FEED), summary: undefined }), { running: false, count: "", msg: "" });
});

test("wording: every popup.run text in every language describes techniques, never opinions; no percentage, no old product name", () => {
  const keys = Object.keys(DICTS.en).filter((k) => k.startsWith("popup.run."));
  assert.ok(keys.length >= 20, `${keys.length} keys`);
  for (const lang of LANGS) {
    for (const k of keys) {
      const s = DICTS[lang][k as keyof typeof DICTS.en];
      assert.ok(s.trim(), `${lang}: ${k}`);
      assert.doesNotMatch(s, /%/, `${lang}: ${k}`);
      assert.doesNotMatch(s, /Fedo/, `${lang}: ${k}`);
      assert.doesNotMatch(s, /\bfake\b|\breal\b|\becht|lügt|liar|manipul|propaganda|\blies?\b/i, `${lang}: ${k}`);
    }
  }
});

test("markup: the ticking line sits right above the result, is never announced; the result is a polite status", () => {
  const { document } = parseHTML(readFileSync("ui/popup/popup.html", "utf8"));
  const main = document.getElementById("viewMain")!;
  assert.equal(document.querySelectorAll("#checkCount").length, 1);
  const count = main.querySelector("#checkCount")!, msg = main.querySelector("#checkMsg")!;
  assert.ok(count && msg, "both in the main view");
  assert.equal(count.nextElementSibling, msg);
  assert.equal(count.previousElementSibling, main.querySelector("#checkPage"));
  assert.equal(count.getAttribute("aria-live"), "off");
  assert.equal(count.hasAttribute("role"), false);
  assert.equal(msg.getAttribute("role"), "status");
  assert.equal(msg.getAttribute("aria-live"), "polite");
  assert.deepEqual([...main.querySelectorAll("button.btn")].map((b) => b.id), ["checkPage", "toolLink", "toolPicture", "open"]);
});

// ── part 2: the real popup ──────────────────────────────────────────────────────────────────
/** Every text written into an element, in order (the status region must not be rewritten for nothing). */
function spyText(el: Element, log: string[]) {
  let proto: object | null = Object.getPrototypeOf(el);
  let d: PropertyDescriptor | undefined;
  while (proto && !(d = Object.getOwnPropertyDescriptor(proto, "textContent"))) proto = Object.getPrototypeOf(proto);
  Object.defineProperty(el, "textContent", {
    configurable: true,
    get() { return d!.get!.call(this); },
    set(v: string) { log.push(v); d!.set!.call(this, v); },
  });
}

test("popup: a reopened popup shows the running countdown, it ticks without the tab, ends early with the result, in German too; the click, an older content script, failures", async () => {
  const { document, window } = installDom(readFileSync("ui/popup/popup.html", "utf8").replace(/\sdata-i18n(-[a-z]+)?="[^"]*"/g, ""));
  const g = globalThis as Record<string, unknown>;
  const before = { chrome: g.chrome, navigator: Object.getOwnPropertyDescriptor(g, "navigator"), setInterval: g.setInterval, now: Date.now };
  const { debug, error } = console;
  console.debug = console.error = () => {};
  let clock = T + 4_000;
  Date.now = () => clock;
  const ticks: (() => void)[] = [];
  g.setInterval = ((fn: () => void, ms: number) => { assert.equal(ms, 1000); ticks.push(fn); return 1; }) as unknown as typeof setInterval;
  const page = { platform: "x", analysed: 36, withSignals: 22, pending: 0 };
  let tabAnswer: () => unknown = () => ({ ...page, check: running() });
  let bgAnswer: () => unknown = () => ({ injected: true });
  const asked: unknown[] = [];
  let checks = 0;
  const stored: Record<string, unknown> = {};
  const settings: Record<string, unknown> = { enabled: true, minScore: 0.5, mode: "cloud" };
  /** the popup's storage listeners: a write made elsewhere (another window's popup) reaches them through `changedElsewhere` */
  const onChanged: ((changes: Record<string, { newValue?: unknown }>, area: string) => void)[] = [];
  const changedElsewhere = (key: string, value: unknown) => { stored[key] = value; for (const fn of onChanged) fn({ [key]: { newValue: value } }, "local"); };
  g.chrome = {
    storage: {
      local: {
        get: async (key?: string | string[]) => Object.fromEntries((typeof key === "string" ? [key] : Array.isArray(key) ? key : []).filter((k) => k in stored).map((k) => [k, stored[k]])),
        set: async (v: Record<string, unknown>) => void Object.assign(stored, v),
      },
      onChanged: { addListener(fn: (typeof onChanged)[number]) { onChanged.push(fn); }, removeListener() {} },
    },
    runtime: {
      getURL: (p: string) => `ext://contra/${p}`,
      sendMessage: async (req: { type: string; settings?: Record<string, unknown> }) => {
        if (req.type === "fedo/setSettings") Object.assign(settings, req.settings);
        if (req.type === "fedo/getSettings" || req.type === "fedo/setSettings") return { ok: true, data: { ...settings } };
        if (req.type === "fedo/analyzeActiveTab") { checks++; return { ok: true, data: bgAnswer() }; }
        return { ok: false, error: "not in this test" };
      },
    },
    tabs: {
      query: async () => [{ id: 7 }],
      sendMessage: async (id: number, req: unknown) => { asked.push([id, req]); return tabAnswer(); },
      create() {},
    },
  };
  Object.defineProperty(g, "navigator", { value: { language: "en-US" }, configurable: true });
  const settle = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0)); };
  const $ = (id: string) => document.getElementById(id) as HTMLElement;
  const fire = (el: { dispatchEvent(ev: Event): boolean }, type: string) => el.dispatchEvent(new window.Event(type, { bubbles: true }));
  Object.defineProperty($("lang"), "value", { value: "auto", writable: true });
  const btn = () => $("checkPage") as HTMLButtonElement;
  const steady = DICTS.en["popup.run.running"].replace("{max}", "15");
  try {
    // ── reopened while a run goes: no click, the countdown from the tab's start time ──
    await import("../popup/popup");
    await settle();
    assert.equal(ticks.length, 1, "ONE interval, 1000 ms");
    assert.equal($("checkCount").textContent, "11 s left · 3 of 8 checked");
    assert.equal($("checkMsg").textContent, steady);
    assert.equal(btn().disabled, true, "no second run while one goes");
    assert.equal($("pageLine").textContent, "This page: 36 analyzed · 22 with signals");
    assert.equal(checks, 0, "nothing was clicked");

    // ── the tick: the countdown moves from the popup's own clock, also while the tab has not answered yet ──
    const msgWrites: string[] = [], countWrites: string[] = [];
    spyText($("checkMsg"), msgWrites);
    spyText($("checkCount"), countWrites);
    let release: (v: unknown) => void = () => {};
    tabAnswer = () => new Promise((r) => (release = r));
    clock = T + 5_000;
    ticks[0]!();
    assert.equal($("checkCount").textContent, "10 s left · 3 of 8 checked", "at once, before the tab answered");
    await settle(); // the ask is on its way and hangs
    assert.equal($("checkCount").textContent, "10 s left · 3 of 8 checked");
    release({ ...page, check: running({ done: 5 }) });
    await settle();
    assert.equal($("checkCount").textContent, "10 s left · 5 of 8 checked");
    assert.equal(msgWrites.length, 0, "the steady sentence is not written again (a screen reader hears it once)");

    // ── the early end: the result replaces the countdown at the next answer ──
    clock = T + 6_000;
    tabAnswer = () => ({ ...page, check: finished(POST, { done: 7 }) });
    ticks[0]!();
    await settle();
    const resultEn = en(clock, finished(POST)).msg;
    assert.equal($("checkCount").textContent, "");
    assert.equal($("checkMsg").textContent, resultEn);
    assert.match(resultEn, /^This post: techniques overall high · Fear framing, Us vs\. them, Unsupported factual claim\n/);
    assert.equal(btn().disabled, false);
    assert.equal($("checkMsg").classList.contains("result"), true);
    assert.equal(msgWrites.length, 1, "the result is written once");
    clock = T + 30_000;
    ticks[0]!();
    await settle();
    assert.equal($("checkMsg").textContent, resultEn, "reopened later: the same result");
    assert.equal(msgWrites.length, 1);

    // ── German ──
    ($("lang") as HTMLSelectElement).value = "de";
    fire($("lang"), "change");
    await settle();
    assert.equal($("checkMsg").textContent, de(clock, finished(POST)).msg);
    assert.match($("checkMsg").textContent!, /^Dieser Post: Techniken insgesamt hoch · Angst-Framing, Wir gegen die, Behauptung ohne Quelle\nPrüfbare Behauptungen: 2\./);
    assert.equal($("checkCount").textContent, "");
    ($("lang") as HTMLSelectElement).value = "en";
    fire($("lang"), "change");
    await settle();
    assert.equal($("checkMsg").textContent, resultEn);

    // ── the click: the old result is never shown again as the new answer; the new run's countdown comes without a tick ──
    clock = T + 60_000;
    let releaseTab: (v: unknown) => void = () => {};
    tabAnswer = () => new Promise((r) => (releaseTab = r));
    const writesBefore = msgWrites.length;
    const askedBefore = asked.length;
    fire(btn(), "click");
    await settle();
    assert.equal(checks, 1);
    assert.equal($("checkMsg").textContent, DICTS.en["popup.checking"], "until the tab answers: 'Starting…', not the old result");
    assert.ok(!msgWrites.slice(writesBefore).includes(resultEn), "the old result was not written in between");
    assert.ok(asked.length > askedBefore, "the tab is asked right after the click");
    releaseTab({ ...page, check: running({ startedAt: clock, deadlineAt: clock + 15_000, total: 5, done: 0 }) });
    await settle();
    assert.equal($("checkCount").textContent, "15 s left · 0 of 5 checked", "without waiting for a tick");
    assert.equal($("checkMsg").textContent, steady);
    assert.equal(btn().disabled, true);
    // a screen reader hears two sentences before the result: "Starting…" and the run's own sentence, nothing in between
    assert.deepEqual(msgWrites.slice(writesBefore), [DICTS.en["popup.checking"], steady]);

    // ── the run is gone after it was shown (the reader moved on inside X with the popup open): nothing under the button ──
    tabAnswer = () => ({ ...page });
    ticks[0]!();
    await settle();
    assert.equal($("checkMsg").textContent, "", "never 'Contra is reading this page.' for a run that was there and is gone");
    assert.equal($("checkCount").textContent, "");
    assert.equal(btn().disabled, false);

    // ── an older content script in the tab (it never reports a run): the old sentence stands, nothing ticks ──
    fire(btn(), "click");
    await settle();
    assert.equal($("checkMsg").textContent, "Contra is reading this page.");
    assert.equal($("checkCount").textContent, "");
    assert.equal(btn().disabled, false);

    // ── Local mode: the run is finished at the click; the result comes at once, no countdown at any moment ──
    const countBefore = countWrites.length;
    tabAnswer = () => ({ ...page, check: finished(FEED, { startedAt: clock + 1, deadlineAt: clock + 15_001 }) });
    fire(btn(), "click");
    await settle();
    assert.equal($("checkMsg").textContent, en(clock, finished(FEED)).msg);
    assert.ok(countWrites.slice(countBefore).every((s) => s === ""), "no countdown line");

    // ── a click whose run failed to begin (the tab still reports the last result): that result shows again, never 'reading' for good ──
    fire(btn(), "click");
    await settle();
    assert.equal(checks, 4);
    assert.equal($("checkMsg").textContent, en(clock, finished(FEED)).msg, "the page's last result, at the tab's first answer");
    clock += 5_000;
    ticks[0]!();
    await settle();
    assert.equal($("checkMsg").textContent, en(clock, finished(FEED)).msg);
    assert.equal(btn().disabled, false);

    // ── a click that could not start: the reason wins over the result the tab still reports, until the next click ──
    bgAnswer = () => ({ injected: false, reason: "This is a browser page.", code: "no-page" });
    fire(btn(), "click");
    await settle();
    assert.equal($("checkMsg").textContent, "Could not check this page: this is a browser or extension page");
    assert.equal($("checkCount").textContent, "");
    ticks[0]!();
    await settle();
    assert.equal($("checkMsg").textContent, "Could not check this page: this is a browser or extension page");

    // ── page checks switched off in the settings: said at once, the background is not asked ──
    const webPages = document.querySelector('input[data-feature="webPages"]') as unknown as HTMLInputElement;
    webPages.checked = false;
    fire(webPages, "change");
    await settle();
    const n = checks;
    fire(btn(), "click");
    await settle();
    assert.equal($("checkMsg").textContent, "Switch on page checks first.");
    assert.equal(checks, n);

    // ── the tab stopped answering (the page was left or reloaded): no run and no start sentence under the button ──
    webPages.checked = true;
    fire(webPages, "change");
    await settle();
    bgAnswer = () => ({ injected: true });
    tabAnswer = () => ({ ...page });
    fire(btn(), "click");
    await settle();
    assert.equal($("checkMsg").textContent, "Contra is reading this page.");
    tabAnswer = () => { throw new Error("Receiving end does not exist."); };
    ticks[0]!();
    await settle();
    assert.equal($("pageLine").textContent, DICTS.en["popup.page.none"]);
    assert.equal($("checkMsg").textContent, "");
    assert.equal($("checkCount").textContent, "");

    // ── Contra at the top right (2026-12-09): an article's details line names the pill; its switch is saved and changes that line ──
    const pill = $("topPill") as HTMLInputElement;
    const prefsNow = () => stored["fedo.ui.prefs"] as Record<string, unknown>;
    const layoutRadio = (v: string) => document.querySelector(`input[name="layout"][value="${v}"]`) as unknown as HTMLInputElement;
    assert.equal(pill.checked, true, "not stored = on");
    assert.equal(pill.disabled, false, "the default layout is the strip");
    const ARTICLE: PageCheckSummary = { checked: 1, withSignals: 1, unfinished: 0, top: [{ key: "fear_framing", n: 1 }], main: { kind: "article", finished: true, level: "medium", techniques: ["fear_framing"], claims: 0 } };
    const firstLine = "This article: techniques overall medium · Fear framing";
    tabAnswer = () => ({ ...page, check: finished(ARTICLE, { total: 1, done: 1 }) });
    ticks[0]!();
    await settle();
    assert.equal($("checkMsg").textContent, `${firstLine}\nDetails: click Contra at the top right of the page.`);
    pill.checked = false;
    fire(pill, "change");
    await settle();
    assert.equal(prefsNow().topPill, false, "saved as a ui preference");
    assert.equal(pill.checked, false);
    assert.equal($("checkMsg").textContent, `${firstLine}\nDetails: in the Contra card on the page.`, "pill off: the article gets the card");
    pill.checked = true;
    fire(pill, "change");
    await settle();
    assert.equal(prefsNow().topPill, true);
    assert.equal($("checkMsg").textContent, `${firstLine}\nDetails: click Contra at the top right of the page.`);
    // Buddy: the switch is greyed out (the pill only exists under "Under each post") and keeps its value; the card holds the details
    layoutRadio("buddy").checked = true;
    fire(layoutRadio("buddy"), "change");
    await settle();
    assert.equal(prefsNow().layout, "buddy");
    assert.deepEqual([pill.disabled, pill.checked], [true, true]);
    // the label greys with the switch, and the hint beside it (also the switch's description) says why
    assert.equal($("topPillLine").classList.contains("needs-strip"), true, "label greyed");
    assert.equal(pill.getAttribute("aria-describedby"), "topPillHint");
    assert.equal($("topPillHint").textContent, DICTS.en["popup.topPillHint"]);
    assert.ok($("topPillHint").textContent!.includes(DICTS.en["popup.layout.strip"]), "it names the layout the switch needs");
    assert.ok(DICTS.de["popup.topPillHint"].includes(DICTS.de["popup.layout.strip"]), "in German too");
    assert.equal($("checkMsg").textContent, `${firstLine}\nDetails: in the Contra card on the page.`);
    layoutRadio("strip").checked = true;
    fire(layoutRadio("strip"), "change");
    await settle();
    assert.deepEqual([pill.disabled, pill.checked], [false, true]);
    assert.equal($("topPillLine").classList.contains("needs-strip"), false, "label back to normal");
    // an old saved "Top right" (layout "hud"): read as the strip with the card pinned; the strip radio is the checked one, and the
    // next save (here: the appearance) writes the new form back
    stored["fedo.ui.prefs"] = { ...prefsNow(), layout: "hud", topPinned: undefined };
    const dark = document.querySelector('input[name="theme"][value="dark"]') as unknown as HTMLInputElement;
    dark.checked = true;
    fire(dark, "change");
    await settle();
    assert.deepEqual(["strip", "buddy", "focus"].map((v) => layoutRadio(v).checked), [true, false, false]);
    assert.equal(document.querySelector('input[name="layout"][value="hud"]'), null, "no 'Top right' radio any more");
    assert.deepEqual([prefsNow().layout, prefsNow().topPinned, prefsNow().theme], ["strip", true, "dark"]);
    assert.equal(pill.disabled, false);
    assert.equal($("checkMsg").textContent, `${firstLine}\nDetails: click Contra at the top right of the page.`);
    // changed elsewhere while this popup is open (another window's popup): the switch and the article's details line follow
    assert.ok(onChanged.length > 0, "the popup listens to storage");
    changedElsewhere("fedo.ui.prefs", { ...prefsNow(), topPill: false });
    await settle();
    assert.equal(pill.checked, false, "the switch follows");
    assert.equal($("checkMsg").textContent, `${firstLine}\nDetails: in the Contra card on the page.`, "and the details line");
    changedElsewhere("fedo.ui.prefs", { ...prefsNow(), topPill: true, layout: "focus" });
    await settle();
    assert.deepEqual([pill.disabled, pill.checked], [true, true], "another layout greys the switch, its value kept");
    assert.equal($("topPillLine").classList.contains("needs-strip"), true);
    assert.equal(layoutRadio("focus").checked, true);
    assert.equal($("checkMsg").textContent, `${firstLine}\nDetails: in the Contra card on the page.`);
    changedElsewhere("fedo.ui.prefs", { ...prefsNow(), layout: "strip" });
    await settle();
    assert.deepEqual([pill.disabled, pill.checked], [false, true]);
    assert.equal($("checkMsg").textContent, `${firstLine}\nDetails: click Contra at the top right of the page.`);
  } finally {
    console.debug = debug;
    console.error = error;
    Date.now = before.now;
    g.chrome = before.chrome;
    g.setInterval = before.setInterval;
    if (before.navigator) Object.defineProperty(g, "navigator", before.navigator);
  }
});
