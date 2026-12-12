/**
 * v0.3 pure helpers: when the buddy speaks and what it says, fact-check labels and safe links, AI-media labels,
 * i18n, and the proof that "hud" / "strip" still render byte-for-byte as before.
 *   node --import tsx --test ui/test/*.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FIXTURE_RESULTS, type AnalysisResult, type FactCheckResult, type MediaVerdict } from "@contracts";
import { announceDelay, buddyMessage, shouldSpeak, topClaim } from "../buddy-logic";
import { confidenceLine, factCheckCardHtml, fallbackResult, runCheck, safeSources, secondsLeft, statusLine, verdictLabel } from "../factcheck-card";
import { bannerVerdicts, mediaKind, mediaLabel, pillDetail } from "../media-banner";
import { langOf, pctL, t, techniqueSentence, topicLabel } from "../i18n";
import { renderSnapshots } from "./overlay-snapshot";

const ON = { factCheck: true, mediaCheck: true };
const OFF = { factCheck: false, mediaCheck: false };
const quiet: AnalysisResult = { itemId: "x:1", source: "local", latencyMs: 1, overall: { level: "low", score: 0.2 }, signals: [{ key: "fear_framing", score: 0.3 }, { key: "political_content", score: 0.9 }] };
const media = (label: MediaVerdict["label"], aiScore: number, mediaIndex = 0, provider: MediaVerdict["provider"] = "detector"): MediaVerdict => ({ mediaIndex, type: "image", aiScore, label, provider });
const fcr = (p: Partial<FactCheckResult>): FactCheckResult => ({ claim: "c", verdict: "supported", confidence: 0.82, summary: "s", sources: [], checkedAt: 0, latencyMs: 1, status: "web", ...p });

test("buddy: quiet below the threshold, a topic alone never makes it speak", () => {
  assert.equal(shouldSpeak(quiet, { minScore: 0.5, features: ON }), undefined);
  assert.equal(buddyMessage(quiet, { minScore: 0.5, features: ON }, "en"), undefined);
  // the same technique speaks once the reader lowers the threshold
  assert.equal(shouldSpeak(quiet, { minScore: 0.3, features: ON }), "technique");
});

test("buddy: speaks for a technique ≥ minScore, the strongest one, in the reader's language", () => {
  const r = FIXTURE_RESULTS.find((x) => x.itemId === "x:1001")!;
  assert.equal(buddyMessage(r, { minScore: 0.5, features: ON }, "en")!.text, "This post uses fear framing · 91%");
  assert.equal(buddyMessage(r, { minScore: 0.5, features: ON }, "de")!.text, "Hier wird mit Angst gearbeitet · 91 %");
});

test("buddy: overall medium/high speaks even without a single loud technique", () => {
  const r = { ...quiet, overall: { level: "medium" as const, score: 0.55 } };
  assert.equal(shouldSpeak(r, { minScore: 0.5, features: OFF }), "level");
  assert.equal(buddyMessage(r, { minScore: 0.5, features: OFF }, "de")!.text, "Mehrere Techniken zusammen · mittel");
});

// rewritten in round 2: the buddy speaks about a picture exactly when a badge would show (fact, said, or an estimate with the
// reader's switch and two looks). Was: every estimate spoke.
test("buddy: AI media speaks only with the AI banner switched on, and only for what gets a badge", () => {
  const fact = { ...quiet, media: [media("likely_ai", 1, 0, "platform-label")] };
  assert.equal(shouldSpeak(fact, { minScore: 0.5, features: ON }), "media");
  assert.equal(shouldSpeak(fact, { minScore: 0.5, features: OFF }), undefined);
  assert.equal(buddyMessage(fact, { minScore: 0.5, features: ON }, "en")!.text, "The platform labels this picture as AI");
  // someone says so: the sentence names who
  const said = { ...quiet, media: [{ ...media("unknown", 0, 0, "vision"), said: { by: "author" as const, quote: "#AIart" } }] };
  assert.equal(shouldSpeak(said, { minScore: 0.5, features: ON }), "media");
  assert.equal(buddyMessage(said, { minScore: 0.5, features: ON }, "en")!.text, "This picture is stated to be AI-made · source: the post itself");
  assert.equal(buddyMessage(said, { minScore: 0.5, features: ON }, "de")!.text, `Dieses Bild ist als KI-erzeugt angegeben · Quelle: ${t("de", "media.by.author")}`);
  // one look of a model: quiet, with or without the switch
  const one = { ...quiet, media: [media("possible_ai", 0.64)] };
  assert.equal(shouldSpeak(one, { minScore: 0.5, features: ON }), undefined);
  assert.equal(shouldSpeak(one, { minScore: 0.5, features: ON, estimateBadge: true }), undefined);
  // two looks: only with the reader's experimental switch
  const two = { ...quiet, media: [{ ...media("possible_ai", 0.64), looks: 2 as const, second: "vision" as const }] };
  assert.equal(shouldSpeak(two, { minScore: 0.5, features: ON }), undefined);
  assert.equal(shouldSpeak(two, { minScore: 0.5, features: ON, estimateBadge: true }), "media");
  assert.equal(buddyMessage(two, { minScore: 0.5, features: ON, estimateBadge: true }, "en")!.text, "This picture may show signs of AI · an estimate");
  assert.equal(shouldSpeak({ ...two, itemId: "web:a1" }, { minScore: 0.5, features: ON, estimateBadge: true }), undefined, "never an estimate badge on a news page");
  assert.equal(shouldSpeak({ ...quiet, media: [media("no_signs", 0.1)] }, { minScore: 0.5, features: ON }), undefined);
  // the picture estimate as a technique (synthetic_media) is no wording technique: it does not make the buddy speak either
  assert.equal(shouldSpeak({ ...quiet, signals: [{ key: "synthetic_media", score: 0.9 }] }, { minScore: 0.5, features: ON }), undefined);
  // the mass-content pattern is worded without the word AI and without a percentage
  assert.equal(buddyMessage({ ...quiet, signals: [{ key: "possible_ai_slop", score: 0.9 }] }, { minScore: 0.5, features: ON }, "en")!.text, "This post follows a mass-content pattern · match");
  assert.equal(buddyMessage({ ...quiet, signals: [{ key: "possible_ai_slop", score: 0.9 }] }, { minScore: 0.5, features: ON }, "de")!.text, "Dieser Post folgt einem Massenware-Muster · Treffer");
});

test("buddy: a claim alone never makes it speak; when it speaks for something else, the claim is offered (fact-checks on)", () => {
  const claims = [{ id: "x:1#0", text: "Crime is up 300%", score: 0.6 }, { id: "x:1#1", text: "  ", score: 0.99 }];
  const r = { ...quiet, claims };
  // most news posts carry a checkable claim: a bubble for each of them would be constant chatter
  assert.equal(shouldSpeak(r, { minScore: 0.5, features: ON }), undefined);
  assert.equal(buddyMessage(r, { minScore: 0.5, features: ON }, "en"), undefined);
  assert.equal(shouldSpeak(r, { minScore: 0.5, features: OFF }), undefined);
  assert.equal(topClaim(r)!.text, "Crime is up 300%"); // empty text is not a claim
  const loud = { ...r, signals: [{ key: "us_vs_them" as const, score: 0.8 }] };
  assert.equal(shouldSpeak(loud, { minScore: 0.5, features: ON }), "technique");
  assert.equal(buddyMessage(loud, { minScore: 0.5, features: ON }, "en")!.claim!.text, "Crime is up 300%", "“Check claim” stays in the bubble");
  assert.equal(buddyMessage(loud, { minScore: 0.5, features: OFF }, "en")!.claim, undefined);
  // a level or a picture badge speaks too, and offers the claim the same way
  const level = { ...r, overall: { level: "medium" as const, score: 0.55 } };
  assert.deepEqual([buddyMessage(level, { minScore: 0.5, features: ON }, "en")!.reason, buddyMessage(level, { minScore: 0.5, features: ON }, "en")!.claim!.text], ["level", "Crime is up 300%"]);
});

test("buddy: screen-reader announcements at most once per 5 s", () => {
  assert.equal(announceDelay(undefined, 1000), 0);
  assert.equal(announceDelay(1000, 3000), 3000);
  assert.equal(announceDelay(1000, 7000), 0);
});

test("fact-check: verdict labels in both languages, never a word about people", () => {
  assert.deepEqual((["supported", "unsupported", "disputed", "unverifiable"] as const).map((v) => verdictLabel(v, "en")), ["Supported by sources", "Not supported by sources", "Disputed", "Not checkable"]);
  assert.deepEqual((["supported", "unsupported", "disputed", "unverifiable"] as const).map((v) => verdictLabel(v, "de")), ["Von Quellen gestützt", "Von Quellen nicht gestützt", "Umstritten", "Nicht prüfbar"]);
});

test("fact-check: confidence is marked uncalibrated unless calibrated === true, and only shown for a real web check", () => {
  assert.equal(confidenceLine(fcr({}), "en"), "How sure the AI is: 82% (a rough estimate)");
  assert.equal(confidenceLine(fcr({ calibrated: true }), "en"), "How sure the AI is: 82%");
  assert.equal(confidenceLine(fcr({ calibrated: true }), "de"), "So sicher ist sich die KI: 82 %");
  assert.equal(confidenceLine(fcr({ status: "timeout", verdict: "unverifiable" }), "en"), undefined);
  assert.equal(statusLine(fcr({ status: "offline" }), "en"), "Not checked: local mode or no web search set up.");
  assert.equal(statusLine(fcr({ status: "timeout" }), "de"), "Keine Antwort innerhalb von 15 s.");
  assert.equal(statusLine(fcr({}), "en"), undefined);
});

test("fact-check: only http(s) sources, at most three, with publisher or host", () => {
  const src = safeSources([
    { title: "A", url: "javascript:alert(1)" },
    { title: "B", url: "https://www.example.org/a", publisher: "" },
    { title: "", url: "http://news.example.com/x", publisher: "Example News" },
    { title: "D", url: "data:text/html,hi" },
    { title: "E", url: "https://e.example/" },
    { title: "F", url: "https://f.example/" },
  ]);
  assert.deepEqual(src.map((s) => [s.title, s.host]), [["B", "example.org"], ["Example News", "Example News"], ["E", "e.example"]]);
  const html = factCheckCardHtml("k", "claim", { status: "done", result: fcr({ sources: [{ title: "<b>x</b>", url: "https://x.example/\"onmouseover=\"" }] }) }, "en", { showClaim: true });
  assert.match(html, /target="_blank" rel="noopener noreferrer"/);
  assert.ok(!html.includes("<b>x</b>") && !html.includes('"onmouseover="'), "titles and urls are escaped");
});

test("fact-check: pending card shows a 15 s countdown; local mode explains instead of failing", () => {
  assert.equal(secondsLeft(0, 0), 15);
  assert.equal(secondsLeft(0, 14_100), 1);
  assert.equal(secondsLeft(0, 20_000), 0);
  assert.match(factCheckCardHtml("k", "c", { status: "pending", startedAt: 0 }, "en", { showClaim: false, now: 3_000 }), /data-fc-deadline="15000">12 s left</);
  assert.match(factCheckCardHtml("k", "c", { status: "needs-cloud" }, "de", { showClaim: false }), /nur im Cloud-Modus/);
});

test("fact-check: the call never rejects; a throw or a missing answer becomes an honest state", async () => {
  assert.equal((await runCheck(async () => { throw new Error("net"); }, { claim: "c" })).status, "error");
  assert.equal((await runCheck(undefined, { claim: "c" })).status, "error");
  const slow = await runCheck(() => new Promise(() => {}), { claim: "c" }, 20);
  assert.deepEqual([slow.status, slow.verdict], ["timeout", "unverifiable"]);
  assert.equal((await runCheck(async () => fcr({ verdict: "disputed" }), { claim: "c" })).verdict, "disputed");
  assert.equal(fallbackResult("c", "timeout", 0, 15_000).latencyMs, 15_000);
});

// rewritten in round 2 (three tiers; a badge for an estimate only with the reader's switch and two looks; "one look" wording)
test("media: the provider decides fact or estimate, someone's statement is “said”; one badge per picture, the stronger tier wins", () => {
  assert.equal(mediaKind(media("likely_ai", 1, 0, "platform-label")), "fact");
  assert.equal(mediaKind(media("likely_ai", 0.87, 0, "c2pa")), "fact");
  assert.equal(mediaKind(media("likely_ai", 0.91)), "estimate"); // a detector can never state a fact
  assert.equal(mediaKind(media("possible_ai", 0.5, 0, "vision")), "estimate");
  assert.equal(mediaKind({ ...media("unknown", 0, 0, "vision"), said: { by: "community-note", quote: "This image is AI-generated." } }), "said");
  assert.equal(mediaKind(media("no_signs", 0.9)), undefined);
  assert.equal(mediaKind(media("unknown", 0, 0, "vision")), undefined);
  const two = (v: MediaVerdict): MediaVerdict => ({ ...v, looks: 2, second: "vision" });
  const list = [two(media("possible_ai", 0.99, 1)), media("likely_ai", 0.9, 1, "platform-label"), media("unknown", 0, 0), media("possible_ai", 0.5, 0), two(media("possible_ai", 0.6, 0))];
  // by default only the platform's label gets a badge: a model's estimate gets none
  assert.deepEqual(bannerVerdicts(list).map((v) => [v.mediaIndex, v.provider, v.aiScore]), [[1, "platform-label", 0.9]]);
  // the reader's experimental switch: an estimate with TWO looks joins (the single look at index 0 still does not), the fact still wins its picture
  assert.deepEqual(bannerVerdicts(list, { estimateBadge: true, itemId: "x:1" }).map((v) => [v.mediaIndex, v.provider, v.aiScore]), [[0, "detector", 0.6], [1, "platform-label", 0.9]]);
  assert.deepEqual(bannerVerdicts(list, { estimateBadge: true, itemId: "web:a1" }).map((v) => v.mediaIndex), [1], "never an estimate badge on a news page");
  assert.equal(mediaLabel(media("likely_ai", 1, 0, "platform-label"), "de"), "Von der Plattform als KI gekennzeichnet");
  // a verdict without `looks` is ONE look
  assert.equal(mediaLabel(media("possible_ai", 0.6), "en"), t("en", "media.oneLook"));
  assert.equal(mediaLabel(two(media("possible_ai", 0.6, 0, "vision")), "en"), t("en", "media.estimate2same"), "the same model asked twice is not two tools");
  assert.equal(mediaLabel({ ...media("possible_ai", 0.6, 0, "vision"), looks: 2, second: "detector" }, "en"), t("en", "media.estimate2"));
  assert.equal(mediaLabel({ ...media("possible_ai", 0.6, 0, "vision"), looks: 2 }, "en"), t("en", "media.estimate2same"), "an unknown second check: the weaker wording");
  assert.deepEqual(pillDetail({ ...media("likely_ai", 1, 0, "platform-label"), reason: "Labelled as AI-generated by the platform" }, "en"),
    ["Labelled as AI by the platform", "Source: platform label", "The platform's label also covers content that was edited with AI."]);
  assert.deepEqual(pillDetail({ ...media("possible_ai", 0.87, 0, "vision"), reason: "warped hands" }, "en"),
    ["One check saw possible signs of AI · an estimate", "Reason: warped hands", "Source: AI model", "An AI model's estimate, not proof. It can be wrong on real photos."]);
  assert.deepEqual(pillDetail(two({ ...media("possible_ai", 0.87, 0, "vision"), reason: "warped hands" }), "en"),
    [t("en", "media.estimate2same"), "Reason: warped hands", "Source: AI model", "An AI model's estimate, not proof. It can be wrong on real photos."]);
  assert.equal(pillDetail({ ...media("possible_ai", 0.87, 0, "vision"), looks: 2, second: "detector" }, "en")[0], t("en", "media.estimate2"));
  for (const lang of ["en", "de"] as const) for (const key of ["media.oneLook", "media.estimate2", "media.estimate2same"] as const) assert.doesNotMatch(t(lang, key), /\d\s?%/, `${lang} ${key}: never a percentage`);
});

test("i18n: German for de*, English otherwise; every key exists in both languages", () => {
  assert.deepEqual([langOf("de-DE"), langOf("de"), langOf("DE-at"), langOf("en-US"), langOf("dee"), langOf(undefined)], ["de", "de", "de", "en", "en", "en"]);
  assert.equal(pctL(0.78, "de"), "78 %");
  assert.equal(techniqueSentence("fear_framing", 0.78, "en"), "This post uses fear framing · 78%");
  assert.equal(topicLabel("climate", "de"), "Klima & Umwelt");
  assert.equal(t("en", "buddy.checked", { n: 12 }), "✓ 12 checked");
  assert.equal(t("de", "buddy.checked", { n: 12 }), "✓ 12 geprüft");
});

test("mission wording: no new text calls anything fake, a lie or a bot", () => {
  const src = ["ui/i18n/en.ts", "ui/i18n/de.ts", "ui/i18n/index.ts", "contracts/locales.ts", "ai/explain.ts", "ui/factcheck-card.ts", "ui/media-banner.ts", "ui/buddy-logic.ts"].map((f) => readFileSync(f, "utf8")).join("\n");
  const strings = [...src.matchAll(/"([^"\n]*)"/g)].map((m) => m[1]!).filter((s) => /[a-zäöü] [a-zäöü]/i.test(s));
  // letter-aware word boundaries: "ließ" must not match "lie"
  for (const s of strings) assert.ok(!/(?<!\p{L})(fake|lie|lies|liar|lügt|lüge|lügner|bot)(?!\p{L})/iu.test(s), s);
});

test("hud and strip render byte-for-byte as before for the same input (snapshot taken before v0.3)", async () => {
  const before = JSON.parse(readFileSync("ui/test/hud-strip.snapshot.json", "utf8")) as Record<string, string>;
  const now = await renderSnapshots();
  assert.deepEqual(Object.keys(now).sort(), Object.keys(before).sort());
  for (const k of Object.keys(before)) assert.equal(now[k], before[k], k);
});
