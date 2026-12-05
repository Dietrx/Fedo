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

test("buddy: AI media speaks only with the AI banner switched on", () => {
  const r = { ...quiet, media: [media("possible_ai", 0.64)] };
  assert.equal(shouldSpeak(r, { minScore: 0.5, features: ON }), "media");
  assert.equal(shouldSpeak(r, { minScore: 0.5, features: OFF }), undefined);
  assert.equal(buddyMessage(r, { minScore: 0.5, features: ON }, "en")!.text, "This picture shows possible signs of AI · 64%");
  assert.equal(shouldSpeak({ ...quiet, media: [media("no_signs", 0.1)] }, { minScore: 0.5, features: ON }), undefined);
});

test("buddy: a claim speaks only with fact-checks on, and is offered whatever the reason", () => {
  const claims = [{ id: "x:1#0", text: "Crime is up 300%", score: 0.6 }, { id: "x:1#1", text: "  ", score: 0.99 }];
  const r = { ...quiet, claims };
  assert.equal(shouldSpeak(r, { minScore: 0.5, features: ON }), "claim");
  assert.equal(shouldSpeak(r, { minScore: 0.5, features: OFF }), undefined);
  assert.equal(topClaim(r)!.text, "Crime is up 300%"); // empty text is not a claim
  const loud = { ...r, signals: [{ key: "us_vs_them" as const, score: 0.8 }] };
  assert.equal(buddyMessage(loud, { minScore: 0.5, features: ON }, "en")!.claim!.text, "Crime is up 300%");
  assert.equal(buddyMessage(loud, { minScore: 0.5, features: OFF }, "en")!.claim, undefined);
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
  assert.equal(confidenceLine(fcr({}), "en"), "Confidence 82% (not calibrated yet)");
  assert.equal(confidenceLine(fcr({ calibrated: true }), "en"), "Confidence 82%");
  assert.equal(confidenceLine(fcr({ calibrated: true }), "de"), "Sicherheit 82 %");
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

test("media: likely from 0.8 only, possible otherwise, one pill per picture, strongest kept", () => {
  assert.equal(mediaKind(media("likely_ai", 0.91)), "likely");
  assert.equal(mediaKind(media("likely_ai", 0.7)), "possible");
  assert.equal(mediaKind(media("possible_ai", 0.5)), "possible");
  assert.equal(mediaKind(media("no_signs", 0.9)), undefined);
  const vs = bannerVerdicts([media("possible_ai", 0.5, 1), media("likely_ai", 0.9, 1, "platform-label"), media("unknown", 0, 0), media("possible_ai", 0.6, 0)]);
  assert.deepEqual(vs.map((v) => [v.mediaIndex, v.aiScore]), [[0, 0.6], [1, 0.9]]);
  assert.equal(mediaLabel(media("likely_ai", 0.9), "de"), "Wahrscheinlich KI-erzeugt");
  assert.equal(mediaLabel(media("possible_ai", 0.6), "en"), "Possible signs of AI");
  assert.deepEqual(pillDetail({ ...media("likely_ai", 0.87, 0, "c2pa"), reason: "content credentials: generated" }, "en"),
    ["Likely AI-generated · 87%", "Reason: content credentials: generated", "Source: content credentials", "A hint, not proof."]);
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
