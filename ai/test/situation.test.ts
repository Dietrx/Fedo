/**
 * Contra: the context row (ai/situation.ts, `SITUATION_QUESTIONS` in ai/questions.ts, the whole-post request in ai/jev.ts).
 * The pure rule, the questions, the request shape on both wire formats and the result. Fake fetch only: no test here
 * can reach the network. Every test that needs the questions to be ASKED is skipped when the kill switch is off, so
 * `ASK_SITUATION = false` stays a one-line change with a green suite.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { POST_SITUATIONS, type AdNotice, type AnalysisInput, type FeedItem, type PostKindResult } from "@contracts";
import { createAnalyzer } from "../index";
import { createJevAnalyzer } from "../jev";
import { SITUATION_QUESTIONS } from "../questions";
import { ASK_SITUATION, pickSituation, situationOf, type SituationAnswers } from "../situation";
import { installFetch, json, type Call } from "./fake-fetch";

const JEV = "https://example.test/decisions";
const OPENAI = "https://api.openai.com/v1/decisions";

let n = 0;
const post = (text: string, extra: Partial<FeedItem> = {}): AnalysisInput => ({
  kind: "post",
  item: { id: `x:situation-${++n}`, platform: "x", author: { handle: "someone" }, text, hashtags: [], media: [], scrapedAt: 0, ...extra },
});

const ELECTION = "Polls open at 7am on Thursday for the county council election. Check where your polling station is before you go. Every single vote counts this time.";
const OPEN_AD: AdNotice = { kind: "open", provider: "rules" };
const HUMOUR: PostKindResult = { key: "humour", score: 0.8, provider: "model" };
const low = (top: Partial<SituationAnswers>): SituationAnswers => ({ sit_election: 0.05, sit_fundraising: 0.05, sit_civic_action: 0.05, sit_legal_case: 0.05, ...top });

// ── the pure rule ────────────────────────────────────────────────────────────────────────────────────────────────

test("pickSituation: one clear lead is shown, rounded; a small lead, a low top or a tie is quiet", () => {
  assert.deepEqual(pickSituation(low({ sit_election: 0.9 })), { key: "election", score: 0.9 });
  assert.equal(pickSituation({ sit_election: 0.8, sit_legal_case: 0.7 }), undefined, "lead 0.1");
  assert.deepEqual(pickSituation({ sit_election: 0.85, sit_legal_case: 0.7 }), { key: "election", score: 0.85 }, "lead 0.15 passes with the tolerance");
  assert.equal(pickSituation({ sit_election: 0.69 }), undefined, "under 0.7");
  assert.equal(pickSituation({ sit_election: 0.9, sit_fundraising: 0.9, sit_civic_action: 0.9, sit_legal_case: 0.9 }), undefined, "a tie");
  assert.equal(pickSituation({}), undefined, "no answers");
  assert.deepEqual(pickSituation({ sit_legal_case: 0.876 }), { key: "legal_case", score: 0.88 }, "a missing second counts as 0");
});

test("pickSituation: NaN and missing answers are not ranked", () => {
  assert.deepEqual(pickSituation({ sit_election: 0.9, sit_fundraising: Number.NaN }), { key: "election", score: 0.9 });
  assert.deepEqual(pickSituation({ sit_election: Number.NaN, sit_civic_action: 0.8 }), { key: "civic_action", score: 0.8 });
  assert.equal(pickSituation({ sit_election: Number.NaN, sit_fundraising: Number.POSITIVE_INFINITY }), undefined);
});

test("pickSituation: other thresholds can be passed (the gold run's sweep)", () => {
  assert.deepEqual(pickSituation({ sit_fundraising: 0.6, sit_civic_action: 0.45 }, 0.5, 0.1), { key: "fundraising", score: 0.6 });
  assert.equal(pickSituation({ sit_fundraising: 0.6, sit_civic_action: 0.45 }), undefined, "the defaults stay strict");
});

test("situationOf: only posts and articles with enough words; never a draft, marked text or a transcript", () => {
  const answers = low({ sit_election: 0.9 });
  assert.deepEqual(situationOf(post(ELECTION), answers), { key: "election", score: 0.9 });
  assert.deepEqual(situationOf(post(ELECTION, { kind: "post" }), answers), { key: "election", score: 0.9 });
  assert.deepEqual(situationOf(post(ELECTION, { platform: "web", kind: "article" }), answers), { key: "election", score: 0.9 });
  assert.equal(situationOf(post(ELECTION, { kind: "draft" }), answers), undefined);
  assert.equal(situationOf(post(ELECTION, { kind: "selection" }), answers), undefined);
  const video = post("watch this", { platform: "tiktok" }).item;
  const transcript: AnalysisInput = { kind: "transcript", item: video, transcript: [{ itemId: video.id, text: ELECTION, isFinal: true, t: 3, source: "stt" }] };
  assert.equal(situationOf(transcript, answers), undefined);
  assert.equal(situationOf(post("Vote on Sunday!"), answers), undefined, "a 3-word post");
});

test("situationOf: nothing with humour; no 'fundraising' next to an advertising notice, the other three may stand", () => {
  assert.equal(situationOf(post(ELECTION), low({ sit_election: 0.9 }), { postKind: HUMOUR }), undefined);
  const input = post("Please give what you can, every pound helps the kitchen buy a new van this winter.");
  assert.equal(situationOf(input, low({ sit_fundraising: 0.95 }), { ad: OPEN_AD }), undefined);
  assert.deepEqual(situationOf(input, low({ sit_fundraising: 0.95 })), { key: "fundraising", score: 0.95 }, "without the notice it is shown");
  assert.deepEqual(situationOf(input, low({ sit_election: 0.95 }), { ad: OPEN_AD }), { key: "election", score: 0.95 });
  assert.deepEqual(situationOf(input, low({ sit_legal_case: 0.95 }), { ad: OPEN_AD }), { key: "legal_case", score: 0.95 });
});

// ── the questions ────────────────────────────────────────────────────────────────────────────────────────────────

test("questions: one per situation, in the contract's order, with both anchors", () => {
  assert.deepEqual(
    Object.keys(SITUATION_QUESTIONS),
    POST_SITUATIONS.map((k) => `sit_${k}`),
  );
  for (const [key, q] of Object.entries(SITUATION_QUESTIONS)) {
    assert.equal(q.type, "noul", key);
    assert.ok(q.instructions.trim().length > 0, key);
    assert.ok(q.criteria.true.trim().length > 0 && q.criteria.false.trim().length > 0, key);
    assert.ok(q.criteria.true.includes("in any language"), key);
  }
});

test("questions: wording guard (a situation or what the post does, never a side or an intention)", () => {
  const banned = /\b(wants?|intends?|agenda|propaganda|supporters?|left-wing|right-wing|liar|fake)\b/i;
  for (const [key, q] of Object.entries(SITUATION_QUESTIONS)) {
    for (const text of [q.instructions, q.criteria.true, q.criteria.false]) assert.doesNotMatch(text, banned, key);
  }
});

// ── the request shape on the Jev wire format ─────────────────────────────────────────────────────────────────────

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

const SIT_KEYS = POST_SITUATIONS.map((k) => `sit_${k}`);
const sitKeysIn = (b: JevBody) => Object.keys(b.questions).filter((k) => k.startsWith("sit_"));

test("request: a post's whole request carries all four sit_ questions, its sentence requests none", { skip: !ASK_SITUATION }, async () => {
  const f = installFetch((_url, init) => answer(init, () => 0.03));
  try {
    await createJevAnalyzer(JEV, "k").analyze(post(ELECTION));
    const all = bodies(f.calls);
    const whole = all.filter(isWhole);
    const sentences = all.filter((b) => !isWhole(b));
    assert.deepEqual([whole.length, sentences.length], [1, 3], "one whole-post request and one per sentence, as before");
    assert.deepEqual(sitKeysIn(whole[0]!), SIT_KEYS);
    for (const sentence of sentences) assert.deepEqual(sitKeysIn(sentence), []);
    // The question is sent as written in ai/questions.ts, with both anchors.
    assert.deepEqual(whole[0]!.questions.sit_legal_case, SITUATION_QUESTIONS.sit_legal_case);
  } finally {
    f.restore();
  }
});

test("request: an article carries them too", { skip: !ASK_SITUATION }, async () => {
  const f = installFetch((_url, init) => answer(init, () => 0.03));
  try {
    await createJevAnalyzer(JEV, "k").analyze(post(ELECTION, { platform: "web", kind: "article", title: "Polls open on Thursday", outlet: "Example Post" }));
    const whole = bodies(f.calls).filter(isWhole);
    assert.equal(whole.length, 1);
    assert.deepEqual(sitKeysIn(whole[0]!), SIT_KEYS);
  } finally {
    f.restore();
  }
});

test("request: a transcript, a draft and marked text carry none; a transcript result has no situation", { skip: !ASK_SITUATION }, async () => {
  const f = installFetch((_url, init) => answer(init, (key) => (key === "sit_election" ? 0.95 : 0.03)));
  try {
    const analyzer = createJevAnalyzer(JEV, "k");
    // As jev-speed (9): one finished sentence → one whole request and one sentence request.
    const video = post("my thoughts", { platform: "tiktok" }).item;
    const input: AnalysisInput = {
      kind: "transcript",
      item: video,
      transcript: [{ itemId: video.id, text: "Polls open on Thursday for the county council election, so go and vote.", isFinal: true, t: 3, source: "stt" }],
    };
    const result = await analyzer.analyze(input);
    assert.equal(f.calls.length, 2);
    for (const body of bodies(f.calls)) assert.deepEqual(sitKeysIn(body), []);
    assert.ok(!("situation" in result));

    for (const kind of ["draft", "selection"] as const) {
      f.calls.length = 0;
      const marked = await analyzer.analyze(post(ELECTION, { kind }));
      assert.ok(f.calls.length >= 1, kind);
      for (const body of bodies(f.calls)) assert.deepEqual(sitKeysIn(body), [], kind);
      assert.ok(!("situation" in marked), kind);
    }
  } finally {
    f.restore();
  }
});

// ── the result ───────────────────────────────────────────────────────────────────────────────────────────────────

test("result: a clear sit_election answer gives the situation; nothing else in the result moves", { skip: !ASK_SITUATION }, async () => {
  const shown = installFetch((_url, init) => answer(init, (key) => (key === "sit_election" ? 0.95 : 0.03)));
  try {
    const result = await createJevAnalyzer(JEV, "k").analyze(post(ELECTION));
    assert.deepEqual(result.situation, { key: "election", score: 0.95 });
    assert.ok("postKind" in result, "the postKind key is still always there");
  } finally {
    shown.restore();
  }

  // The SAME input with the sit_ answers at 0.95 and at 0.03 (a technique answer in both, so there is something to compare).
  const input = post(ELECTION);
  const run = async (sit: number) => {
    const f = installFetch((_url, init) => answer(init, (key) => (key.startsWith("sit_") ? (key === "sit_election" ? sit : 0.03) : key === "anger_framing" ? 0.8 : 0.03)));
    try {
      return await createJevAnalyzer(JEV, "k").analyze(input);
    } finally {
      f.restore();
    }
  };
  const high = await run(0.95);
  const quiet = await run(0.03);
  assert.deepEqual(high.situation, { key: "election", score: 0.95 });
  assert.ok(!("situation" in quiet), "nothing leads → no key at all");
  assert.deepEqual(high.signals, quiet.signals);
  assert.deepEqual(high.overall, quiet.overall);
  assert.deepEqual(high.explanation, quiet.explanation);
  assert.deepEqual(high.explanations, quiet.explanations);
  assert.ok(high.explanation, "the comparison is about a real explanation");
  assert.ok("postKind" in high && "postKind" in quiet);
});

// ── the OpenAI Decisions wire format ─────────────────────────────────────────────────────────────────────────────

test("OpenAI: the predicates include the sit_ questions, and their answers are sharpened (raw 0.97 → 0.89, raw 0.9 → nothing)", { skip: !ASK_SITUATION }, async () => {
  const ONE = "Polls open at 7am on Thursday for the county council election in Lindenau";
  const openAi = (election: number) =>
    installFetch((_url, init) => {
      const body = JSON.parse(String(init.body)) as { questions: { name: string }[] };
      return json({ answers: body.questions.map((q) => ({ type: "predicate", name: q.name, probability: q.name === "sit_election" ? election : 0.5 })) });
    });

  let f = openAi(0.97);
  try {
    const result = await createJevAnalyzer(OPENAI, "k").analyze(post(ONE));
    assert.equal(f.calls.length, 1, "a one-sentence post is still one request");
    const names = (JSON.parse(String(f.calls[0]!.init.body)) as { questions: { name: string }[] }).questions.map((q) => q.name);
    assert.ok(names.includes("sit_legal_case"));
    assert.deepEqual(SIT_KEYS.filter((k) => names.includes(k)), SIT_KEYS);
    // 0.97^4 = 0.885 → 0.89; the others 0.5^4 = 0.06.
    assert.deepEqual(result.situation, { key: "election", score: 0.89 });
  } finally {
    f.restore();
  }

  f = openAi(0.9);
  try {
    const result = await createJevAnalyzer(OPENAI, "k").analyze(post(ONE));
    // 0.9^4 = 0.66 < 0.7
    assert.ok(!("situation" in result));
  } finally {
    f.restore();
  }
});

// ── through the whole analyzer ───────────────────────────────────────────────────────────────────────────────────

test("createAnalyzer: Cloud mode carries the situation through every wrapper", { skip: !ASK_SITUATION }, async () => {
  const f = installFetch((_url, init) => answer(init, (key) => (key === "sit_election" ? 0.95 : 0.03)));
  try {
    const result = await createAnalyzer({ mode: "jev", jevApiUrl: JEV, jevApiKey: "k" }).analyze(post(ELECTION));
    assert.equal(result.source, "jev");
    assert.deepEqual(result.situation, { key: "election", score: 0.95 });
  } finally {
    f.restore();
  }
});

test("createAnalyzer: Local mode and a Cloud failure give no situation key (no local guess)", async (t) => {
  const local = await createAnalyzer({ mode: "mock" }).analyze(post(ELECTION));
  assert.ok(!("situation" in local));

  quietLog(t);
  const down = installFetch(() => new Response("down", { status: 500 }));
  try {
    const fallback = await createAnalyzer({ mode: "jev", jevApiUrl: JEV, jevApiKey: "k" }).analyze(post(ELECTION));
    assert.equal(fallback.source, "local");
    assert.ok(!("situation" in fallback));
  } finally {
    down.restore();
  }
});
