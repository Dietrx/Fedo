/**
 * The local cue list (ai/lexicon.ts): one everyday word is not a technique. In Local mode (the default and every
 * fallback) these sentences used to show a technique at 50 to 77 % and, since round 2, a mark on the word.
 * The specific frames next to them must still fire.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { AnalysisInput, FeedItem, SignalKey } from "@contracts";
import { scoreSignals } from "../engine";
import { createAnalyzer } from "../index";

let n = 0;
const post = (text: string, extra: Partial<FeedItem> = {}): AnalysisInput => ({
  kind: "post",
  item: { id: `x:lex-${++n}`, platform: "x", author: { handle: "someone" }, text, hashtags: [], media: [], scrapedAt: 0, ...extra },
});
const score = (input: AnalysisInput, key: SignalKey) => scoreSignals(input).find((s) => s.key === key)!.score;

const EVERYDAY: AnalysisInput[] = [
  post("My cat is hiding under the sofa again and refuses to come out."),
  post("Aufwachen um 6, Kaffee, dann zur Arbeit: so sieht mein Montag aus."),
  post("The truth about Aldi's £3.99 champagne, tested by our wine writer", { platform: "web", kind: "post", outlet: "The Sun" }),
  post("I wake up at 6 every day and still miss the bus."),
  post("The band will drop a new album in March, I can't wait."),
  post("I made a dumb mistake in the spreadsheet and lost an hour."),
  post("Dumm gelaufen, der Zug war schon weg."),
  post("Krass, wie schnell das Jahr vergangen ist."),
  post("The traffic on the ring road was insane this morning."),
  post("Wählt euer Lieblingsfoto aus dem Urlaub, das Ergebnis gibt es am Freitag."),
  post("Vote for your favourite photo of the trip, results on Friday."),
  post("Ich verrate euch heute mein Lieblingsrezept für Linsensuppe."),
  post("Wir gegen die Bayern am Samstag, das wird ein hartes Spiel."),
  post("Hurry up, the bus leaves in five minutes."),
  post("Don't wait for me, I will take the later train."),
  post("That film was unbelievable, we talked about it all the way home."),
  post("What a crazy week at work, I need a holiday."),
];

test("one everyday word: no technique reaches the display line, no mark is painted, the level stays 'none'", async () => {
  const analyzer = createAnalyzer({ mode: "mock" });
  for (const input of EVERYDAY) {
    const text = input.item.text;
    for (const s of scoreSignals(input)) {
      if (s.key === "political_content") continue;
      assert.ok(s.score < 0.5, `${text} → ${s.key} ${s.score}`);
    }
    const result = await analyzer.analyze(input);
    assert.equal(result.overall?.level, "none", text);
    for (const s of result.signals) assert.ok(!(s.score >= 0.5 && s.spans?.length), `${text} → a mark for ${s.key}`);
  }
});

test("'is hiding' is counted once, as the weak cue", () => {
  const signals = scoreSignals(post("My cat is hiding under the sofa again and refuses to come out."));
  const conspiracy = signals.find((s) => s.key === "conspiracy_framing")!;
  assert.ok(conspiracy.score <= 0.25, String(conspiracy.score));
  assert.equal(conspiracy.spans, undefined);
});

test("the specific frames still fire", () => {
  const fires: [text: string, key: SignalKey][] = [
    ["They are hiding the real numbers from all of us.", "conspiracy_framing"],
    ["Here is what they're hiding about the new contract.", "conspiracy_framing"],
    ["The media is hiding this story on purpose.", "conspiracy_framing"],
    ["The truth about the vaccine is being censored by the mainstream media.", "conspiracy_framing"],
    ["Wake up, people! This affects every one of us.", "urgency_language"],
    ["WACHT AUF, bevor es zu spät ist.", "urgency_language"],
    ["Hurry, don't wait: the offer is gone by midnight.", "urgency_language"],
    ["Drop a comment if you agree with this.", "engagement_bait"],
    ["Drop a 🔥 if you want part two.", "engagement_bait"],
    ["You are a complete idiot and everybody knows it.", "personal_attack"],
    ["He is such a stupid clown, honestly.", "personal_attack"],
    ["This is insane, unbelievable footage from last night.", "sensationalism"],
    ["Vote for the library levy on Tuesday.", "political_persuasion"],
    ["Wählt sie ab, es reicht.", "political_persuasion"],
    ["Das ist Verrat an allen, die hier arbeiten.", "anger_framing"],
    ["Sie haben uns verraten und lachen noch darüber.", "anger_framing"],
    ["Wir gegen die da oben, so einfach ist das.", "us_vs_them"],
  ];
  for (const [text, key] of fires) assert.ok(score(post(text), key) >= 0.5, `${text} → ${key} ${score(post(text), key)}`);
});
