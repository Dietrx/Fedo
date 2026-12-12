/**
 * The reader's content filter, the ai side (ai/content-filter.ts): the rule `decide`, the topic categories with and
 * without a cloud answer (including the look-alike posts that must NOT match), the closed word lists, and the hook in
 * ai/enrich.ts through the whole analyzer. Pure and offline: fake fetch only, no test here can reach the network.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { FILTER_KEYS, type AnalysisInput, type FeedItem, type FilterHit, type TopicScore } from "@contracts";
import { ASK_FILTER, compile, decide, FILTER_RULE, hasAny, localFilterHits, questionHits, sexualWords, topicHits, wordsOf } from "../content-filter";
import { wordCount } from "../coverage";
import { createAnalyzer } from "../index";
import { createJevAnalyzer } from "../jev";
import { FILTER_QUESTIONS } from "../questions";
import { installFetch, json, type Call } from "./fake-fetch";

let n = 0;
const post = (text: string, extra: Partial<FeedItem> = {}): AnalysisInput => ({
  kind: "post",
  item: { id: `x:filter-${++n}`, platform: "x", author: { handle: "someone" }, text, hashtags: [], media: [], scrapedAt: 0, ...extra },
});
/** Hits as one short string, so a failing assert prints a line and not an object. */
const show = (hits: readonly FilterHit[]) => hits.map((h) => `${h.key}:${h.provider}`).join(",");
const quietLog = (t: { mock: { method: (o: object, m: "warn", f: () => void) => unknown } }) => t.mock.method(console, "warn", () => {});

const BUNDESTAG = "The Bundestag debates the budget tomorrow.";
const COOKING = "Slow-roasted tomatoes with garlic and basil: put them in the oven for two hours and serve with fresh bread.";
const QUIET = "A quiet morning by the lake with old friends.";

test("decide(): rules alone without a model; with a model `from` alone or `agree` together with the rules", () => {
  for (const key of FILTER_KEYS) {
    const { from, agree } = FILTER_RULE[key];
    assert.equal(decide(key, true, undefined), true, `${key}: no model + rules`);
    assert.equal(decide(key, false, undefined), false, `${key}: no model, no rules`);
    assert.equal(decide(key, false, from), true, `${key}: model at from`);
    assert.equal(decide(key, true, agree), true, `${key}: rules + model at agree`);
    assert.equal(decide(key, true, agree - 0.01), false, `${key}: rules + model just under agree`);
    assert.equal(decide(key, false, from - 0.01), false, `${key}: no rules + model just under from`);
  }
});

test("topicHits without a cloud answer: ONE everyday word never covers (REVIEW 1)", () => {
  const lookAlikes = [
    "Voting is open for the best burger in town.",
    "We declared a war on waste in our office.",
    "Soldier Field parking is full again.",
    "Medical congress in Lyon next week.",
    "Neues Kriegsspiel für den Brettspielabend.",
    "The minister was late again.",
    "Die Ukraine war lange mein Lieblingsreiseziel.",
    "Er war in Gaza und hat Fotos gemacht.",
    COOKING,
  ];
  for (const text of lookAlikes) assert.equal(show(topicHits(post(text))), "", text);
});

test("topicHits without a cloud answer: a closed-list word or two word groups cover, decided by rules", () => {
  const politics = ["The Bundestag debates the budget tomorrow.", "Wahlkampf in Sachsen: die AfD legt zu.", "The Senate voted on the bill last night."];
  for (const text of politics) assert.equal(show(topicHits(post(text))), "politics:rules", text);
  const conflict = ["The ceasefire holds for a third day.", "Krieg in der Ukraine: neue Luftangriffe auf Kiew.", "The war goes on: troops advance near the border."];
  for (const text of conflict) assert.equal(show(topicHits(post(text))), "conflict:rules", text);
});

test("topicHits with a cloud answer: the model covers alone from 0.9, agreeing from 0.5, and can say no", () => {
  const politics = (score: number): TopicScore[] => [{ key: "politics", score }];
  assert.equal(show(topicHits(post(QUIET), politics(0.92))), "politics:model", "the model alone, no political word");
  assert.equal(show(topicHits(post("Voting is open for the best burger in town."), politics(0.55))), "politics:model", "one word group and the model agrees");
  assert.equal(show(topicHits(post(BUNDESTAG), [])), "", "the model read it and said no");
  const others: TopicScore[] = [
    { key: "economy", score: 0.9 },
    { key: "sports", score: 0.8 },
    { key: "health", score: 0.7 },
  ];
  assert.equal(show(topicHits(post(BUNDESTAG), others)), "politics:rules", "a full top-3 list without the key: unknown, the rules stand");
  assert.equal(show(topicHits(post(QUIET), politics(0.89))), "", "model 0.89 alone");

  // A video: its spoken words are not judged, and its cloud topics (read from the transcript) are not used.
  const video: FeedItem = { id: "tiktok:filter-video", platform: "tiktok", author: { handle: "someone" }, text: "watch this", hashtags: [], media: [], scrapedAt: 0 };
  const transcript: AnalysisInput = { kind: "transcript", item: video, transcript: [{ itemId: video.id, text: BUNDESTAG, isFinal: true, t: 1, source: "stt" }] };
  assert.equal(show(topicHits(transcript, politics(0.95))), "");
  assert.equal(show(topicHits(transcript)), "");

  // The reader's own draft and marked text: never.
  for (const kind of ["draft", "selection"] as const) {
    assert.equal(show(topicHits(post(BUNDESTAG, { kind }))), "", kind);
    assert.equal(show(topicHits(post(BUNDESTAG, { kind }), politics(0.99))), "", kind);
    assert.equal(show(localFilterHits(post(BUNDESTAG, { kind }))), "", kind);
  }
  // An article is judged like a post.
  assert.equal(show(topicHits(post(BUNDESTAG, { platform: "web", kind: "article", title: "Budget" }))), "politics:rules");
});

test("the matcher: `~` is a prefix, a plain entry a whole token, a phrase needs neighbours, a hashtag is a token", () => {
  const tokens = (text: string, extra: Partial<FeedItem> = {}) => wordsOf(post(text, extra));
  assert.equal(hasAny(tokens("Die Bundestagswahlen kommen."), compile("bundestagswahl~")), true);
  assert.equal(hasAny(tokens("Die Bundestagswahlen kommen."), compile("bundestagswahl")), false);
  assert.equal(hasAny(tokens("Die AfD legt zu."), compile("afd")), true);
  assert.equal(hasAny(tokens("Die afdx legt zu."), compile("afd")), false);
  assert.equal(hasAny(tokens("Crowds outside Downing Street tonight."), compile("downing street")), true);
  assert.equal(hasAny(tokens("He was downing a street coffee."), compile("downing street")), false);
  assert.equal(hasAny(tokens("", { hashtags: ["#Bundestagswahl"] }), compile("bundestagswahl~")), true);
  assert.equal(hasAny(tokens("", { hashtags: ["Bundestagswahl"] }), compile("bundestagswahl~")), true);
  // Words around `|` are trimmed; the title and quoted text are read too.
  assert.equal(hasAny(tokens("", { title: "Peace talks resume" }), compile("ceasefire~ | peace talks")), true);
  assert.equal(hasAny(tokens("Look at this", { quotedText: "The ceasefire holds." }), compile("ceasefire~")), true);
  // The same through topicHits, where the lexicon alone would not reach 0.75.
  assert.equal(show(topicHits(post("Die AfD legt zu."))), "politics:rules");
  assert.equal(show(topicHits(post("Die afdx legt zu."))), "");
  assert.equal(show(topicHits(post("Crowds outside Downing Street tonight."))), "politics:rules");
});

test("through createAnalyzer({ mode: 'mock' }): `filter` is set by ai/enrich.ts and nothing else moves", async () => {
  const analyzer = createAnalyzer({ mode: "mock" });
  const bundestag = await analyzer.analyze(post(BUNDESTAG));
  assert.deepEqual(bundestag.filter, [{ key: "politics", provider: "rules" }]);

  const cooking = await analyzer.analyze(post(COOKING));
  assert.ok(!("filter" in cooking), "no key when nothing matches");
  const draft = await analyzer.analyze(post(BUNDESTAG, { kind: "draft" }));
  assert.ok(!("filter" in draft), "a draft never");
  const selection = await analyzer.analyze(post(BUNDESTAG, { kind: "selection" }));
  assert.ok(!("filter" in selection), "marked text never");

  // Guard: the filter moves nothing else (signals, level, explanation, topics).
  const again = await analyzer.analyze(post(COOKING));
  const facts = (r: typeof cooking) => JSON.stringify([r.signals, r.overall, r.explanation, r.topics]);
  assert.equal(facts(again), facts(cooking));
  const bundestagAgain = await analyzer.analyze(post(BUNDESTAG));
  assert.equal(facts(bundestagAgain), facts(bundestag));
});

test("fallback: Jev answering HTTP 500 gives the local result with the rules-only filter", async (t) => {
  quietLog(t);
  const down = installFetch(() => new Response("down", { status: 500 }));
  try {
    const result = await createAnalyzer({ mode: "jev", jevApiUrl: "https://example.test/decisions", jevApiKey: "k" }).analyze(post(BUNDESTAG));
    assert.equal(result.source, "local");
    assert.deepEqual(result.filter, [{ key: "politics", provider: "rules" }]);
  } finally {
    down.restore();
  }
});

// ── TIER 2: sexual content and calls to violence (dark in the built tree: ASK_FILTER false) ──────────────────────

test("TIER 2 · sexualWords: the closed list, and what must not match", () => {
  const yes = [
    "new set on my onlyfans tonight",
    "send nudes",
    "#nsfw",
    "Star goes topless in racy shoot",
    "steamy sex scenes in the new series",
    "Nacktbilder geleakt",
    "Erotikmesse in Berlin",
    "free porn",
  ];
  for (const text of yes) assert.equal(sexualWords(post(text)), true, text);
  const no = [
    "love you xxx",
    "this ramen is food porn",
    "#foodporn",
    "nude lipstick shade",
    "sex education in schools",
    "Sex and the City reunion",
    "sexual assault trial begins",
    "nackte Zahlen",
    "I feel naked without my phone",
  ];
  for (const text of no) assert.equal(sexualWords(post(text)), false, text);
  // A hashtag in the item's list counts as a token too; the glue's early look sees the word list.
  assert.equal(sexualWords(post("tonight", { hashtags: ["NSFW"] })), true);
  assert.equal(show(localFilterHits(post("send nudes"))), "sexual:rules");
  assert.equal(show(localFilterHits(post(`${BUNDESTAG} New set on my onlyfans tonight.`))), "politics:rules,sexual:rules");
});

test("TIER 2 · questionHits: the model answers, the 4-word floor, and who decided (REVIEW 5)", () => {
  type Answers = { flt_sexual?: number; flt_violence?: number };
  const hits = (text: string, o: { answers?: Answers; dehumanizing?: number; cloud?: boolean } = {}) => {
    const input = post(text);
    const signals = o.dehumanizing === undefined ? [] : [{ key: "dehumanizing_language" as const, score: o.dehumanizing }];
    return show(questionHits(input, { signals, answers: o.answers, words: wordCount(input), cloud: o.cloud ?? o.answers !== undefined }));
  };
  // sexual
  assert.equal(hits(QUIET, { answers: { flt_sexual: 0.5 } }), "sexual:model");
  assert.equal(hits(QUIET, { answers: { flt_sexual: 0.49 } }), "");
  assert.equal(hits("new set on my onlyfans tonight", { answers: { flt_sexual: 0.2 } }), "sexual:model");
  assert.equal(hits("new set on my onlyfans tonight", { answers: { flt_sexual: 0.19 } }), "");
  assert.equal(hits("look at this", { answers: { flt_sexual: 0.95 } }), "", "a 3-word text: the model answer is ignored");
  assert.equal(hits("free porn"), "sexual:rules", "2 words, no answers: the word list decides");
  // violence
  assert.equal(hits(QUIET, { answers: { flt_violence: 0.7 } }), "violence:model");
  assert.equal(hits(QUIET, { answers: { flt_violence: 0.69 } }), "");
  assert.equal(hits(QUIET, { answers: { flt_violence: 0.3 }, dehumanizing: 0.7 }), "violence:model");
  assert.equal(hits(QUIET, { answers: { flt_violence: 0.1 }, dehumanizing: 0.9 }), "");
  assert.equal(hits(QUIET, { dehumanizing: 0.7, cloud: false }), "violence:rules");
  assert.equal(hits(QUIET, { dehumanizing: 0.7, cloud: true }), "violence:model", "a cloud-fused dehumanising score is not a word list");
  assert.equal(hits(QUIET, { dehumanizing: 0.69 }), "");
  // Never for the reader's own draft or marked text.
  for (const kind of ["draft", "selection"] as const) {
    const input = post("free porn", { kind });
    assert.equal(show(questionHits(input, { signals: [{ key: "dehumanizing_language", score: 0.9 }], answers: { flt_sexual: 0.9, flt_violence: 0.9 }, words: 9, cloud: true })), "", kind);
  }
});

test("TIER 2 · questionHits on a video's transcript: its technique scores include the spoken words, which are not judged, so no violence hit; the item's own words still decide sexual", () => {
  const signals = [{ key: "dehumanizing_language" as const, score: 0.95 }];
  const video = post(QUIET).item;
  const spoken: AnalysisInput = { kind: "transcript", item: video, transcript: [{ itemId: video.id, text: "We will talk about this later today.", isFinal: true, t: 1, source: "stt" }] };
  assert.equal(show(questionHits(spoken, { signals, words: 9, cloud: false })), "", "Local mode");
  assert.equal(show(questionHits(spoken, { signals, words: 9, cloud: true })), "", "Cloud mode");
  assert.equal(show(questionHits({ kind: "post", item: video }, { signals, words: 9, cloud: false })), "violence:rules", "the same scores on the post itself still match");
  const spicy = post("new set on my onlyfans tonight").item;
  assert.equal(show(questionHits({ kind: "transcript", item: spicy, transcript: [] }, { signals, words: 9, cloud: false })), "sexual:rules", "the item's own words");
});

test("TIER 2 · the two questions: keys, anchors, and no word for a motive, a camp or a person", () => {
  assert.deepEqual(Object.keys(FILTER_QUESTIONS), ["flt_sexual", "flt_violence"]);
  const forbidden = ["extrem", "radical", "hate speech", "hateful", "propaganda", "far-right", "far-left", "left-wing", "right-wing", "agenda", "intend", "wants to"];
  for (const [key, q] of Object.entries(FILTER_QUESTIONS)) {
    assert.ok(q.criteria.true.length > 0 && q.criteria.false.length > 0, key);
    assert.ok(q.criteria.true.includes("in any language"), key);
    const words = `${q.instructions}\n${q.criteria.true}\n${q.criteria.false}`.toLowerCase();
    for (const word of forbidden) assert.ok(!words.includes(word), `${key}: ${word}`);
  }
});

// The Jev wire format, as in ai/test/jev-speed.test.ts.
const JEV = "https://example.test/decisions";
const OPENAI = "https://api.openai.com/v1/decisions";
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
const flt = (b: JevBody) => Object.keys(b.questions).filter((k) => k.startsWith("flt_")).join(",");
const THREE = "The council met on Tuesday night. Nobody asked the people on this street. Work starts in the spring.";

test("TIER 2 · request shape: the two questions ride on the whole-post request of posts and articles only", { skip: !ASK_FILTER }, async () => {
  const f = installFetch((_url, init) => answer(init, () => 0.03));
  try {
    const analyzer = createJevAnalyzer(JEV, "k");
    await analyzer.analyze(post(THREE));
    const all = bodies(f.calls);
    assert.equal(all.length, 4, "one whole-post request and one per sentence, as before");
    assert.equal(all.filter(isWhole).map(flt).join("|"), "flt_sexual,flt_violence");
    assert.equal(all.filter((b) => !isWhole(b)).map(flt).join(""), "", "no sentence request asks them");

    f.calls.length = 0;
    await analyzer.analyze(post(THREE, { platform: "web", kind: "article", title: "Council meets", outlet: "Example Post" }));
    assert.equal(bodies(f.calls).filter(isWhole).map(flt).join("|"), "flt_sexual,flt_violence", "an article");

    for (const kind of ["draft", "selection"] as const) {
      f.calls.length = 0;
      await analyzer.analyze(post(THREE, { kind }));
      assert.ok(f.calls.length > 0, kind);
      assert.equal(bodies(f.calls).map(flt).join(""), "", kind);
    }

    f.calls.length = 0;
    const video: FeedItem = { id: "tiktok:filter-shape", platform: "tiktok", author: { handle: "someone" }, text: "watch this", hashtags: [], media: [], scrapedAt: 0 };
    await analyzer.analyze({ kind: "transcript", item: video, transcript: [{ itemId: video.id, text: "Hello and welcome to my kitchen today.", isFinal: true, t: 1, source: "stt" }] });
    assert.ok(f.calls.length > 0);
    assert.equal(bodies(f.calls).map(flt).join(""), "", "a transcript");
  } finally {
    f.restore();
  }
});

test("dark tier: while ASK_FILTER is false no request carries a `flt_` question and the cloud result has no `filter` of its own", { skip: ASK_FILTER }, async () => {
  const f = installFetch((_url, init) => answer(init, () => 0.03));
  try {
    const result = await createJevAnalyzer(JEV, "k").analyze(post(THREE));
    assert.equal(f.calls.length, 4);
    assert.equal(bodies(f.calls).map(flt).join(""), "");
    assert.ok(!("filter" in result));
    f.calls.length = 0;
    await createJevAnalyzer(JEV, "k").analyze(post(THREE, { platform: "web", kind: "article", title: "Council meets" }));
    assert.equal(bodies(f.calls).map(flt).join(""), "", "an article neither");
  } finally {
    f.restore();
  }
});

test("TIER 2 · result: the model's answer gives the sexual cover, and the filter answers move nothing else", { skip: !ASK_FILTER }, async () => {
  const SIX = "A quiet morning by the lake";
  const input = post(SIX);
  const run = async (flt: number) => {
    const f = installFetch((_url, init) => answer(init, (key) => (key === "flt_sexual" || key === "flt_violence" ? flt : 0.03)));
    try {
      return await createAnalyzer({ mode: "jev", jevApiUrl: JEV, jevApiKey: "k" }).analyze(input);
    } finally {
      f.restore();
    }
  };
  const sexualOnly = installFetch((_url, init) => answer(init, (key) => (key === "flt_sexual" ? 0.9 : 0.03)));
  try {
    const result = await createAnalyzer({ mode: "jev", jevApiUrl: JEV, jevApiKey: "k" }).analyze(input);
    assert.equal(result.source, "jev");
    assert.deepEqual(result.filter, [{ key: "sexual", provider: "model" }]);
  } finally {
    sexualOnly.restore();
  }
  const high = await run(0.9);
  const low = await run(0.03);
  assert.equal(show(high.filter ?? []), "sexual:model,violence:model");
  assert.ok(!("filter" in low), "all answers 0.03: no key");
  const rest = (r: typeof low) => JSON.stringify([r.signals, r.overall, r.explanation, r.explanations, r.topics, r.postKind, r.situation]);
  assert.equal(rest(high), rest(low));
});

test("TIER 2 · OpenAI Decisions: the filter answers are sharpened (p^4) before the thresholds", { skip: !ASK_FILTER }, async () => {
  const TEXT = "A quiet morning by the lake with old friends";
  const openAi = (name: string, raw: number) =>
    installFetch((_url, init) => {
      const body = JSON.parse(String(init.body)) as { questions: { name: string }[] };
      return json({ answers: body.questions.map((q) => ({ type: "predicate", name: q.name, probability: q.name === name ? raw : 0.04 })) });
    });
  const cases: [string, number, string][] = [
    ["flt_sexual", 0.84, ""], // 0.84^4 = 0.498
    ["flt_sexual", 0.85, "sexual:model"], // 0.522
    ["flt_violence", 0.91, ""], // 0.686
    ["flt_violence", 0.92, "violence:model"], // 0.716
  ];
  for (const [name, raw, expected] of cases) {
    const f = openAi(name, raw);
    try {
      const result = await createJevAnalyzer(OPENAI, "k").analyze(post(TEXT));
      assert.equal(f.calls.length, 1);
      assert.equal(show(result.filter ?? []), expected, `${name} raw ${raw}`);
    } finally {
      f.restore();
    }
  }
});
