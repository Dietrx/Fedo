/**
 * The chat path (ai/llm.ts): a model's answer is checked before it reaches the result. Fake fetch only.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { AnalysisInput, FeedItem } from "@contracts";
import { withEnrichment } from "../enrich";
import { createLlmAnalyzer } from "../llm";
import { withSlop } from "../with-slop";
import { chat, installFetch } from "./fake-fetch";

const CHAT = "https://openrouter.test/api/v1/chat/completions";
let n = 0;
const post = (text: string, extra: Partial<FeedItem> = {}): AnalysisInput => ({
  kind: "post",
  item: { id: `x:llm-${++n}`, platform: "x", author: { handle: "someone" }, text, hashtags: [], media: [], scrapedAt: 0, ...extra },
});
const FEAR = "They are destroying our country before it's too late.";
const systemOf = (init: RequestInit) => String((JSON.parse(String(init.body)) as { messages: { content: string }[] }).messages[0]!.content);

test("a quote or an explanation that is not a string does not break the analysis", async () => {
  const answers: unknown[] = [
    { signals: { fear_framing: { score: 0.9, evidence: 12 } }, explanation: "The post uses fear framing." },
    { signals: { fear_framing: { score: 0.9, evidence: ["destroying"] } }, explanation: ["a"] },
    { signals: { fear_framing: { score: "high", evidence: null }, anger_framing: null }, explanation: { text: "x" } },
    { signals: "none", explanation: 7 },
  ];
  for (const body of answers) {
    const f = installFetch(() => chat(JSON.stringify(body)));
    try {
      const result = await createLlmAnalyzer(CHAT, "k").analyze(post(FEAR));
      assert.equal(result.source, "jev", JSON.stringify(body));
      assert.equal(typeof result.explanation === "string" || result.explanation === undefined, true);
      for (const s of result.signals) {
        assert.ok(s.score >= 0 && s.score <= 1, `${s.key} ${s.score}`);
        assert.ok(s.evidence === undefined || typeof s.evidence === "string");
      }
    } finally {
      f.restore();
    }
  }
  // The deterministic sentence stands in for an explanation that is not text; the local quote for a quote that is not.
  const f = installFetch(() => chat(JSON.stringify(answers[1])));
  try {
    const result = await createLlmAnalyzer(CHAT, "k").analyze(post(FEAR));
    assert.match(result.explanation!, /^The wording of this post shows patterns of fear framing/);
    assert.equal(typeof result.signals.find((s) => s.key === "fear_framing")?.evidence, "string");
  } finally {
    f.restore();
  }
});

test("the slop question asks about the form of the text, not about who wrote it", async () => {
  const f = installFetch(() => chat(JSON.stringify({ signals: {}, explanation: "" })));
  try {
    await createLlmAnalyzer(CHAT, "k").analyze(post(FEAR));
    const system = systemOf(f.calls[0]!.init);
    const line = system.split("\n").find((l) => l.startsWith("- possible_ai_slop:"))!;
    assert.match(line, /low-effort template post/);
    assert.doesNotMatch(line, /AI-generated/);
    // The other reworded questions are the cloud path's too.
    assert.match(system, /- us_vs_them: Does this content set a 'we' group against a 'they' group\?/);
  } finally {
    f.restore();
  }
});

test("a model sentence that says who or what wrote the text is not shown", async () => {
  const cases: [signals: Record<string, unknown>, explanation: string, lang: string][] = [
    [{ possible_ai_slop: { score: 0.4, evidence: "" } }, "The text looks AI-generated.", "en"],
    [{ fear_framing: { score: 0.9, evidence: "destroying our country" } }, "Fear framing; the post was probably written by a bot.", "en"],
    [{ fear_framing: { score: 0.9, evidence: "destroying our country" } }, "Angst-Framing, vermutlich von einer KI geschrieben.", "de"],
    // The slop signal is shown: whatever the sentence says, the deterministic one is used.
    [{ possible_ai_slop: { score: 0.8, evidence: "" } }, "The text reads mass-produced.", "en"],
  ];
  for (const [signals, explanation, lang] of cases) {
    const f = installFetch(() => chat(JSON.stringify({ signals, explanation })));
    try {
      const result = await createLlmAnalyzer(CHAT, "k").analyze({ ...post(FEAR), lang });
      assert.notEqual(result.explanation, explanation);
      assert.ok(!Object.values(result.explanations ?? {}).includes(explanation), explanation);
    } finally {
      f.restore();
    }
  }
  // An ordinary sentence is still the model's own.
  const f = installFetch(() => chat(JSON.stringify({ signals: { fear_framing: { score: 0.9, evidence: "destroying our country" } }, explanation: "The post uses fear framing." })));
  try {
    assert.equal((await createLlmAnalyzer(CHAT, "k").analyze(post(FEAR))).explanation, "The post uses fear framing.");
  } finally {
    f.restore();
  }
});

test("chat path: the model's slop number alone never covers a post", async () => {
  const f = installFetch(() => chat(JSON.stringify({ signals: { possible_ai_slop: { score: 0.8, evidence: "" } }, explanation: "" })));
  try {
    const result = await withSlop(withEnrichment(createLlmAnalyzer(CHAT, "k"))).analyze(post("I make tea faster every morning with this kettle: https://amzn.to/4abc"));
    assert.equal(result.signals.find((s) => s.key === "possible_ai_slop")?.score, 0.8);
    assert.equal(result.link, undefined);
    assert.equal(result.slop, undefined);
  } finally {
    f.restore();
  }
});
