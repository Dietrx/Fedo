import { test } from "node:test";
import assert from "node:assert/strict";
import type { AnalyzerConfig } from "@contracts";
import { citations, createFactChecker, MAX_CLAIM, parseAnswer, tidySummary } from "../factcheck";
import { blackHole, chat, cite, hang, installFetch, json } from "./fake-fetch";

const OR = "https://openrouter.test/api/v1/chat/completions";
const config: AnalyzerConfig = { mode: "jev", factCheckApiUrl: OR, factCheckApiKey: "test-key" };
const ANSWER = '{"verdict":"supported","confidence":0.8,"summary":"Official statistics confirm the figure."}';
const req = { claim: "Germany's unemployment rate was 6.3 percent in 2024.", lang: "en" };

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
  for (const handler of [() => json({ error: { message: "rate limited" } }, 429), () => Promise.reject(new TypeError("fetch failed")), () => new Response("not json")]) {
    const f = installFetch(handler);
    try {
      const r = await createFactChecker(config).check(req);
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
