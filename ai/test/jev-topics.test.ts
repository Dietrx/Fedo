/**
 * v0.3: Jev answers topic questions in the same whole-post request. These tests use a fake fetch: they check that
 * topics come from Jev when it answers, that technique scores do not depend on the extra questions, and that the
 * offline word list fills in when Jev has no topic answers.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { FeedItem } from "@contracts";
import { createAnalyzer } from "../index";

const item: FeedItem = { id: "x:topics", platform: "x", author: { handle: "t" }, text: "Parliament votes on the new budget next week. Taxes will rise.", hashtags: [], media: [], scrapedAt: 0 };

function fakeFetch(withTopics: boolean) {
  const calls: Array<Record<string, unknown>> = [];
  const fn = async (_url: unknown, init?: { body?: unknown }) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as { questions: Record<string, unknown> };
    calls.push(body.questions);
    const answers: Record<string, { type: string; noul: number }> = {};
    for (const key of Object.keys(body.questions)) {
      if (key.startsWith("topic_") && !withTopics) continue;
      answers[key] = { type: "noul", noul: key === "topic_politics" || key === "topic_economy" ? 0.92 : key === "political_content" ? 0.9 : 0.05 };
    }
    return new Response(JSON.stringify({ answers }), { status: 200, headers: { "content-type": "application/json" } });
  };
  return { fn, calls };
}

async function run(withTopics: boolean) {
  const original = globalThis.fetch;
  const fake = fakeFetch(withTopics);
  globalThis.fetch = fake.fn as typeof fetch;
  try {
    const analyzer = createAnalyzer({ mode: "jev", jevApiUrl: "https://example.test/decisions", jevApiKey: "test" });
    return { result: await analyzer.analyze({ kind: "post", item }), calls: fake.calls };
  } finally {
    globalThis.fetch = original;
  }
}

test("whole-post request carries the topic questions; topics come from Jev", async () => {
  const { result, calls } = await run(true);
  assert.ok(calls.some((q) => "topic_politics" in q && "fear_framing" in q), "topic + signal questions in one request");
  assert.ok(calls.filter((q) => "topic_politics" in q).length === 1, "sentence-level calls do not ask topics");
  assert.deepEqual(result.topics?.map((t) => t.key).sort(), ["economy", "politics"]);
});

test("technique scores are identical with and without topic answers", async () => {
  const a = await run(true), b = await run(false);
  assert.deepEqual(a.result.signals, b.result.signals);
});

test("no topic answers from Jev → offline word list fills in", async () => {
  const { result } = await run(false);
  assert.ok(result.topics?.some((t) => t.key === "politics"), JSON.stringify(result.topics));
});
