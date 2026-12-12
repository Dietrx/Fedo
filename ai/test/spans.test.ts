/**
 * Contra round 2: `Signal.spans`, the exact words a technique was found in (for the marks in the post text).
 * Local engine, the cloud path and the chat path; fake fetch only, no test here can reach the network.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { AnalysisInput, FeedItem, Signal, TextSpan } from "@contracts";
import { CASES } from "../dev/cases";
import { scoreSignals } from "../engine";
import { createJevAnalyzer } from "../jev";
import { createLlmAnalyzer } from "../llm";
import { buildSegments } from "../state";
import { chat, installFetch, json } from "./fake-fetch";

let n = 0;
const item = (text: string, extra: Partial<FeedItem> = {}): FeedItem => ({
  id: `x:span-${++n}`,
  platform: "x",
  author: { handle: "someone" },
  text,
  hashtags: [],
  media: [],
  scrapedAt: 0,
  ...extra,
});
const post = (text: string, extra: Partial<FeedItem> = {}): AnalysisInput => ({ kind: "post", item: item(text, extra) });
const signal = (signals: Signal[], key: Signal["key"]) => signals.find((s) => s.key === key)!;
const brief = (spans: TextSpan[] | undefined) => (spans ?? []).map((s) => `${s.field}:${s.quote}`);

/** The texts a span of this field can come from, as the engine saw them. */
const fieldTexts = (input: AnalysisInput, field: TextSpan["field"]) => buildSegments(input).filter((s) => s.field === field).map((s) => s.text);

function checkSpan(input: AnalysisInput, span: TextSpan, where: string): void {
  const texts = fieldTexts(input, span.field);
  assert.ok(texts.some((text) => text.includes(span.quote)), `${where}: quote ${JSON.stringify(span.quote)} not in field ${span.field}`);
  assert.ok(texts.some((text) => text.includes(`${span.before ?? ""}${span.quote}${span.after ?? ""}`)), `${where}: context around ${JSON.stringify(span.quote)}`);
  assert.ok((span.before ?? "").length <= 16 && (span.after ?? "").length <= 16, where);
  assert.equal(span.quote, span.quote.trim(), where);
  assert.ok(!span.quote.includes("…"), where);
  if (span.start !== undefined) {
    assert.ok(span.end !== undefined && span.end > span.start, where);
    assert.ok(texts.some((text) => text.slice(span.start, span.end) === span.quote), `${where}: offsets ${span.start}-${span.end}`);
  }
  if (span.field === "text") assert.ok(input.item.text.includes(span.quote), where);
}

test("(1) eval cases that fire a lexicon cue: every span is verbatim, offsets and context fit the field text", () => {
  let cases = 0;
  let spans = 0;
  for (const c of CASES) {
    const input: AnalysisInput = { kind: "post", item: c.item };
    const signals = scoreSignals(input);
    const all = signals.flatMap((s) => s.spans ?? []);
    if (!all.length) continue;
    cases++;
    for (const s of signals) {
      for (const span of s.spans ?? []) {
        spans++;
        checkSpan(input, span, `${c.item.id} ${s.key}`);
        assert.deepEqual([span.precision, span.provider], ["phrase", "rules"]);
        assert.ok(span.start !== undefined, "a rules span always has offsets");
      }
    }
  }
  assert.ok(cases >= 12, `${cases} cases with spans`);
  assert.ok(spans >= 30, `${spans} spans`);
});

test("(2) a headline hit is field 'title', a quoted-post hit 'quoted', a hit only in extra hashtags has no span", () => {
  const calm = "A quiet evening at the harbour with fish and chips.";
  const headline = post(calm, { title: "Parliament votes on the budget tonight" });
  const title = signal(scoreSignals(headline), "political_content");
  assert.deepEqual(brief(title.spans), ["title:Parliament", "title:votes"]);
  assert.deepEqual([title.spans![0]!.start, title.spans![0]!.end, title.spans![0]!.before, title.spans![0]!.after], [0, 10, "", " votes on the bu"]);
  for (const span of title.spans!) checkSpan(headline, span, "title");

  const quoting = post(calm, { quotedText: "The government announced new elections for the parliament" });
  const quoted = signal(scoreSignals(quoting), "political_content");
  assert.ok(quoted.spans!.length >= 1 && quoted.spans!.every((s) => s.field === "quoted"), brief(quoted.spans).join(" | "));
  for (const span of quoted.spans!) checkSpan(quoting, span, "quoted");

  // The hashtag is not in the text: the engine scores it in a segment of its own, which the reader never sees.
  const tagged = signal(scoreSignals(post(calm, { hashtags: ["election"] })), "political_content");
  assert.ok(tagged.score >= 0.3 && tagged.evidence);
  assert.ok(!("spans" in tagged));
  // A headline the text already holds is not a second field.
  const doubled = post("Parliament votes on the budget tonight. More at nine.", { title: "Parliament votes on the budget tonight" });
  assert.ok(signal(scoreSignals(doubled), "political_content").spans!.every((s) => s.field === "text"));
});

test("(3) shouted words get one span each; a score under 0.3 has no `spans` key at all", () => {
  const loud = post("The ferry is LATE AGAIN and REALLY nobody tells us why");
  const s = signal(scoreSignals(loud), "sensationalism");
  assert.deepEqual(brief(s.spans), ["text:LATE", "text:AGAIN", "text:REALLY"]);
  assert.equal(s.evidence, "LATE … AGAIN … REALLY", "the readable quote stays as it was");
  for (const span of s.spans!) checkSpan(loud, span, "shouted");

  const one = signal(scoreSignals(post("The ferry is LATE and nobody tells us why")), "sensationalism");
  assert.equal(one.score, 0.25);
  assert.ok(!("spans" in one));
  assert.equal(one.evidence, undefined);

  // The emphasised THEY: one span.
  const they = signal(scoreSignals(post("And then THEY decided it all without asking a single neighbour")), "us_vs_them");
  assert.ok(brief(they.spans).includes("text:THEY"), brief(they.spans).join(" | "));
  // No signal carries an empty list.
  for (const sig of scoreSignals(post("A quiet evening at the harbour with fish and chips."))) assert.ok(!("spans" in sig), sig.key);
});

test("(4) at most 3 spans per signal, the heaviest hit first, none twice; never a span for possible_ai_slop", () => {
  // "breaking" (0.45) is found first, the three shouted words (0.55 together) are heavier: they lead, and three is the cap.
  const s = signal(scoreSignals(post("Breaking news from the harbour: the ferry is LATE AGAIN, REALLY")), "sensationalism");
  assert.deepEqual(brief(s.spans), ["text:LATE", "text:AGAIN", "text:REALLY"]);
  // A strong cue late in the text leads a weak one early in it.
  const c = signal(scoreSignals(post("Big giveaway this week, details via the link in my profile.")), "commercial_persuasion");
  assert.deepEqual(brief(c.spans), ["text:link in my profile", "text:giveaway"]);
  // A word that is both a cue and shouted is one place, not two.
  const twice = signal(scoreSignals(post("WAKE up PEOPLE, this is totally INSANE and nobody says a word")), "sensationalism");
  // Order changed on purpose (review): "insane" alone is a 0.45 cue now (was 0.6), so the three shouted words (0.55 together) lead.
  assert.deepEqual(brief(twice.spans), ["text:WAKE", "text:PEOPLE", "text:INSANE"]);

  const texts = [
    ...CASES.map((c2) => c2.item.text),
    "In today's fast-paced world you need to unlock your potential. Let that sink in.",
    "As an AI language model, I can offer some general insights on this topic.",
  ];
  for (const text of texts) {
    for (const sig of scoreSignals(post(text))) {
      assert.ok((sig.spans?.length ?? 0) <= 3, `${sig.key}: ${text.slice(0, 40)}`);
      const places = (sig.spans ?? []).map((p) => `${p.field}:${p.start}`);
      assert.equal(new Set(places).size, places.length, `${sig.key}: a place twice`);
      for (const p of sig.spans ?? []) assert.ok(p.quote.length >= 3, `${sig.key}: ${p.quote}`);
      if (sig.key === "possible_ai_slop") assert.ok(!("spans" in sig), text.slice(0, 40));
    }
  }
  const slop = signal(scoreSignals(post(texts.at(-2)!)), "possible_ai_slop");
  assert.ok(slop.score >= 0.6 && slop.evidence, "the slop row has its quote, and no span");
});

// ── cloud path ───────────────────────────────────────────────────────────────────────────

const JEV = "https://example.test/decisions";
interface JevBody {
  state: Record<string, unknown>;
  questions: Record<string, unknown>;
}
const jevBody = (init: RequestInit) => JSON.parse(String(init.body)) as JevBody;
const isWhole = (b: JevBody) => "humor" in b.questions;
function answer(init: RequestInit, score: (key: string, body: JevBody) => number): Response {
  const body = jevBody(init);
  return json({ answers: Object.fromEntries(Object.keys(body.questions).map((key) => [key, { type: "noul", noul: score(key, body) }])) });
}

test("(5) cloud path: no local hit + a located sentence → ONE sentence span with the full sentence; a local hit → the local phrase spans", async () => {
  const CALM = "The council met on Tuesday evening in the old town hall.";
  const LONG = "Nobody on this street was asked, nobody was told, and now the diggers stand in front of every single door of ours.";
  assert.ok(LONG.length > 90, "longer than the panel's quote");
  const f = installFetch((_url, init) =>
    answer(init, (key, body) => {
      if (key !== "anger_framing") return 0.03;
      return isWhole(body) || String(body.state.post_text).includes("diggers") ? 0.9 : 0.02;
    }),
  );
  try {
    const input = post(`${CALM} ${LONG}`);
    const result = await createJevAnalyzer(JEV, "k").analyze(input);
    const anger = signal(result.signals, "anger_framing");
    assert.equal(anger.score, 0.9);
    assert.ok(anger.evidence!.endsWith("…") && anger.evidence!.length <= 90, "the evidence is still the shortened quote");
    assert.deepEqual(anger.spans, [{ quote: LONG, field: "text", precision: "sentence", provider: "model", start: CALM.length + 1, end: CALM.length + 1 + LONG.length }]);
    checkSpan(input, anger.spans![0]!, "sentence span");
    for (const s of result.signals) if (s.key !== "anger_framing") assert.ok(!("spans" in s), s.key);

    // The sentence stands twice: still a span, but without offsets.
    const twice = await createJevAnalyzer(JEV, "k").analyze(post(`${LONG} ${CALM} ${LONG}`));
    const span = signal(twice.signals, "anger_framing").spans![0]!;
    assert.deepEqual([span.quote, span.field, span.precision, "start" in span], [LONG, "text", "sentence", false]);

    // The headline is its own field.
    const HEAD = "Nobody asked us before the diggers came to our street";
    const headed = await createJevAnalyzer(JEV, "k").analyze(post(`${CALM} The mayor spoke for an hour about the plan.`, { title: HEAD }));
    assert.deepEqual(signal(headed.signals, "anger_framing").spans, [{ quote: HEAD, field: "title", precision: "sentence", provider: "model", start: 0, end: HEAD.length }]);

    // A one-sentence post: the whole-post answer is the sentence's answer.
    const single = await createJevAnalyzer(JEV, "k").analyze(post(LONG));
    assert.deepEqual(brief(signal(single.signals, "anger_framing").spans), [`text:${LONG}`]);
  } finally {
    f.restore();
  }

  // With a local hit the exact local words are the spans, whatever sentence the model rated.
  const g = installFetch((_url, init) => answer(init, (key) => (key === "sensationalism" ? 0.9 : 0.03)));
  try {
    const result = await createJevAnalyzer(JEV, "k").analyze(post("You won't believe what the council decided on Tuesday. The vote took four hours."));
    const s = signal(result.signals, "sensationalism");
    assert.deepEqual(s.spans!.map((p) => [p.quote, p.field, p.precision, p.provider]), [["You won't believe", "text", "phrase", "rules"]]);
    // Never a span for the slop form signal, also when the model says yes to it.
  } finally {
    g.restore();
  }
  const h = installFetch((_url, init) => answer(init, (key) => (key === "possible_ai_slop" ? 0.95 : 0.03)));
  try {
    for (const text of ["In today's fast-paced world you need to unlock your potential every day.", "In today's fast-paced world you need more. Unlock your potential every day."]) {
      const result = await createJevAnalyzer(JEV, "k").analyze(post(text));
      const slop = signal(result.signals, "possible_ai_slop");
      assert.ok(slop.score >= 0.6, String(slop.score));
      assert.ok(!("spans" in slop));
    }
  } finally {
    h.restore();
  }
});

// ── chat path ────────────────────────────────────────────────────────────────────────────

test("(6) chat path: a verbatim quote → a phrase span in the right field; an invented quote → none from the model", async () => {
  const CHAT = "https://openrouter.ai/api/v1/chat/completions";
  const input = post("They are destroying our country before it's too late.", { quotedText: "Enough is enough, said the mayor", title: "A STORM is coming" });
  const reply = (signals: Record<string, { score: number; evidence?: string }>) => chat(JSON.stringify({ signals, explanation: "" }));
  let next: Response = reply({});
  const f = installFetch(() => next);
  try {
    const analyzer = createLlmAnalyzer(CHAT, "k");
    next = reply({
      fear_framing: { score: 0.9, evidence: "destroying our country" },
      anger_framing: { score: 0.8, evidence: "Enough is enough" },
      sensationalism: { score: 0.7, evidence: "a storm is coming" },
      possible_ai_slop: { score: 0.9, evidence: "before it's too late" },
      urgency_language: { score: 0.2, evidence: "before it's too late" },
    });
    const result = await analyzer.analyze(input);
    assert.equal(result.source, "jev");
    const system = String((JSON.parse(String(f.calls[0]!.init.body)) as { messages: { content: string }[] }).messages[0]!.content);
    assert.match(system, /\nNote for possible_ai_slop: judge only the form of the text; short, plain, clumsy or non-native wording is not a yes; do not guess who or what wrote it\.\n/);
    assert.deepEqual(signal(result.signals, "fear_framing").spans, [{ quote: "destroying our country", field: "text", precision: "phrase", provider: "model" }]);
    assert.deepEqual(signal(result.signals, "anger_framing").spans, [{ quote: "Enough is enough", field: "quoted", precision: "phrase", provider: "model" }]);
    // Only the lower-cased check matched: the quote is cut again from the field, so the span is verbatim.
    const cut = signal(result.signals, "sensationalism");
    assert.equal(cut.evidence, "a storm is coming", "the evidence stays the model's quote");
    assert.deepEqual(cut.spans, [{ quote: "A STORM is coming", field: "title", precision: "phrase", provider: "model" }]);
    for (const s of result.signals) for (const span of s.spans ?? []) checkSpan(input, span, `chat ${s.key}`);
    assert.ok(!("spans" in signal(result.signals, "possible_ai_slop")));
    assert.ok(!("spans" in signal(result.signals, "urgency_language")), "under 0.3: no evidence, no span");

    // An invented quote: the evidence and the spans fall back to what the local engine found.
    next = reply({ fear_framing: { score: 0.9, evidence: "they will burn everything down" }, anger_framing: { score: 0.9, evidence: "this is an outrage" } });
    const invented = await analyzer.analyze(input);
    const local = scoreSignals(input);
    const fear = signal(invented.signals, "fear_framing");
    assert.ok(signal(local, "fear_framing").spans?.length, "the local engine has spans for this text");
    assert.deepEqual(fear.spans, signal(local, "fear_framing").spans);
    assert.ok(fear.spans!.every((p) => p.provider === "rules"));
    assert.equal(fear.evidence, signal(local, "fear_framing").evidence);
    assert.ok(!invented.signals.some((s) => (s.spans ?? []).some((p) => p.provider === "model")), "no model span for an invented quote");
  } finally {
    f.restore();
  }
});
