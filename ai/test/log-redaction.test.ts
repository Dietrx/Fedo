/**
 * Provider error text in the console of the LLM and picture paths: no organisation id, no key. A 429 from OpenAI names
 * "in organization org-…", and a screen recording can show the console. The fact check's own lines: factcheck.test.ts.
 * Only strings and booleans are compared.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { AnalysisInput, FeedItem } from "@contracts";
import { createLlmAnalyzer } from "../llm";
import { resetProviderMemory } from "../provider";
import { createVision } from "../vision";
import { installFetch, json } from "./fake-fetch";

const OPENAI = "https://api.openai.com/v1/chat/completions";
const KEY = "sk-test-SECRETkey123456";
const TPM = `Rate limit reached for gpt-5-mini in organization org-AbC123xyz on tokens per min (TPM): Limit 1, Used 1, Requested 9. Please try again in 396ms. (key ${KEY})`;
const JPEG = "data:image/jpeg;base64,/9j/AAAA";
const item: FeedItem = { id: "x:redact-1", platform: "x", author: { handle: "someone" }, text: "Look at this.", hashtags: [], media: [{ type: "image", url: "https://img.example/1.jpg" }], scrapedAt: 0 };

type Mockable = { mock: { method: (o: object, name: "log" | "info" | "debug" | "warn" | "error", fn: (...a: unknown[]) => void) => unknown } };
/** every console line of one test, as one string each */
function capture(t: Mockable): string[] {
  const lines: string[] = [];
  for (const level of ["log", "info", "debug", "warn", "error"] as const) t.mock.method(console, level, (...args: unknown[]) => void lines.push(args.map(String).join(" ")));
  return lines;
}

function assertClean(lines: string[], expect: string[]) {
  for (const part of expect) assert.ok(lines.some((l) => l.includes(part) && l.includes("try again in 396ms")), `no line with "${part}": ${lines.join(" | ")}`);
  for (const l of lines) {
    assert.ok(!l.includes("in organization"), l);
    assert.ok(!/org-[A-Za-z0-9]/.test(l), l);
    assert.ok(!l.includes(KEY) && !l.includes("SECRET"), l);
  }
}

test("LLM path: the warning about a refused request carries neither the organisation id nor the key", async (t) => {
  resetProviderMemory();
  const lines = capture(t);
  const f = installFetch(() => json({ error: { message: TPM } }, 429));
  try {
    const input: AnalysisInput = { kind: "post", item };
    const r = await createLlmAnalyzer(OPENAI, KEY).analyze(input);
    assert.equal(r.source === "local", true, "falls back to the local engine");
  } finally {
    f.restore();
  }
  assertClean(lines, ["LLM failed"]);
});

test("picture paths: the warnings about a refused request carry neither the organisation id nor the key", async (t) => {
  resetProviderMemory();
  const lines = capture(t);
  const f = installFetch(() => json({ error: { message: TPM } }, 429));
  try {
    const vision = createVision({ mode: "jev", visionApiUrl: OPENAI, visionApiKey: KEY })!;
    assert.equal((await vision.look(item)) === undefined, true);
    assert.equal((await vision.readFrames!([JPEG])) === undefined, true);
    assert.equal((await vision.lookFrames!([JPEG])) === undefined, true);
    assert.equal((await vision.lookPicture!(JPEG)) === undefined, true);
  } finally {
    f.restore();
  }
  assertClean(lines, ["vision failed", "reading frames failed", "vision frames failed", "picture check by bytes failed"]);
});
