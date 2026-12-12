import { test } from "node:test";
import assert from "node:assert/strict";
import type { AnalyzerConfig } from "@contracts";
import { citations, createFactChecker, MAX_CLAIM, parseAnswer, tidySummary, tidyTitle, type FactClock } from "../factcheck";
import { resetProviderMemory } from "../provider";
import { blackHole, chat, cite, hang, installFetch, json } from "./fake-fetch";

const OR = "https://openrouter.test/api/v1/chat/completions";
const config: AnalyzerConfig = { mode: "jev", factCheckApiUrl: OR, factCheckApiKey: "test-key" };
const ANSWER = '{"verdict":"supported","confidence":0.8,"summary":"Official statistics confirm the figure."}';
const req = { claim: "Germany's unemployment rate was 6.3 percent in 2024.", lang: "en" };

/** A clock whose sleeps return at once and move its time on by what was asked; `advance` moves it by hand. */
function fakeClock(start = 1_000_000) {
  let t = start;
  const slept: number[] = [];
  const clock: FactClock = {
    now: () => t,
    sleep: async (ms) => {
      slept.push(ms);
      t += ms;
    },
  };
  return { clock, slept, advance: (ms: number) => void (t += ms) };
}

test("no endpoint configured → honest offline answer, no network", async () => {
  const f = installFetch(() => { throw new Error("must not be called"); });
  try {
    const r = await createFactChecker({ mode: "mock" }).check(req);
    assert.equal(r.status, "offline");
    assert.equal(r.verdict, "unverifiable");
    assert.deepEqual(r.sources, []);
    assert.equal(f.calls.length, 0);
    const de = await createFactChecker({ mode: "mock" }).check({ ...req, lang: "de" });
    assert.match(de.summary, /Cloud-Modus/);
  } finally {
    f.restore();
  }
});

test("request: web plugin with default engine, default model, system + user prompt, context capped at 1,000 chars", async () => {
  const f = installFetch(() => chat(ANSWER, [cite("https://destatis.de/a")]));
  try {
    // No FACTCHECK_* → the vision chat endpoint and key are reused.
    const r = await createFactChecker({ mode: "jev", visionApiUrl: OR, visionApiKey: "vk" }).check({ ...req, context: "x".repeat(3_000) });
    assert.equal(r.status, "web");
    assert.equal(f.calls.length, 1);
    assert.equal(f.calls[0]!.url, OR);
    assert.equal((f.calls[0]!.init.headers as Record<string, string>).authorization, "Bearer vk");
    const body = JSON.parse(String(f.calls[0]!.init.body));
    assert.equal(body.model, "google/gemini-3.1-flash-lite");
    assert.deepEqual(body.plugins, [{ id: "web", engine: "parallel", max_results: 5 }]);
    assert.deepEqual(body.messages.map((m: { role: string }) => m.role), ["system", "user"]);
    assert.match(body.messages[0].content, /never call a person a liar/i);
    assert.match(body.messages[0].content, /opinion, a prediction, a value judgement/);
    const xs = (body.messages[1].content as string).match(/x+/g)!.reduce((n, s) => Math.max(n, s.length), 0);
    assert.ok(xs <= 1_000, `context sent ${xs} chars`);
    assert.equal(r.calibrated, false);
    assert.equal(r.model, "google/gemini-3.1-flash-lite");
  } finally {
    f.restore();
  }
});

test("model and search engine overrides are passed through", async () => {
  const f = installFetch(() => chat(ANSWER, [cite("https://a.example/x")]));
  try {
    await createFactChecker({ ...config, factCheckModel: "some/model", factCheckSearchEngine: "exa" }).check(req);
    const body = JSON.parse(String(f.calls[0]!.init.body));
    assert.equal(body.model, "some/model");
    assert.equal(body.plugins[0].engine, "exa");
  } finally {
    f.restore();
  }
});

test("sources come only from url_citation annotations: http(s), deduplicated, max 3; model-written links are dropped", async () => {
  const annotations = [
    cite("https://www.destatis.de/report#section", "Destatis report"),
    cite("https://destatis.de/report/", "Duplicate of the first"),
    cite("javascript:alert(1)", "bad scheme"),
    cite("ftp://files.example/x", "bad scheme"),
    { type: "file_citation", url_citation: { url: "https://not-a-url-citation.example" } },
    cite("not a url"),
    cite("http://arbeitsagentur.de/stats", ""),
    cite("https://ec.europa.eu/eurostat", "Eurostat"),
    cite("https://fourth.example/too-many", "Fourth"),
  ];
  const content = '{"verdict":"supported","confidence":0.9,"summary":"Confirmed, see https://model-invented.example/page and [this](https://other.example)."}';
  const f = installFetch(() => chat(content, annotations));
  try {
    const r = await createFactChecker(config).check(req);
    assert.equal(r.verdict, "supported");
    assert.deepEqual(r.sources.map((s) => s.url), ["https://www.destatis.de/report", "http://arbeitsagentur.de/stats", "https://ec.europa.eu/eurostat"]);
    assert.equal(r.sources[0]!.title, "Destatis report");
    assert.equal(r.sources[1]!.title, "arbeitsagentur.de", "missing title → host");
    assert.equal(r.sources[0]!.publisher, "destatis.de");
    assert.doesNotMatch(r.summary, /model-invented|other\.example|https?:/);
    assert.ok(!r.sources.some((s) => /model-invented|other\.example/.test(s.url)));
  } finally {
    f.restore();
  }
});

test("citations(): tolerates garbage input", () => {
  assert.deepEqual(citations(undefined), []);
  assert.deepEqual(citations([null, {}, { type: "url_citation" }, { type: "url_citation", url_citation: { url: 42 } }] as never), []);
  // A title that is not a string is a missing title.
  assert.equal(citations([{ type: "url_citation", url_citation: { url: "https://a.example/x", title: 42 } }] as never)[0]?.title, "a.example");
});

test("source titles: a leading date and '#' / '|' / '-' go, the rest and the URL stay; nothing left → the host", () => {
  // Observed 2026-12-10 on the card.
  assert.equal(tidyTitle("7/2/2019 # NASA - China's Wall Less Great in View"), "NASA - China's Wall Less Great in View");
  assert.equal(tidyTitle("Great Wall of China - Wikipedia"), "Great Wall of China - Wikipedia", "a normal title is unchanged");
  assert.equal(tidyTitle("02.07.2019 | Tagesschau: Die Chinesische Mauer im Faktencheck"), "Tagesschau: Die Chinesische Mauer im Faktencheck");
  assert.equal(tidyTitle("2. 7. 19 – Ist die Mauer vom Mond aus sichtbar?"), "Ist die Mauer vom Mond aus sichtbar?");
  assert.equal(tidyTitle("2019-07-02 -   Is the   Great Wall visible from space?"), "Is the Great Wall visible from space?");
  assert.equal(tidyTitle("7/2/2019"), "");
  assert.equal(tidyTitle(" # | - "), "");
  // Numbers that are not a leading date stay: a year, a count, a minus sign, a date inside the title.
  assert.equal(tidyTitle("2019 in review"), "2019 in review");
  assert.equal(tidyTitle("10.000 Menschen demonstrieren in Berlin"), "10.000 Menschen demonstrieren in Berlin");
  assert.equal(tidyTitle("-40 °C in Sibirien gemessen"), "-40 °C in Sibirien gemessen");
  assert.equal(tidyTitle("Moon landing, 20.07.1969"), "Moon landing, 20.07.1969");
  assert.equal(tidyTitle("x".repeat(300)).length, 200, "capped as before");
  // A "#" that belongs to the title stays; a lone one or one right before a date goes.
  assert.equal(tidyTitle("#1 Hits of 2019"), "#1 Hits of 2019");
  assert.equal(tidyTitle("# NASA - China's Wall"), "NASA - China's Wall");
  assert.equal(tidyTitle("#2019-07-02 NASA"), "NASA");
  // A two-digit year only counts as a date when a separator or nothing follows: otherwise it is a list or a count.
  assert.equal(tidyTitle("10. 11. 12 Gründe für den Mond"), "10. 11. 12 Gründe für den Mond");
  assert.equal(tidyTitle("1/2/12 Steps to Healthy Sleep"), "1/2/12 Steps to Healthy Sleep");
  assert.equal(tidyTitle("7/2/19 | NASA"), "NASA");

  const nasa = "https://www.nasa.gov/image-article/7-2-2019-china-wall/";
  const sources = citations([
    { type: "url_citation", url_citation: { url: nasa, title: "7/2/2019 # NASA - China's Wall Less Great in View" } },
    { type: "url_citation", url_citation: { url: "https://www.tagesschau.de/faktenfinder/mauer", title: "02.07.2019" } },
  ] as never);
  assert.deepEqual(sources.map((s) => s.title), ["NASA - China's Wall Less Great in View", "tagesschau.de"]);
  assert.equal(sources[0]!.url, nasa, "the URL is not touched");
});

test("no citations → unverifiable with confidence 0, even when the model says 'supported'", async () => {
  const f = installFetch(() => chat(ANSWER, []));
  try {
    const r = await createFactChecker(config).check(req);
    assert.equal(r.status, "web");
    assert.equal(r.verdict, "unverifiable");
    assert.equal(r.confidence, 0);
    assert.deepEqual(r.sources, []);
    assert.match(r.summary, /no sources/);
    const de = await createFactChecker(config).check({ ...req, lang: "de" });
    assert.match(de.summary, /keine Quellen/);
  } finally {
    f.restore();
  }
});

test("robust JSON parsing: code fences, prose around it, braces inside strings, confidence clamped", () => {
  assert.deepEqual(parseAnswer('```json\n{"verdict":"disputed","confidence":1.7,"summary":"Sources disagree {a lot}."}\n```\nHope this helps!'), {
    verdict: "disputed",
    confidence: 1,
    summary: "Sources disagree {a lot}.",
  });
  assert.equal(parseAnswer('Here you go: {"verdict":"Unsupported","confidence":"0.4","summary":"A. B. C. D."}')?.summary, "A. B. C.", "max 3 sentences");
  assert.equal(parseAnswer('{"note":"first object is not it"} {"verdict":"supported","confidence":0.5,"summary":"ok"}')?.verdict, "supported");
  assert.equal(parseAnswer('{"verdict":"true","confidence":0.5,"summary":"x"}'), undefined, "unknown verdict");
  assert.equal(parseAnswer('{"verdict":"supported","confidence":0.5,"summary":"cut off'), undefined, "truncated");
  assert.equal(parseAnswer("I cannot answer that."), undefined);
  assert.equal(parseAnswer(undefined), undefined);
});

test("malformed model answer → status error, never a made-up verdict", async () => {
  const f = installFetch(() => chat("The claim is mostly true, I think.", [cite("https://a.example")]));
  try {
    const r = await createFactChecker(config).check(req);
    assert.equal(r.status, "error");
    assert.equal(r.verdict, "unverifiable");
    assert.deepEqual(r.sources, []);
  } finally {
    f.restore();
  }
});

test("HTTP error, network error, empty claim → status error; the promise never rejects", async () => {
  for (const handler of [() => json({ error: { message: "rate limited" } }, 429), () => json({ error: { message: "server error" } }, 500), () => Promise.reject(new TypeError("fetch failed")), () => new Response("not json")]) {
    const f = installFetch(handler);
    try {
      // the 429 is now waited out on a fake clock (see the rate-limit tests below); the verdict stays an honest "error"
      const r = await createFactChecker(config, { clock: fakeClock().clock, random: () => 0 }).check(req);
      assert.equal(r.status, "error");
      assert.equal(r.verdict, "unverifiable");
    } finally {
      f.restore();
    }
  }
  const f = installFetch(() => { throw new Error("must not be called"); });
  try {
    assert.equal((await createFactChecker(config).check({ claim: "   " })).status, "error");
  } finally {
    f.restore();
  }
});

test("timeout → status timeout within the deadline (fetch that honours the abort signal)", async () => {
  const f = installFetch((_, init) => hang(init));
  try {
    const t0 = Date.now();
    const r = await createFactChecker(config, { deadlineMs: 150 }).check(req);
    const ms = Date.now() - t0;
    assert.equal(r.status, "timeout");
    assert.equal(r.verdict, "unverifiable");
    assert.ok(ms < 600, `took ${ms} ms`);
  } finally {
    f.restore();
  }
});

test("timeout → status timeout within the deadline even if fetch ignores the abort signal", async () => {
  const f = installFetch(() => blackHole());
  try {
    const t0 = Date.now();
    const r = await createFactChecker(config, { deadlineMs: 150 }).check({ ...req, lang: "de" });
    assert.equal(r.status, "timeout");
    assert.ok(Date.now() - t0 < 600);
    assert.match(r.summary, /15 Sekunden/);
  } finally {
    f.restore();
  }
});

test("default deadline is 14 s (inside the 15 s budget)", async () => {
  // Checked through the abort signal handed to fetch: it must not be aborted early, and it must exist.
  let signal: AbortSignal | undefined;
  const f = installFetch((_, init) => {
    signal = init.signal ?? undefined;
    return chat(ANSWER, [cite("https://a.example")]);
  });
  try {
    const r = await createFactChecker(config).check(req);
    assert.equal(r.status, "web");
    assert.ok(signal instanceof AbortSignal);
    assert.equal(signal.aborted, false);
  } finally {
    f.restore();
  }
});

test("the whole claim is checked (no clipped prefix); a claim over 600 chars → honest unverifiable without a request", async () => {
  const f = installFetch(() => chat(ANSWER, [cite("https://a.example")]));
  try {
    const long = "The city council approved a budget of 4.2 billion euros for 2025, " + "with details on schools, roads and parks. ".repeat(12);
    assert.ok(long.length > 500 && long.trim().length <= MAX_CLAIM);
    await createFactChecker(config).check({ claim: long, context: "y".repeat(2_000) });
    const user = JSON.parse(String(f.calls[0]!.init.body)).messages[1].content as string;
    assert.ok(user.includes(long.trim()), "full claim sent");
    assert.ok((user.match(/y+/)![0].length) <= 1_000, "context still capped");

    const tooLong = "x ".repeat(400);
    const r = await createFactChecker(config).check({ claim: tooLong, lang: "de" });
    assert.equal(f.calls.length, 1, "no request for an over-long claim");
    assert.equal(r.verdict, "unverifiable");
    assert.match(r.summary, /zu lang/);
  } finally {
    f.restore();
  }
});

test("summary cleanup keeps decimals intact, counts real sentences, strips links in any case", () => {
  assert.equal(tidySummary("Inflation was 3.5% in 2023. It fell to 2.2 % in 2024."), "Inflation was 3.5% in 2023. It fell to 2.2 % in 2024.");
  assert.equal(tidySummary("Rate was 1.5. Then 2.5. Then 3.5. Then 4.5."), "Rate was 1.5. Then 2.5. Then 3.5.", "decimal points are not sentence ends");
  assert.equal(tidySummary("Die Quote lag bei 5,9 Prozent. Laut Destatis stimmt das. Quelle: HTTP://EXAMPLE.COM/x und www.destatis.de/page. Mehr nicht."), "Die Quote lag bei 5,9 Prozent. Laut Destatis stimmt das. Quelle: und.");
  assert.doesNotMatch(tidySummary("See [the report](HTTPS://a.example/r) and Https://b.example."), /example|https?:/i);
});

// ── the provider's rate limit (measured 2026-12-10: 4 of 12 checks answered, 8 refused with "try again in 396ms") ──

const OPENAI = "https://api.openai.com/v1/chat/completions";
const KEY = "sk-test-SECRETkey123456";
// The search model named in config → the chat way only, as these tests were written for. The Responses way (the default
// on OpenAI since 2026-12-10) and its hand-over to this chat way: responses-search.test.ts.
const openAi: AnalyzerConfig = { mode: "jev", factCheckApiUrl: OPENAI, factCheckApiKey: KEY, factCheckModel: "gpt-5-search-api" };
const TPM = "Rate limit reached for gpt-5-search-api in organization org-AbC123xyz on tokens per min (TPM): Limit 45000, Used 45000, Requested 297. Please try again in 396ms. Visit https://platform.openai.com/account/rate-limits to learn more.";
const refused = (headers: Record<string, string> = {}) =>
  new Response(JSON.stringify({ error: { message: TPM, type: "tokens", param: null, code: "rate_limit_exceeded" } }), { status: 429, headers: { "content-type": "application/json", ...headers } });
const answered = () => chat(ANSWER, [cite("https://destatis.de/a")]);
const tick = () => new Promise((r) => setImmediate(r));

test("rate limit: a 429 then a 200 → the web answer, after the wait the provider named (+ spread)", async () => {
  resetProviderMemory();
  const c = fakeClock();
  let n = 0;
  const f = installFetch(() => (++n === 1 ? refused() : answered()));
  try {
    const r = await createFactChecker(openAi, { clock: c.clock, random: () => 0 }).check(req);
    assert.equal(r.status, "web");
    assert.equal(r.verdict, "supported");
    assert.equal(r.sources.length, 1);
    assert.equal(f.calls.length, 2);
    assert.equal(c.slept.join(","), "396", "the text's 396 ms, no spread at random 0");
    // the header wins over the text, and the spread is added
    n = 0;
    const c2 = fakeClock();
    const f2 = installFetch(() => (++n === 1 ? refused({ "retry-after-ms": "120" }) : answered()));
    try {
      const r2 = await createFactChecker(openAi, { clock: c2.clock, random: () => 0.5 }).check(req);
      assert.equal(r2.status, "web");
      assert.equal(c2.slept.join(","), "245");
    } finally {
      f2.restore();
    }
  } finally {
    f.restore();
  }
});

test("rate limit: four 429s → the honest limit answer (status error with its own text; the cache test is in extension/src/fact-cache.test.ts)", async () => {
  resetProviderMemory();
  // the reason only: the card's status line above it already says "Try again later" / "Versuch es später noch einmal"
  for (const [lang, text] of [["en", /^Too many checks in a short time\.$/], ["de", /^Zu viele Prüfungen in kurzer Zeit\.$/]] as const) {
    const c = fakeClock();
    const f = installFetch(() => refused({ "retry-after": "1" }));
    try {
      const r = await createFactChecker(openAi, { clock: c.clock, random: () => 0 }).check({ ...req, lang });
      assert.equal(f.calls.length, 4, "at most four tries");
      assert.equal(c.slept.join(","), "1000,1000,1000");
      assert.equal(r.status, "error", "a status the card knows: it shows its 'Try again' button for it");
      assert.equal(r.verdict, "unverifiable");
      assert.equal(r.confidence, 0);
      assert.equal(r.sources.length, 0);
      assert.match(r.summary, text);
      assert.doesNotMatch(r.summary, /15|Quellen|sources|fehlgeschlagen|failed/, "not the timeout, no-sources or error text");
    } finally {
      f.restore();
    }
  }
});

test("rate limit: a 429 with 1 s of the deadline left is not tried again", async () => {
  resetProviderMemory();
  const c = fakeClock();
  const f = installFetch(() => {
    c.advance(13_000); // the request itself took 13 of the 14 s
    return refused();
  });
  try {
    const r = await createFactChecker(openAi, { clock: c.clock, random: () => 0 }).check(req);
    assert.equal(f.calls.length, 1);
    assert.equal(c.slept.length, 0);
    assert.equal(r.status, "error");
    assert.match(r.summary, /^Too many checks in a short time/);
  } finally {
    f.restore();
  }
});

test("rate limit: nothing but a 429 is tried again, a 503 once; a used-up quota gives the ordinary error text", async () => {
  resetProviderMemory();
  const cases: { replies: (() => Response)[]; calls: number; status: string; summary: RegExp }[] = [
    { replies: [() => json({ error: { message: "boom" } }, 500)], calls: 1, status: "error", summary: /^The check failed/ },
    { replies: [() => json({ error: { message: "bad key" } }, 401)], calls: 1, status: "error", summary: /^The check failed/ },
    { replies: [() => json({ error: { message: "overloaded" } }, 503), answered], calls: 2, status: "web", summary: /Official statistics/ },
    { replies: [() => json({ error: { message: "overloaded" } }, 503), () => json({ error: { message: "overloaded" } }, 503)], calls: 2, status: "error", summary: /^The check failed/ },
    { replies: [() => json({ error: { message: "You exceeded your current quota, please check your plan and billing details.", code: "insufficient_quota" } }, 429)], calls: 1, status: "error", summary: /^The check failed/ },
    // a daily limit: "in a short time" would be false, and a retry a minute later fails the same way
    { replies: [() => json({ error: { message: "Rate limit reached for gpt-5-search-api on requests per day (RPD): Limit 200, Used 200, Requested 1. Please try again in 7m12s." } }, 429)], calls: 1, status: "error", summary: /^The check failed/ },
  ];
  for (const k of cases) {
    let n = 0;
    const f = installFetch(() => k.replies[Math.min(n++, k.replies.length - 1)]!());
    try {
      const r = await createFactChecker(openAi, { clock: fakeClock().clock, random: () => 0 }).check(req);
      assert.equal(f.calls.length, k.calls);
      assert.equal(r.status, k.status);
      assert.match(r.summary, k.summary);
    } finally {
      f.restore();
    }
  }
});

test("rate limit: at most two claims in flight, the others wait and go in the order they were asked", async () => {
  resetProviderMemory();
  const waiting: Array<() => void> = [];
  const sent: string[] = [];
  let active = 0;
  let most = 0;
  const f = installFetch((_url, init) => {
    sent.push((JSON.parse(String(init.body)).messages[1].content as string).match(/Claim number (\d)/)![1]!);
    active++;
    most = Math.max(most, active);
    return new Promise<Response>((resolve) => waiting.push(() => { active--; resolve(answered()); }));
  });
  try {
    const checker = createFactChecker(openAi, { clock: fakeClock().clock });
    const all = [1, 2, 3, 4, 5].map((i) => checker.check({ claim: `Claim number ${i}: the city doubled its budget in 2024.`, lang: "en" }));
    for (let i = 0; i < 20; i++) await tick();
    assert.equal(sent.join(","), "1,2", "two on the wire, three waiting");
    waiting.shift()!();
    for (let i = 0; i < 200 && sent.length < 3; i++) await tick();
    for (let i = 0; i < 20; i++) await tick();
    assert.equal(sent.join(","), "1,2,3", "one answer frees exactly one turn");
    let finished = false;
    void Promise.all(all).then(() => (finished = true));
    for (let i = 0; i < 2000 && !finished; i++) {
      waiting.shift()?.();
      await tick();
    }
    const results = await Promise.all(all);
    assert.equal(results.map((r) => r.status).join(","), "web,web,web,web,web");
    assert.equal(sent.join(","), "1,2,3,4,5");
    assert.equal(most, 2);
  } finally {
    f.restore();
  }
});

test("rate limit: a check whose request hangs past the deadline does not keep its turn", async () => {
  resetProviderMemory();
  let n = 0;
  const f = installFetch(() => (++n === 1 ? blackHole() : answered()));
  try {
    const checker = createFactChecker(openAi, { deadlineMs: 150, maxInFlight: 1 });
    const first = await checker.check(req);
    assert.equal(first.status, "timeout");
    const second = await checker.check({ ...req, claim: "Berlin has about 3.7 million inhabitants." });
    assert.equal(second.status, "web");
  } finally {
    f.restore();
  }
});

/** console.warn lines of one test, as strings */
const warnings = (t: { mock: { method: (o: object, name: "warn", fn: (...a: unknown[]) => void) => unknown } }) => {
  const lines: string[] = [];
  t.mock.method(console, "warn", (...args: unknown[]) => void lines.push(args.map(String).join(" ")));
  return lines;
};

test("rate limit: a check that gets no turn 4 s before its deadline gets the limit answer, sends nothing, and the log does not blame the provider", async (t) => {
  resetProviderMemory();
  const lines = warnings(t);
  let answerFirst: (() => void) | undefined;
  const f = installFetch(() => new Promise<Response>((resolve) => (answerFirst = () => resolve(answered()))));
  try {
    // deadline 4.1 s: the second check stops waiting for its turn after 0.1 s, 4 s before its deadline
    const checker = createFactChecker(openAi, { deadlineMs: 4_100, maxInFlight: 1 });
    const first = checker.check(req);
    const t0 = Date.now();
    const second = await checker.check({ claim: "Berlin has about 3.7 million inhabitants.", lang: "de" });
    const ms = Date.now() - t0;
    assert.ok(ms < 2_000, `took ${ms} ms`);
    assert.equal(f.calls.length, 1, "nothing sent for the second check");
    assert.equal(second.status, "error");
    assert.equal(second.summary, "Zu viele Prüfungen in kurzer Zeit.");
    answerFirst!();
    assert.equal((await first).status, "web");
  } finally {
    f.restore();
  }
  assert.equal(lines.length, 1, lines.join(" | "));
  assert.equal(lines[0], "[fedo:ai] fact-check not sent: no free turn before the deadline (1 other check on the wire)");
});

test("rate limit: a check whose turn comes less than 4 s before its deadline sends nothing; with more left it is sent", async (t) => {
  for (const [advance, sent] of [[10_500, false], [9_500, true]] as const) {
    resetProviderMemory();
    t.mock.restoreAll();
    const lines = warnings(t);
    const c = fakeClock();
    let answerFirst: (() => void) | undefined;
    const f = installFetch(() => new Promise<Response>((resolve) => (answerFirst = () => resolve(answered()))));
    try {
      const checker = createFactChecker(openAi, { maxInFlight: 1, clock: c.clock, random: () => 0 });
      const first = checker.check(req);
      const second = checker.check({ claim: "Berlin has about 3.7 million inhabitants.", lang: "en" });
      for (let i = 0; i < 50 && !answerFirst; i++) await tick();
      c.advance(advance); // the first check took this long: 3.5 s (4.5 s) of the second check's 14 s are left
      const one = answerFirst!;
      answerFirst = undefined;
      one();
      assert.equal((await first).status, "web");
      if (sent) {
        for (let i = 0; i < 50 && !answerFirst; i++) await tick();
        answerFirst!();
      }
      const r = await second;
      assert.equal(f.calls.length, sent ? 2 : 1, `advance ${advance}`);
      assert.equal(r.status, sent ? "web" : "error");
      if (!sent) assert.equal(r.summary, "Too many checks in a short time.");
    } finally {
      f.restore();
    }
    assert.equal(lines.join(" | "), sent ? "" : "[fedo:ai] fact-check not sent: the turn came too close to the deadline (0 other checks on the wire)");
  }
});

test("rate limit: log lines carry neither the key nor the organisation id", async (t) => {
  resetProviderMemory();
  const lines: string[] = [];
  const keep = (...args: unknown[]) => void lines.push(args.map((a) => (typeof a === "string" ? a : a instanceof Error ? a.message : JSON.stringify(a) ?? String(a))).join(" "));
  for (const level of ["log", "info", "debug", "warn", "error"] as const) t.mock.method(console, level, keep);
  const leaky = `${TPM} (key ${KEY})`;
  let n = 0;
  const f = installFetch(() => (++n <= 4 ? new Response(JSON.stringify({ error: { message: leaky } }), { status: 429 }) : json({ error: { message: `Incorrect API key provided: ${KEY}. Organization org-AbC123xyz.` } }, 401)));
  try {
    const checker = createFactChecker(openAi, { clock: fakeClock().clock, random: () => 0 });
    assert.equal((await checker.check(req)).status, "error");
    assert.equal((await checker.check({ ...req, claim: "Berlin has about 3.7 million inhabitants." })).status, "error");
  } finally {
    f.restore();
    t.mock.restoreAll();
  }
  assert.ok(lines.length >= 4, `only ${lines.length} log lines`);
  assert.ok(lines.some((l) => l.includes("try again in 396ms")), "the provider's reason is still there");
  for (const l of lines) {
    assert.ok(!l.includes("in organization"), l);
    assert.ok(!/org-[A-Za-z0-9]/.test(l), l);
    assert.ok(!l.includes(KEY) && !l.includes("SECRET"), l);
  }
});

// review 2026-12-10 (Codex): a selection on /article?invite=abc#access_token=xyz sent the invite and the token to the provider
test("the page a claim was seen on: only scheme, host and path reach the provider; no query, fragment or user:password@", async () => {
  const f = installFetch(() => answered());
  try {
    const checker = createFactChecker(config);
    for (const url of ["https://news.example/article?invite=abc#access_token=xyz", "https://user:pw@news.example/article?invite=abc#access_token=xyz", "https://", "ftp://news.example/article"]) {
      assert.equal((await checker.check({ ...req, url })).status, "web", url);
    }
    const bodies = f.calls.map((c) => String(c.init.body));
    const seen = bodies.map((b) => (String(JSON.parse(b).messages[1].content).match(/^Seen at: .*$/m)?.[0] ?? "none"));
    assert.equal(seen.join(" | "), "Seen at: https://news.example/article | Seen at: https://news.example/article | none | none");
    for (const b of bodies) {
      for (const secret of ["invite", "abc", "access_token", "xyz", "user:pw", "pw@"]) assert.equal(b.includes(secret), false, secret);
    }
  } finally {
    f.restore();
  }
});
