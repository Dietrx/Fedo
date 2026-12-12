/** The weak-signal line (ai/weak.ts): one technique just under the display line, only for short posts, only with a quote. */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { AnalysisInput, FeedItem, Signal } from "@contracts";
import { scoreSignals } from "../engine";
import { withEnrichment } from "../enrich";
import { createJevAnalyzer } from "../jev";
import { installFetch, json } from "./fake-fetch";
import { weakSignalOf } from "../weak";

const words = (count: number) => Array.from({ length: count }, (_, i) => `word${"abcdefghij"[i % 10]}`).join(" ");
const post = (text: string, extra: Partial<FeedItem> = {}): AnalysisInput => ({
  kind: "post",
  item: { id: "x:weak", platform: "x", author: { handle: "someone" }, text, hashtags: [], media: [], scrapedAt: 0, ...extra },
});
const TWENTY = words(20);
const weak: Signal = { key: "sensationalism", score: 0.42, evidence: "400 times dumber" };
const quiet: Signal[] = [
  { key: "fear_framing", score: 0.05 },
  { key: "personal_attack", score: 0.2, evidence: undefined },
];

test("fires on a 20-word post with one technique at 0.42 and a quote", () => {
  assert.deepEqual(weakSignalOf(post(TWENTY), [...quiet, weak]), weak);
  assert.deepEqual(weakSignalOf(post(TWENTY, { kind: "post" }), [...quiet, weak]), weak);
});

test("no quote, no weak signal", () => {
  assert.equal(weakSignalOf(post(TWENTY), [...quiet, { key: "sensationalism", score: 0.42 }]), undefined);
  assert.equal(weakSignalOf(post(TWENTY), [...quiet, { key: "sensationalism", score: 0.42, evidence: "  " }]), undefined);
});

test("0.34 is below the band; 0.35 is in it; 0.5 is a shown technique, not a weak one", () => {
  assert.equal(weakSignalOf(post(TWENTY), [{ ...weak, score: 0.34 }]), undefined);
  assert.equal(weakSignalOf(post(TWENTY), [{ ...weak, score: 0.35 }])?.score, 0.35);
  assert.equal(weakSignalOf(post(TWENTY), [{ ...weak, score: 0.5 }]), undefined);
});

test("not when another technique is shown (0.6)", () => {
  assert.equal(weakSignalOf(post(TWENTY), [weak, { key: "fear_framing", score: 0.6, evidence: "before it's too late" }]), undefined);
});

test("only short posts: 60 words is too long, 40 is the last that counts, under 4 words there is nothing to assess", () => {
  assert.equal(weakSignalOf(post(words(60)), [weak]), undefined);
  assert.equal(weakSignalOf(post(words(41)), [weak]), undefined);
  assert.deepEqual(weakSignalOf(post(words(40)), [weak]), weak);
  assert.equal(weakSignalOf(post(words(3)), [weak]), undefined);
});

test("a topic or the picture estimate is never the weak signal, and a strong one does not block it", () => {
  const topic: Signal = { key: "political_content", score: 0.45, evidence: "parliament" };
  const picture: Signal = { key: "synthetic_media", score: 0.45, evidence: "smooth skin" };
  assert.equal(weakSignalOf(post(TWENTY), [topic, picture]), undefined);
  assert.deepEqual(weakSignalOf(post(TWENTY), [{ ...topic, score: 0.9 }, { ...picture, score: 0.9 }, weak]), weak);
});

test("the strongest candidate with a quote wins", () => {
  const stronger: Signal = { key: "anger_framing", score: 0.48, evidence: "how dare they" };
  const unquoted: Signal = { key: "fear_framing", score: 0.49 };
  assert.deepEqual(weakSignalOf(post(TWENTY), [weak, unquoted, stronger]), stronger);
});

test("not for an article, a draft, marked text or a video transcript", () => {
  for (const kind of ["article", "draft", "selection"] as const) assert.equal(weakSignalOf(post(TWENTY, { kind }), [weak]), undefined, kind);
  const video: AnalysisInput = { kind: "transcript", item: post(TWENTY).item, transcript: [{ itemId: "x:weak", text: TWENTY, isFinal: true, t: 1, source: "stt" }] };
  assert.equal(weakSignalOf(video, [weak]), undefined);
});

test("Contra round 2: one stock phrase in a 12-word post is not a weak signal", () => {
  const input = post("This phone is a game-changer for my mother and her tired eyes.");
  const signals = scoreSignals(input);
  const slop = signals.find((s) => s.key === "possible_ai_slop")!;
  // It is in the band and has a quote: without the exclusion it would be the weak-signal line.
  assert.deepEqual([slop.score, slop.evidence], [0.45, "game-changer"]);
  assert.equal(weakSignalOf(input, signals), undefined);
  assert.equal(weakSignalOf(post(TWENTY), [{ key: "possible_ai_slop", score: 0.45, evidence: "game-changer" }]), undefined);
  // Another technique in the band is still found next to it.
  assert.deepEqual(weakSignalOf(post(TWENTY), [{ key: "possible_ai_slop", score: 0.45, evidence: "game-changer" }, weak]), weak);
});

// ── review round: a pattern signal the local rules do not back is not shown as a weak signal ──────────────────

/** A decisions answer: `score(key)` for every question asked (whole post and sentences alike). */
const decisions = (score: (key: string) => number) =>
  installFetch((_url, init) => {
    const body = JSON.parse(String(init.body)) as { questions: Record<string, unknown> };
    return json({ answers: Object.fromEntries(Object.keys(body.questions).map((key) => [key, { type: "noul", noul: score(key) }])) });
  });
const cloud = () => withEnrichment(createJevAnalyzer("https://example.test/decisions", "k"));

test("review: the model alone on a pattern signal: no quote, no mark, no weak-signal line", async () => {
  const cases: [text: string, key: "factual_claim" | "engagement_bait", model: number][] = [
    ["Arsenal beat Chelsea at the Emirates last night.", "factual_claim", 0.9],
    ["Arsenal beat Chelsea at the Emirates last night. The match ended after ninety minutes.", "factual_claim", 0.9],
    ["Has anyone been to the Christmas market in Leeds this year and is it worth the trip?", "engagement_bait", 0.85],
  ];
  for (const [text, key, model] of cases) {
    const f = decisions((k) => (k === key ? model : 0.03));
    try {
      const result = await cloud().analyze(post(text));
      const signal = result.signals.find((s) => s.key === key)!;
      assert.ok(signal.score < 0.5, `${text}: scaled under the display line, got ${signal.score}`);
      assert.equal(signal.evidence, undefined, text);
      assert.equal(signal.spans, undefined, text);
      assert.equal(result.weakSignal, undefined, text);
    } finally {
      f.restore();
    }
  }
});

test("review: with a local cue the pattern signal is shown with the local quote; other signals keep the model's sentence", async () => {
  const f = decisions((k) => (k === "engagement_bait" ? 0.9 : 0.03));
  try {
    const result = await cloud().analyze(post("Like and RT if you agree with the new parking rules in town."));
    const bait = result.signals.find((s) => s.key === "engagement_bait")!;
    assert.ok(bait.score >= 0.5, String(bait.score));
    assert.ok(bait.evidence?.toLowerCase().startsWith("like and rt"), bait.evidence);
  } finally {
    f.restore();
  }
  // Not a pattern signal: the sentence the model rated is still its quote (unchanged).
  const g = decisions((k) => (k === "anger_framing" ? 0.9 : 0.03));
  try {
    const result = await cloud().analyze(post("Nobody asked the people who live on this street about the plan"));
    assert.equal(result.signals.find((s) => s.key === "anger_framing")?.evidence, "Nobody asked the people who live on this street about the plan");
  } finally {
    g.restore();
  }
});
