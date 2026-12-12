/**
 * The cloud request (ai/jev.ts): fewer requests, a limiter, one retry on a rate limit, the headline, long texts, and the
 * new whole-post answers (advertising, kind, one-sided). Fake fetch only: no test here can reach the network.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { AnalysisInput, FeedItem } from "@contracts";
import { createAnalyzer } from "../index";
import { withEnrichment } from "../enrich";
import { createJevAnalyzer } from "../jev";
import type { Vision } from "../vision";
import { withSlop } from "../with-slop";
import { withVision } from "../with-vision";
import { installFetch, json, type Call } from "./fake-fetch";

const JEV = "https://example.test/decisions";
const OPENAI = "https://api.openai.com/v1/decisions";

let n = 0;
const item = (text: string, extra: Partial<FeedItem> = {}): FeedItem => ({
  id: `x:speed-${++n}`,
  platform: "x",
  author: { handle: "someone" },
  text,
  hashtags: [],
  media: [],
  scrapedAt: 0,
  ...extra,
});
const post = (text: string, extra: Partial<FeedItem> = {}): AnalysisInput => ({ kind: "post", item: item(text, extra) });

interface JevBody {
  state: Record<string, unknown>;
  questions: Record<string, unknown>;
}
const jevBody = (init: RequestInit) => JSON.parse(String(init.body)) as JevBody;
const bodies = (calls: Call[]) => calls.map((c) => jevBody(c.init));
/** The whole-post request is the one that asks about tone; sentence requests ask the technique questions only. */
const isWhole = (b: JevBody) => "humor" in b.questions;

/** A Jev answer: `score(key, body)` for every question that was asked. */
function answer(init: RequestInit, score: (key: string, body: JevBody) => number): Response {
  const body = jevBody(init);
  return json({ answers: Object.fromEntries(Object.keys(body.questions).map((key) => [key, { type: "noul", noul: score(key, body) }])) });
}
const quietLog = (t: { mock: { method: (o: object, m: "warn", f: () => void) => unknown } }) => t.mock.method(console, "warn", () => {});

test("(1) a one-sentence post sends exactly ONE request, and the sentence itself is the quote", async () => {
  const f = installFetch((_url, init) => answer(init, (key) => (key === "anger_framing" ? 0.9 : 0.03)));
  try {
    const result = await createJevAnalyzer(JEV, "k").analyze(post("Nobody asked the people who live on this street about the plan"));
    assert.equal(f.calls.length, 1);
    assert.ok(isWhole(bodies(f.calls)[0]!));
    const anger = result.signals.find((s) => s.key === "anger_framing")!;
    assert.deepEqual([anger.score, anger.evidence], [0.9, "Nobody asked the people who live on this street about the plan"]);
    assert.equal(result.source, "jev");

    // Two sentences: one whole-post request and one per sentence, as before.
    f.calls.length = 0;
    await createJevAnalyzer(JEV, "k").analyze(post("Nobody asked the people on this street. The plan was decided behind closed doors."));
    assert.equal(f.calls.length, 3);
    assert.equal(bodies(f.calls).filter(isWhole).length, 1);
  } finally {
    f.restore();
  }
});

test("(2) a 429 with Retry-After: 1 is retried once and succeeds", async () => {
  let first = true;
  const f = installFetch((_url, init) => {
    if (first) {
      first = false;
      return new Response("rate limited", { status: 429, headers: { "retry-after": "1" } });
    }
    return answer(init, (key) => (key === "fear_framing" ? 0.9 : 0.03));
  });
  try {
    const t0 = Date.now();
    const result = await createJevAnalyzer(JEV, "k").analyze(post("They will take everything from the people of this town"));
    const waited = Date.now() - t0;
    assert.equal(f.calls.length, 2);
    assert.equal(result.source, "jev");
    assert.equal(result.signals.find((s) => s.key === "fear_framing")?.score, 0.9);
    assert.ok(waited >= 900 && waited < 2500, `waited ${waited} ms`);
  } finally {
    f.restore();
  }
});

test("(3) two 429 in a row fall back to the local result; a long or missing Retry-After is capped", async (t) => {
  quietLog(t);
  const f = installFetch(() => new Response("rate limited", { status: 429, headers: { "retry-after": "0" } }));
  try {
    const result = await createJevAnalyzer(JEV, "k").analyze(post("They will take everything from the people of this town"));
    assert.equal(f.calls.length, 2, "one retry, not more");
    assert.equal(result.source, "local");
  } finally {
    f.restore();
  }
  // "Retry-After: 60" must not hold a post for a minute: at most 2 s.
  let first = true;
  const slow = installFetch((_url, init) => {
    if (first) {
      first = false;
      return new Response("rate limited", { status: 429, headers: { "retry-after": "60" } });
    }
    return answer(init, () => 0.03);
  });
  try {
    const t0 = Date.now();
    const result = await createJevAnalyzer(JEV, "k").analyze(post("A quiet morning by the lake with old friends"));
    assert.equal(result.source, "jev");
    assert.ok(Date.now() - t0 < 2600, `waited ${Date.now() - t0} ms`);
  } finally {
    slow.restore();
  }
});

test("(4) 20 parallel analyze calls never have more than 8 requests in flight", async () => {
  let inFlight = 0;
  let most = 0;
  const f = installFetch(async (_url, init) => {
    most = Math.max(most, ++inFlight);
    await new Promise((resolve) => setTimeout(resolve, 5));
    inFlight--;
    return answer(init, () => 0.03);
  });
  try {
    const analyzer = createJevAnalyzer(JEV, "k");
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) => analyzer.analyze(post(`Post number ${i} talks about the weather today. Tomorrow the same people will talk about it again.`))),
    );
    assert.equal(f.calls.length, 60, "20 whole-post requests and 40 sentence requests");
    assert.equal(most, 8);
    assert.ok(results.every((r) => r.source === "jev"));
  } finally {
    f.restore();
  }
});

const LONG_BODY = Array.from({ length: 9 }, (_, i) => `The council met on Tuesday to talk about item ${i + 1} of the long agenda.`).join(" ");

test("(5) the whole-post request asks about advertising and kind; one_sided only for a complete article of 80+ words", async () => {
  const f = installFetch((_url, init) => answer(init, (key) => (key === "one_sided" ? 0.71 : 0.03)));
  try {
    const analyzer = createJevAnalyzer(JEV, "k");
    const run = async (input: AnalysisInput) => {
      f.calls.length = 0;
      const result = await analyzer.analyze(input);
      const all = bodies(f.calls);
      const whole = all.filter(isWhole);
      assert.equal(whole.length, 1);
      for (const key of ["ad_disclosed", "ad_personal", "kind_opinion", "kind_question", "kind_news", "topic_politics", "fear_framing"]) assert.ok(key in whole[0]!.questions, key);
      // Sentence requests carry the technique questions only.
      for (const sentence of all.filter((b) => !isWhole(b))) {
        for (const key of ["ad_disclosed", "kind_opinion", "one_sided", "humor", "topic_politics", "sit_election", "flt_sexual"]) assert.ok(!(key in sentence.questions), key);
      }
      return { asked: "one_sided" in whole[0]!.questions, result };
    };

    const plain = await run(post("The council met on Tuesday. It talked about the long agenda."));
    assert.equal(plain.asked, false);
    assert.equal(plain.result.articleSignals, undefined);

    const article = { platform: "web", kind: "article", title: "Council meets", outlet: "Example Post" } as const;
    const complete = await run(post(LONG_BODY, { ...article, textComplete: true }));
    assert.equal(complete.asked, true);
    assert.deepEqual(complete.result.articleSignals, [{ key: "one_sided_framing", score: 0.71 }]);
    // Not a technique: not in `signals`, not in the level, not in the explanation.
    assert.ok(!complete.result.signals.some((s) => (s.key as string) === "one_sided_framing"));
    assert.equal(complete.result.overall?.level, "none");
    assert.equal(complete.result.explanation, undefined);

    assert.equal((await run(post(LONG_BODY, article))).asked, false, "text was cut or completeness unknown");
    assert.equal((await run(post(LONG_BODY, { ...article, textComplete: false }))).asked, false);
    assert.equal((await run(post("The council met on Tuesday. It talked about the long agenda.", { ...article, textComplete: true }))).asked, false, "under 80 words");
    assert.equal((await run(post(LONG_BODY, { textComplete: true }))).asked, false, "a post is not an article");
  } finally {
    f.restore();
  }

  // Asked but not answered → no entry at all.
  const silent = installFetch((_url, init) => {
    const body = jevBody(init);
    return json({ answers: Object.fromEntries(Object.keys(body.questions).filter((k) => k !== "one_sided").map((k) => [k, { type: "noul", noul: 0.03 }])) });
  });
  try {
    const result = await createJevAnalyzer(JEV, "k").analyze(post(LONG_BODY, { platform: "web", kind: "article", title: "Council meets", textComplete: true }));
    assert.equal(result.articleSignals, undefined);
  } finally {
    silent.restore();
  }
});

test("(6) a 10-sentence text whose technique sits in sentence 9 is not capped; a short text still is", async () => {
  const calm = (i: number) => `The council met on Tuesday to talk about item ${i} of the long agenda.`;
  const NINTH = "People like that have no place among decent folk here.";
  const text = [...Array.from({ length: 8 }, (_, i) => calm(i + 1)), NINTH, calm(10)].join(" ");
  const f = installFetch((_url, init) =>
    answer(init, (key, body) => {
      if (key !== "us_vs_them") return 0.03;
      if (isWhole(body)) return 0.9;
      return String(body.state.post_text).includes("decent folk") ? 0.92 : 0.02;
    }),
  );
  try {
    const analyzer = createJevAnalyzer(JEV, "k");
    const long = await analyzer.analyze(post(text));
    const sentenceCalls = bodies(f.calls).filter((b) => !isWhole(b));
    assert.equal(sentenceCalls.length, 6, "at most six sentence requests");
    // The ninth sentence has no local cue, so it is not among the six that were scored: "not scored" is not "not locatable".
    assert.ok(!sentenceCalls.some((b) => String(b.state.post_text).includes("decent folk")));
    assert.equal(long.signals.find((s) => s.key === "us_vs_them")?.score, 0.9);

    // A sentence the local engine reacts to IS picked, wherever it stands.
    f.calls.length = 0;
    const LOUD = "Imagine your family losing the home you built.";
    await analyzer.analyze(post([...Array.from({ length: 8 }, (_, i) => calm(i + 1)), LOUD, calm(10)].join(" ")));
    const scored = bodies(f.calls).filter((b) => !isWhole(b)).map((b) => String(b.state.post_text));
    assert.equal(scored.length, 6);
    assert.ok(scored.includes(LOUD), scored.join(" | "));
    assert.deepEqual(scored.slice(0, 5), Array.from({ length: 5 }, (_, i) => calm(i + 1)), "the rest in reading order, earlier sentences first on a tie");

    // Every sentence scored and none shows it → the old cap still applies (0.02 + 0.35).
    f.calls.length = 0;
    const short = await analyzer.analyze(post([calm(1), calm(2), calm(3)].join(" ")));
    assert.equal(bodies(f.calls).filter((b) => !isWhole(b)).length, 3);
    assert.equal(short.signals.find((s) => s.key === "us_vs_them")?.score, 0.37);
  } finally {
    f.restore();
  }
});

test("(7) the headline is in the state and in the sentence list, and not doubled when the text starts with it", async () => {
  const TITLE = "They are destroying everything we built";
  const f = installFetch((_url, init) => answer(init, () => 0.03));
  try {
    const analyzer = createJevAnalyzer(JEV, "k");
    await analyzer.analyze(post("Tell me what you think about the new policy. I am curious about your view.", { platform: "reddit", title: TITLE, outlet: "r/town" }));
    let all = bodies(f.calls);
    const whole = all.find(isWhole)!;
    assert.equal(whole.state.headline, TITLE);
    assert.deepEqual(Object.keys(whole.state).slice(0, 4), ["platform", "author", "headline", "post_text"]);
    assert.deepEqual(all.filter((b) => !isWhole(b)).map((b) => b.state.post_text), [TITLE, "Tell me what you think about the new policy.", "I am curious about your view."]);

    // The web scraper puts the headline at the start of the text: scored once, not twice.
    f.calls.length = 0;
    await analyzer.analyze(post(`${TITLE}.  The mayor said the plan would go ahead next year.`, { platform: "web", kind: "article", title: "They are  DESTROYING everything we built" }));
    all = bodies(f.calls);
    assert.ok(!("headline" in all.find(isWhole)!.state));
    assert.deepEqual(all.filter((b) => !isWhole(b)).map((b) => b.state.post_text), [`${TITLE}.`, "The mayor said the plan would go ahead next year."]);

    // A title and an empty body (a Reddit link post) is a one-sentence post: one request, and enough words to assess.
    f.calls.length = 0;
    const result = await createAnalyzer({ mode: "jev", jevApiUrl: JEV, jevApiKey: "k" }).analyze(post("", { platform: "reddit", title: TITLE }));
    assert.equal(f.calls.length, 1);
    assert.equal(bodies(f.calls)[0]!.state.headline, TITLE);
    assert.equal(result.coverage, "full");
  } finally {
    f.restore();
  }

  // A transcript's sentence list: the post's own sentences (here the headline; "watch this" is too short) and the
  // finished spoken sentences, nothing else (2026-12-10: before, the post's own words were left out, see (11)).
  const g = installFetch((_url, init) => answer(init, () => 0.03));
  try {
    const video = item("watch this", { platform: "tiktok", title: TITLE });
    await createJevAnalyzer(JEV, "k").analyze({ kind: "transcript", item: video, transcript: [{ itemId: video.id, text: "Hello and welcome to my kitchen.", isFinal: true, t: 1, source: "stt" }] });
    assert.deepEqual(bodies(g.calls).filter((b) => !isWhole(b)).map((b) => b.state.post_text), [TITLE, "Hello and welcome to my kitchen."]);
  } finally {
    g.restore();
  }
});

test("(8) OpenAI answers are sharpened: ad_personal 0.8 raw → 0.41 → no hidden notice", async () => {
  const SERUM = "Honestly this serum is the only thing that helped my skin and you can get it in their shop";
  const openAi = (personal: number, kind = 0.04) =>
    installFetch((_url, init) => {
      const body = JSON.parse(String(init.body)) as { questions: { name: string }[] };
      const p = (name: string) => (name === "commercial_persuasion" ? 0.99 : name === "ad_personal" ? personal : name === "kind_opinion" ? kind : 0.04);
      return json({ answers: body.questions.map((q) => ({ type: "predicate", name: q.name, probability: p(q.name) })) });
    });

  let f = openAi(0.8, 0.8);
  try {
    const result = await createJevAnalyzer(OPENAI, "k").analyze(post(SERUM));
    assert.equal(f.calls.length, 1);
    assert.deepEqual(result.ad, { kind: "open", provider: "rules" });
    // kind_opinion 0.8 raw is 0.41 after sharpening as well; advertising names the kind anyway.
    assert.equal(result.postKind?.key, "advertising");
  } finally {
    f.restore();
  }

  f = openAi(0.97);
  try {
    const result = await createJevAnalyzer(OPENAI, "k").analyze(post(SERUM));
    assert.equal(result.ad?.kind, "hidden");
    assert.equal(result.ad?.provider, "model");
  } finally {
    f.restore();
  }

  // Jev's own probabilities are calibrated and stay as they are: 0.8 is over the line there.
  const jev = installFetch((_url, init) => answer(init, (key) => (key === "commercial_persuasion" ? 0.99 : key === "ad_personal" ? 0.8 : 0.04)));
  try {
    const result = await createJevAnalyzer(JEV, "k").analyze(post(SERUM));
    assert.equal(result.ad?.kind, "hidden");
  } finally {
    jev.restore();
  }

  // Tone stays raw on OpenAI (humor 0.8 counts); a kind answer of 0.8 raw does not name a kind.
  const tone = installFetch((_url, init) => {
    const body = JSON.parse(String(init.body)) as { questions: { name: string }[] };
    return json({ answers: body.questions.map((q) => ({ type: "predicate", name: q.name, probability: q.name === "kind_news" ? 0.8 : 0.04 })) });
  });
  try {
    const result = await createJevAnalyzer(OPENAI, "k").analyze(post("The council met on Tuesday and talked about the long agenda"));
    assert.equal(result.postKind, undefined);
    assert.ok("postKind" in result, "the analyzer decided: no clear kind");
  } finally {
    tone.restore();
  }
});

test("(9) a transcript with exactly ONE finished sentence still sends TWO requests and returns one timeline event", async () => {
  const f = installFetch((_url, init) => answer(init, (key) => (key === "fear_framing" ? 0.97 : 0.03)));
  try {
    const video = item("my thoughts", { platform: "tiktok" });
    const input: AnalysisInput = {
      kind: "transcript",
      item: video,
      transcript: [{ itemId: video.id, text: "They are coming for your children and nobody will stop them.", isFinal: true, t: 3, source: "stt" }],
    };
    const result = await createJevAnalyzer(JEV, "k").analyze(input);
    assert.equal(f.calls.length, 2);
    const all = bodies(f.calls);
    assert.equal(all.filter(isWhole).length, 1);
    assert.equal(all.find((b) => !isWhole(b))!.state.post_text, "They are coming for your children and nobody will stop them.");
    assert.equal(result.timeline?.length, 1);
    assert.deepEqual([result.timeline![0]!.t, result.timeline![0]!.key], [3, "fear_framing"]);
  } finally {
    f.restore();
  }
});

test("every analyzer fills the new fields: the model's 'no clear kind' is not overruled by the local rules", async (t) => {
  const OPINION = "I think the new library design is a mistake and it will cost us dearly";
  // Local mode: rules.
  const local = await createAnalyzer({ mode: "mock" }).analyze(post(OPINION));
  assert.deepEqual(local.postKind, { key: "opinion", score: 0.6, provider: "rules" });
  for (const key of ["ad", "link", "weakSignal", "articleSignals"] as const) assert.ok(!(key in local), `${key} is left out, not undefined`);

  // Cloud: opinion 0.7 against news 0.6 is no clear lead → no kind, and no key either.
  const f = installFetch((_url, init) => answer(init, (key) => (key === "kind_opinion" ? 0.7 : key === "kind_news" ? 0.6 : 0.03)));
  try {
    const cloud = await createAnalyzer({ mode: "jev", jevApiUrl: JEV, jevApiKey: "k" }).analyze(post(OPINION));
    assert.equal(cloud.source, "jev");
    assert.ok(!("postKind" in cloud));
  } finally {
    f.restore();
  }

  // Cloud unreachable → the local result, with the rule-only fields.
  quietLog(t);
  const down = installFetch(() => new Response("down", { status: 500 }));
  try {
    const fallback = await createAnalyzer({ mode: "jev", jevApiUrl: JEV, jevApiKey: "k" }).analyze(post(OPINION));
    assert.equal(fallback.source, "local");
    assert.equal(fallback.postKind?.key, "opinion");
  } finally {
    down.restore();
  }

  // The link verdict and the advertising notice arrive in every mode; a draft gets none of them.
  const scam = "🚀 $PEPE airdrop is LIVE! Claim your free tokens now, only 24 hours left 👉 https://bit.ly/3xYzAbc";
  const mock = createAnalyzer({ mode: "mock" });
  assert.equal((await mock.analyze(post(scam))).link?.action, "block");
  assert.equal((await mock.analyze(post("This changed my skin in 2 weeks 😍 Use my code GLOW20 for 20% off, link in bio!"))).ad?.kind, "hidden");
  const draft = await mock.analyze(post(`${scam} Use my code GLOW20 for 20% off`, { kind: "draft" }));
  for (const key of ["ad", "postKind", "link", "weakSignal"] as const) assert.ok(!(key in draft), key);
});

test("(10) Contra round 2: the slop question rides on the whole-post request only; the request count per post is unchanged", async () => {
  const f = installFetch((_url, init) => answer(init, (key, body) => (key === "possible_ai_slop" && isWhole(body) ? 0.9 : 0.03)));
  try {
    const analyzer = createJevAnalyzer(JEV, "k");
    // Two stock phrases in three sentences: the local rules label it, so the cloud answer is not scaled down.
    const result = await analyzer.analyze(post("In today's fast-paced world nobody has time. Unlock your potential with one habit. It takes five minutes a day."));
    const all = bodies(f.calls);
    const whole = all.filter(isWhole);
    const sentences = all.filter((b) => !isWhole(b));
    assert.deepEqual([all.length, whole.length, sentences.length], [4, 1, 3], "one whole-post request and one per sentence, as before");
    const question = whole[0]!.questions.possible_ai_slop as { instructions: string; criteria: { true: string; false: string } };
    assert.match(question.instructions, /^Is this a low-effort template post/);
    assert.match(question.instructions, /Judge only the form of the text\. Ignore the author field\.$/);
    assert.match(question.criteria.true, /^In any language, at least two of these/);
    assert.match(question.criteria.false, /Do not guess who or what wrote the text; judge only its form\.$/);
    for (const sentence of sentences) {
      assert.ok(!("possible_ai_slop" in sentence.questions), "no sentence request asks the slop question");
      assert.ok("fear_framing" in sentence.questions && "engagement_bait" in sentence.questions, "the other technique questions are still asked");
      assert.equal(Object.keys(sentence.questions).length, Object.keys(whole[0]!.questions).filter((k) => !k.startsWith("topic_") && !k.startsWith("ad_") && !k.startsWith("kind_") && !k.startsWith("sit_") && !k.startsWith("flt_") && !["humor", "sarcasm", "targets_group", "possible_ai_slop"].includes(k)).length);
    }
    // No sentence was asked, so nothing caps the whole-post answer (it used to be capped at sentence score + 0.35).
    const slop = result.signals.find((s) => s.key === "possible_ai_slop")!;
    assert.equal(slop.score, 0.9);

    // Through the whole analyzer: the notice is attached. One stock phrase alone is no rules label; with the model's
    // yes (0.9 × 0.945, the local 0.45 leaves it nearly whole) it is a label worded as the model's estimate.
    f.calls.length = 0;
    const whole2 = createAnalyzer({ mode: "jev", jevApiUrl: JEV, jevApiKey: "k" });
    const estimated = await whole2.analyze(post("This phone is a game-changer for my mother and her tired eyes."));
    assert.equal(f.calls.length, 1, "a one-sentence post is still one request");
    assert.equal(estimated.signals.find((s) => s.key === "possible_ai_slop")!.score, 0.85);
    assert.deepEqual(estimated.slop, { level: "label", ai: false, reasons: ["stock_phrase"], quotes: ["game-changer"], provider: "model" });
    const labelled = await whole2.analyze(post("In today's fast-paced world nobody has time. Unlock your potential with one habit."));
    assert.equal(labelled.slop?.provider, "rules");

    // A video: no timeline event for the slop form signal, and the sentence memo never holds its answer.
    f.calls.length = 0;
    const id = "tiktok:slop-video";
    const chunk = (text: string, t: number) => ({ itemId: id, text, isFinal: true, t, source: "stt" as const });
    const video = await analyzer.analyze({
      kind: "transcript",
      item: item("", { id, platform: "tiktok" }),
      transcript: [chunk("In today's fast-paced world nobody has time.", 1), chunk("Unlock your potential with one habit.", 4)],
    });
    assert.ok(bodies(f.calls).filter((b) => !isWhole(b)).every((b) => !("possible_ai_slop" in b.questions)));
    assert.ok(!(video.timeline ?? []).some((e) => e.key === "possible_ai_slop"));
  } finally {
    f.restore();
  }
});

// ── a video post: the post's own words next to the video (2026-12-10) ─────────────────────────────────────────

const CAPTION_LOUD = "Nobody in this town is safe anymore.";
const CAPTION = `${CAPTION_LOUD} We filmed it from the balcony.`;
const CALM_SPEECH = ["This is the market square on a sunny day.", "The stalls open at eight and close at noon."];
/** fear_framing: 0.9 for the whole request, 0.92 for the caption's loud sentence alone, 0.02 for every other sentence. */
const captionFear = (key: string, body: JevBody) => (key !== "fear_framing" ? 0.03 : isWhole(body) ? 0.9 : String(body.state.post_text).includes("safe anymore") ? 0.92 : 0.02);
const said = (itemId: string, text: string, t: number) => ({ itemId, text, isFinal: true, t, source: "stt" as const });
const sentenceTexts = (calls: Call[]) => bodies(calls).filter((b) => !isWhole(b)).map((b) => String(b.state.post_text));

test("(11) a video: a technique only in the post's own words is not capped by calm speech; the caption's sentences are shared with the post analysis", async () => {
  const f = installFetch((_url, init) => answer(init, captionFear));
  try {
    const analyzer = createJevAnalyzer(JEV, "k");
    const video = item(CAPTION, { platform: "tiktok", media: [{ type: "video", url: "blob:x" }] });
    const calm = CALM_SPEECH.map((text, i) => said(video.id, text, 1 + 4 * i));

    // Before the video is heard: the post analysis shows it (one whole request and one per sentence, as before).
    const before = await analyzer.analyze({ kind: "post", item: video });
    assert.equal(before.signals.find((s) => s.key === "fear_framing")?.score, 0.9);
    assert.deepEqual(sentenceTexts(f.calls), [CAPTION_LOUD, "We filmed it from the balcony."]);

    // Two calm spoken sentences are final: the caption's technique stays (it used to be capped at 0.02 + 0.35 = 0.37).
    f.calls.length = 0;
    const heard = await analyzer.analyze({ kind: "transcript", item: video, transcript: calm });
    const fear = heard.signals.find((s) => s.key === "fear_framing")!;
    assert.equal(fear.score, 0.9);
    assert.equal(fear.evidence, CAPTION_LOUD);
    // The located sentence is the post's own text: marked as "text" (with offsets), not as "spoken".
    assert.deepEqual(fear.spans, [{ quote: CAPTION_LOUD, field: "text", precision: "sentence", provider: "model", start: 0, end: CAPTION_LOUD.length }]);
    // The caption's sentences were asked by the post analysis: the transcript pays for its whole request and the spoken sentences only.
    assert.deepEqual(sentenceTexts(f.calls), CALM_SPEECH);
    assert.equal(f.calls.length, 3);

    // The next update: the whole transcript and the ONE new spoken sentence, never the caption again.
    f.calls.length = 0;
    const next = await analyzer.analyze({ kind: "transcript", item: video, transcript: [...calm, said(video.id, "Fresh bread comes in every morning.", 9)] });
    assert.deepEqual(sentenceTexts(f.calls), ["Fresh bread comes in every morning."]);
    assert.equal(f.calls.length, 2);
    assert.equal(next.signals.find((s) => s.key === "fear_framing")?.score, 0.9);
  } finally {
    f.restore();
  }
});

test("(12) a video: the caption is paid once per item, a long caption is not 'every sentence scored', a failed sentence request means no cap", async () => {
  // Transcript first, no post analysis: the first update asks the caption's sentences, later updates do not.
  const f = installFetch((_url, init) => answer(init, captionFear));
  try {
    const analyzer = createJevAnalyzer(JEV, "k");
    const video = item(CAPTION, { platform: "tiktok" });
    const calm = CALM_SPEECH.map((text, i) => said(video.id, text, 1 + 4 * i));
    const first = await analyzer.analyze({ kind: "transcript", item: video, transcript: calm });
    assert.deepEqual(sentenceTexts(f.calls), [CAPTION_LOUD, "We filmed it from the balcony.", ...CALM_SPEECH]);
    assert.equal(first.signals.find((s) => s.key === "fear_framing")?.score, 0.9);
    f.calls.length = 0;
    await analyzer.analyze({ kind: "transcript", item: video, transcript: [...calm, said(video.id, "Fresh bread comes in every morning.", 9)] });
    assert.deepEqual(sentenceTexts(f.calls), ["Fresh bread comes in every morning."]);
  } finally {
    f.restore();
  }

  // A ten-sentence caption: six of its sentences are scored, so "no sentence shows it" proves nothing → no cap.
  const calmLine = (i: number) => `The council met on Tuesday to talk about item ${i} of the long agenda.`;
  const NINTH = "People like that have no place among decent folk here.";
  const long = installFetch((_url, init) =>
    answer(init, (key, body) => (key !== "us_vs_them" ? 0.03 : isWhole(body) ? 0.9 : String(body.state.post_text).includes("decent folk") ? 0.92 : 0.02)),
  );
  try {
    const video = item([...Array.from({ length: 8 }, (_, i) => calmLine(i + 1)), NINTH, calmLine(10)].join(" "), { platform: "tiktok" });
    const result = await createJevAnalyzer(JEV, "k").analyze({ kind: "transcript", item: video, transcript: CALM_SPEECH.map((text, i) => said(video.id, text, 1 + 4 * i)) });
    const asked = sentenceTexts(long.calls);
    assert.equal(asked.length, 6 + 2, "six of the caption's sentences and both spoken ones");
    assert.ok(!asked.some((s) => s.includes("decent folk")));
    assert.equal(result.signals.find((s) => s.key === "us_vs_them")?.score, 0.9);
  } finally {
    long.restore();
  }

  // The caption's sentence request fails: "not locatable" cannot be told from "not measured" → no cap at all, as before.
  const failing = installFetch((_url, init) => {
    const body = jevBody(init);
    if (!isWhole(body) && String(body.state.post_text).includes("safe anymore")) return new Response("boom", { status: 500 });
    return answer(init, captionFear);
  });
  try {
    const video = item(CAPTION, { platform: "tiktok" });
    const result = await createJevAnalyzer(JEV, "k").analyze({ kind: "transcript", item: video, transcript: CALM_SPEECH.map((text, i) => said(video.id, text, 1 + 4 * i)) });
    assert.equal(result.source, "jev");
    assert.equal(result.signals.find((s) => s.key === "fear_framing")?.score, 0.9);
  } finally {
    failing.restore();
  }

  // Every sentence of a short caption and of the speech scored, none shows the technique → the cap still applies.
  const nowhere = installFetch((_url, init) => answer(init, (key, body) => (key !== "anger_framing" ? 0.03 : isWhole(body) ? 0.9 : 0.02)));
  try {
    const video = item(CAPTION, { platform: "tiktok" });
    const result = await createJevAnalyzer(JEV, "k").analyze({ kind: "transcript", item: video, transcript: CALM_SPEECH.map((text, i) => said(video.id, text, 1 + 4 * i)) });
    assert.equal(result.signals.find((s) => s.key === "anger_framing")?.score, 0.37);
  } finally {
    nowhere.restore();
  }
});

// ── review round ─────────────────────────────────────────────────────────────────────────────────────────────

/** Answers one tick later, so the two passes of the vision wrapper overlap as they do against a real endpoint. */
const delayed = (init: RequestInit, score: (key: string, body: JevBody) => number, ms = 15): Promise<Response> =>
  new Promise((resolve) => setTimeout(() => resolve(answer(init, score)), ms));
const stubVision = (text: string): Vision => ({
  look: async () => ({ text, description: "a poster", synthetic: 0.05, seen: 1 }),
});

test("(review) a post whose picture holds text: the second pass does not pay the sentence requests again", async () => {
  const f = installFetch((_url, init) => delayed(init, (key) => (key === "anger_framing" ? 0.7 : 0.03)));
  try {
    const analyzer = withVision(withEnrichment(createJevAnalyzer(JEV, "k")), stubVision("Nobody in this town was asked about the new road"), { waitMs: 2_000 });
    const text = "The council met on Monday night. Nobody asked the people on this street. The plan was decided behind closed doors. Work starts in the spring.";
    const result = await analyzer.analyze(post(text, { media: [{ type: "image", url: "https://example.org/poster.jpg" }] }));
    assert.equal(result.source, "combined");
    const sent = bodies(f.calls);
    // 1 whole post + 4 sentences, then 1 whole post with the picture's words + that ONE new sentence (was 11).
    assert.equal(sent.length, 7, JSON.stringify(sent.map((b) => b.state)));
    const states = sent.map((b) => JSON.stringify(b.state));
    assert.equal(new Set(states).size, states.length, "no state is sent twice");
    assert.equal(sent.filter(isWhole).length, 2);
  } finally {
    f.restore();
  }
});

test("(review) a failed sentence request is not remembered: the next analysis of the post asks again", async (t) => {
  quietLog(t);
  let failSentences = true;
  const f = installFetch((_url, init) => {
    if (!isWhole(jevBody(init)) && failSentences) return new Response("boom", { status: 500 });
    return answer(init, () => 0.03);
  });
  try {
    const analyzer = createJevAnalyzer(JEV, "k");
    const input = post("The council met on Monday night. Nobody asked the people on this street.");
    await analyzer.analyze(input);
    assert.equal(f.calls.length, 3);
    failSentences = false;
    await analyzer.analyze(input);
    assert.equal(f.calls.length, 6, "whole post + both sentences again");
    // Now the answers are known: a third analysis pays for the whole post only.
    await analyzer.analyze(input);
    assert.equal(f.calls.length, 7);
  } finally {
    f.restore();
  }
});

test("(review) 60 posts in between do not push a video's sentence memo out", async () => {
  const f = installFetch((_url, init) => answer(init, () => 0.03));
  try {
    const analyzer = createJevAnalyzer(JEV, "k");
    const video = item("watch this", { platform: "tiktok" });
    const chunk = (text: string, t: number) => ({ itemId: video.id, text, isFinal: true, t, source: "stt" as const });
    const first = [chunk("Hello and welcome to my kitchen today.", 1), chunk("We are making a simple tomato soup.", 4)];
    await analyzer.analyze({ kind: "transcript", item: video, transcript: first });
    for (let i = 0; i < 60; i++) await analyzer.analyze(post(`Post number ${i} about the weather in the valley. It rained again all day long.`));
    f.calls.length = 0;
    await analyzer.analyze({ kind: "transcript", item: video, transcript: [...first, chunk("Chop two onions and fry them gently.", 8)] });
    // The whole transcript and the ONE new sentence; the two known sentences are not paid again.
    assert.deepEqual(bodies(f.calls).filter((b) => !isWhole(b)).map((b) => b.state.post_text), ["Chop two onions and fry them gently."]);
    assert.equal(f.calls.length, 2);
  } finally {
    f.restore();
  }
});

test("(review) answers outside 0..1 are clamped: no signal score leaves 0..1", async () => {
  const f = installFetch((_url, init) => answer(init, (key) => (key === "humor" ? 1.8 : key === "fear_framing" ? 0.9 : key === "anger_framing" ? 1.7 : key === "us_vs_them" ? -0.4 : 0.03)));
  try {
    const result = await createJevAnalyzer(JEV, "k").analyze(post("They will take everything from the people of this town"));
    for (const s of result.signals) assert.ok(s.score >= 0 && s.score <= 1, `${s.key} ${s.score}`);
  } finally {
    f.restore();
  }
  const g = installFetch((_url, init) => {
    const body = JSON.parse(String(init.body)) as { questions: { name: string }[] };
    return json({ answers: body.questions.map((q) => ({ type: "predicate", name: q.name, probability: q.name === "humor" ? 1.8 : q.name === "fear_framing" ? 0.99 : 0.04 })) });
  });
  try {
    const result = await createJevAnalyzer(OPENAI, "k").analyze(post("They will take everything from the people of this town"));
    for (const s of result.signals) assert.ok(s.score >= 0 && s.score <= 1, `${s.key} ${s.score}`);
  } finally {
    g.restore();
  }
});

test("(review) the slop cover is a rule verdict: a model's slop estimate gives the chip at most, never the cover", async () => {
  const KETTLE = "Here's how I make tea faster every morning. The kettle I use: https://amzn.to/4abc";
  const cloud = () => withSlop(withEnrichment(createJevAnalyzer(JEV, "k")));
  const f = installFetch((_url, init) => answer(init, (key) => (key === "possible_ai_slop" ? 0.9 : 0.03)));
  try {
    const result = await cloud().analyze(post(KETTLE));
    assert.ok((result.signals.find((s) => s.key === "possible_ai_slop")?.score ?? 0) >= 0.6, "the fused score is over the line");
    assert.equal(result.link, undefined);
    assert.equal(result.slop?.provider, "model");
    assert.equal(result.slop?.level, "label");

    // A post the RULES label, with an affiliate link: the cover, whatever the model says about it.
    const LISTICLE = "In today's fast-paced world, here are 7 habits that will unlock your potential. The book: https://amzn.to/4abc";
    for (const analyzer of [cloud(), createAnalyzer({ mode: "mock" })]) {
      const labelled = await analyzer.analyze(post(LISTICLE));
      assert.deepEqual([labelled.link?.action, labelled.link?.kind, labelled.link?.reasons], ["block", "slop", ["affiliate_link"]]);
      assert.equal(labelled.slop?.level, "collapse");
      assert.equal(labelled.slop?.provider, "rules");
    }
  } finally {
    f.restore();
  }
  const quiet = installFetch((_url, init) => answer(init, () => 0.03));
  try {
    const labelled = await cloud().analyze(post("In today's fast-paced world, here are 7 habits that will unlock your potential. The book: https://amzn.to/4abc"));
    assert.equal(labelled.link?.kind, "slop");
  } finally {
    quiet.restore();
  }
});
