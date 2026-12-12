/**
 * The fact-check cache (fact-cache.ts): a paid web search is never sent twice for the same request, neither after it
 * answered nor while it is on its way. Pure, no chrome.*, no network.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { FactCheckRequest, FactCheckResult } from "@contracts";
import { createFactChecker } from "../../ai/factcheck";
import { createFactCache, factKey } from "./fact-cache";

const result = (claim: string, status: FactCheckResult["status"], checkedAt = 0): FactCheckResult => ({
  claim,
  verdict: status === "web" ? "supported" : "unverifiable",
  confidence: status === "web" ? 0.8 : 0,
  summary: "",
  sources: status === "web" ? [{ title: "A source", url: "https://example.org/a" }] : [],
  checkedAt,
  latencyMs: 0,
  status,
});

/** a checker whose answers the test releases by hand */
function slowChecker() {
  const calls: FactCheckRequest[] = [];
  const waiting: Array<(r: FactCheckResult) => void> = [];
  const failing: Array<(e: Error) => void> = [];
  const check = (req: FactCheckRequest) =>
    new Promise<FactCheckResult>((resolve, reject) => {
      calls.push(req);
      waiting.push(resolve);
      failing.push(reject);
    });
  return { calls, check, answer: (r: FactCheckResult) => waiting.shift()!(r), fail: (e: Error) => failing.shift()!(e) };
}
const tick = () => new Promise((resolve) => setImmediate(resolve));
const REQ: FactCheckRequest = { claim: "The city doubled its budget last year.", lang: "en" };

test("the same request while the first is on its way: the checker is asked once, both callers get the same result", async () => {
  const checker = slowChecker();
  const cache = createFactCache(checker.check, { ttlMs: 1000, max: 10, now: () => 0 });
  // two calls in the same tick (two Enters before anything answered), and a third one a moment later
  const first = cache.check(REQ);
  const second = cache.check({ ...REQ });
  await tick();
  const third = cache.check({ claim: "  The city doubled   its budget\nlast year. ", lang: "en" });
  await tick();
  assert.equal(checker.calls.length, 1);
  assert.equal(cache.inFlight(), 1);
  const web = result(REQ.claim, "web");
  checker.answer(web);
  assert.deepEqual(await Promise.all([first, second, third]), [web, web, web]);
  assert.equal(cache.inFlight(), 0);
  // …and afterwards it is answered from the finished results
  assert.equal(await cache.check(REQ), web);
  assert.equal(checker.calls.length, 1);
});

test("a check that ended in an error is not kept: the next call asks the checker again", async () => {
  const checker = slowChecker();
  const cache = createFactCache(checker.check, { ttlMs: 1000, max: 10, now: () => 0 });
  const first = cache.check(REQ);
  const second = cache.check(REQ);
  await tick();
  checker.answer(result(REQ.claim, "error"));
  assert.equal((await first).status, "error");
  assert.equal((await second).status, "error");
  assert.equal(checker.calls.length, 1);
  assert.equal(cache.size(), 0);
  const third = cache.check(REQ);
  await tick();
  assert.equal(checker.calls.length, 2);
  checker.answer(result(REQ.claim, "timeout"));
  assert.equal((await third).status, "timeout");
  assert.equal(cache.size(), 0);
});

test("a checker that rejects: both callers see it, nothing stays in flight, the next call asks again", async () => {
  const checker = slowChecker();
  const cache = createFactCache(checker.check, { ttlMs: 1000, max: 10, now: () => 0 });
  const first = cache.check(REQ);
  const second = cache.check(REQ);
  await tick();
  checker.fail(new Error("boom"));
  await assert.rejects(first, /boom/);
  await assert.rejects(second, /boom/);
  assert.equal(cache.inFlight(), 0);
  void cache.check(REQ).catch(() => {});
  await tick();
  assert.equal(checker.calls.length, 2);
});

test("another context, address or language is another check", async () => {
  const checker = slowChecker();
  const cache = createFactCache(checker.check, { ttlMs: 1000, max: 10, now: () => 0 });
  void cache.check({ claim: "It doubled last year.", context: "The city's budget." });
  void cache.check({ claim: "It doubled last year.", context: "The club's debt." });
  void cache.check({ claim: "It doubled last year.", context: "The club's debt.", url: "https://example.org/a" });
  void cache.check({ claim: "It doubled last year.", context: "The club's debt.", lang: "de" });
  await tick();
  assert.equal(checker.calls.length, 4);
  assert.notEqual(factKey({ claim: "a", context: "b" }), factKey({ claim: "a", context: "c" }));
  assert.equal(factKey({ claim: " a " }), factKey({ claim: "a" }));
});

test("the claim's letter case is kept in the key: \"1 MW\" and \"1 mW\" are two checks; other spacing is the same check", async () => {
  const checker = slowChecker();
  const cache = createFactCache(checker.check, { ttlMs: 1000, max: 10, now: () => 0 });
  void cache.check({ claim: "The plant makes 1 MW." });
  void cache.check({ claim: "The plant makes 1 mW." });
  await tick();
  assert.equal(checker.calls.length, 2, "different case = two checks");
  void cache.check({ claim: "  The plant   makes\t1 MW. " });
  await tick();
  assert.equal(checker.calls.length, 2, "same text with other spacing = one check");
  assert.notEqual(factKey({ claim: "1 MW" }), factKey({ claim: "1 mW" }));
  assert.equal(factKey({ claim: " 1  MW " }), factKey({ claim: "1 MW" }));
});

test("a finished result is good for ttlMs, and only the newest `max` are kept", async () => {
  let t = 0;
  let calls = 0;
  const cache = createFactCache(
    async (req) => {
      calls++;
      return result(req.claim, "web", t);
    },
    { ttlMs: 100, max: 2, now: () => t },
  );
  await cache.check({ claim: "one" });
  t = 99;
  await cache.check({ claim: "one" });
  assert.equal(calls, 1);
  t = 100;
  await cache.check({ claim: "one" });
  assert.equal(calls, 2);
  await cache.check({ claim: "two" });
  await cache.check({ claim: "three" });
  assert.equal(cache.size(), 2);
  // "one" fell out
  await cache.check({ claim: "one" });
  assert.equal(calls, 5);
});

test("the rate limit's answer is never kept: once the provider admits again, the same claim is really checked", async (t) => {
  // the real fact checker (ai/factcheck.ts) against a fake OpenAI and a fake clock: four 429s, then answers
  let refuse = true;
  let sent = 0;
  const original = globalThis.fetch;
  globalThis.fetch = (async () => {
    sent++;
    if (refuse) return new Response(JSON.stringify({ error: { message: "Rate limit reached for gpt-5-search-api on tokens per min (TPM): Limit 45000, Used 45000, Requested 297. Please try again in 396ms." } }), { status: 429 });
    const content = '{"verdict":"supported","confidence":0.8,"summary":"Official figures confirm it."}';
    return new Response(JSON.stringify({ choices: [{ message: { content, annotations: [{ type: "url_citation", url_citation: { url: "https://destatis.de/a", title: "Destatis" } }] } }] }), { status: 200 });
  }) as typeof fetch;
  t.after(() => void (globalThis.fetch = original));
  t.mock.method(console, "warn", () => {});
  t.mock.method(console, "debug", () => {});
  let now = 0;
  // the search model named in config → the chat way only (no Responses way first), so the requests are counted on one way
  const checker = createFactChecker(
    { mode: "jev", factCheckApiUrl: "https://api.openai.com/v1/chat/completions", factCheckApiKey: "sk-test", factCheckModel: "gpt-5-search-api" },
    { clock: { now: () => now, sleep: async (ms) => void (now += ms) }, random: () => 0 },
  );
  const cache = createFactCache((req) => checker.check(req), { ttlMs: 6 * 3600_000, max: 200, now: () => 0 });
  const limited = await cache.check(REQ);
  assert.equal(limited.status, "error");
  assert.match(limited.summary, /^Too many checks in a short time/);
  assert.equal(sent, 4);
  assert.equal(cache.size(), 0, "the limit answer is not kept");
  refuse = false;
  const answered = await cache.check(REQ);
  assert.equal(answered.status, "web");
  assert.equal(sent, 5, "asked again, not answered from the cache");
  assert.equal(cache.size(), 1);
});

test("a web answer without a single source is not kept: the next call asks again (a miss must not repeat for hours)", async () => {
  const checker = slowChecker();
  const cache = createFactCache(checker.check, { ttlMs: 1000, max: 10, now: () => 0 });
  const first = cache.check(REQ);
  await tick();
  checker.answer({ ...result(REQ.claim, "web"), verdict: "unverifiable", confidence: 0, sources: [] });
  assert.equal((await first).sources.length, 0);
  assert.equal(cache.size(), 0, "nothing kept");
  const second = cache.check(REQ);
  await tick();
  assert.equal(checker.calls.length, 2, "asked again");
  checker.answer(result(REQ.claim, "web"));
  assert.equal((await second).verdict, "supported");
  assert.equal(cache.size(), 1, "the answer with a source is kept");
  await cache.check(REQ);
  assert.equal(checker.calls.length, 2, "and served from the cache");
});
