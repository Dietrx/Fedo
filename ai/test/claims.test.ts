import { test } from "node:test";
import assert from "node:assert/strict";
import type { AnalysisInput, AnalysisResult, FeedItem, Signal } from "@contracts";
import { checkWorthiness, extractClaims } from "../claims";

const item = (text: string, extra: Partial<FeedItem> = {}): FeedItem => ({ id: "x:1", platform: "x", author: { handle: "a" }, text, hashtags: [], media: [], scrapedAt: 0, ...extra });
const post = (text: string, extra: Partial<FeedItem> = {}): AnalysisInput => ({ kind: "post", item: item(text, extra) });
const result = (signals: Signal[] = []): AnalysisResult => ({ itemId: "x:1", signals, source: "local", latencyMs: 0 });

test("EN: factual sentences become claims; opinion, question, joke and call to action do not", () => {
  const text = [
    "I think the government is hiding something.",
    "Germany's unemployment rate rose to 6.3 percent in 2024.",
    "What if 5G causes cancer?",
    "lol the moon is made of cheese 😂",
    "Share this before it gets deleted!",
    "The vaccine was tested on 40,000 people according to Pfizer.",
    "What a beautiful morning.",
  ].join(" ");
  const claims = extractClaims(post(text), result());
  assert.deepEqual(claims.map((c) => c.text).sort(), ["Germany's unemployment rate rose to 6.3 percent in 2024.", "The vaccine was tested on 40,000 people according to Pfizer."]);
  for (const c of claims) {
    assert.ok(text.includes(c.text), "verbatim");
    assert.ok(c.score >= 0.4 && c.score <= 1);
    assert.match(c.id, /^x:1#\d+$/);
  }
  assert.ok(claims[0]!.score >= claims[1]!.score, "strongest first");
});

test("DE: Fakten ja, Meinung / Frage / Witz / Aufruf nein", () => {
  const text = [
    "Ich finde, die Steuern sind viel zu hoch.",
    "Die Inflation lag 2023 bei 5,9 Prozent.",
    "Wer glaubt so etwas eigentlich?",
    "Haha, der Mond ist aus Käse 🤣",
    "Teilt das, bevor es gelöscht wird!",
    "Laut Statistischem Bundesamt starben im Januar mehr Menschen als im Vorjahr.",
    "Olaf Scholz hat das Gesetz am Montag unterzeichnet.",
    "Was für ein schöner Tag.",
  ].join(" ");
  const claims = extractClaims(post(text), result());
  assert.deepEqual(claims.map((c) => c.text).sort(), [
    "Die Inflation lag 2023 bei 5,9 Prozent.",
    "Laut Statistischem Bundesamt starben im Januar mehr Menschen als im Vorjahr.",
    "Olaf Scholz hat das Gesetz am Montag unterzeichnet.",
  ]);
});

test("nothing checkable → no claims (empty, opinions only, too short)", () => {
  assert.deepEqual(extractClaims(post(""), result()), []);
  assert.deepEqual(extractClaims(post("Meiner Meinung nach ist das der beste Film des Jahres 2024. Was denkt ihr?"), result()), []);
  assert.deepEqual(extractClaims(post("This is insane. Wow."), result()), []);
  assert.deepEqual(extractClaims(post("Follow for more! Link in bio 👇 #news"), result()), []);
  assert.deepEqual(extractClaims(post("We should ban all cars from city centres."), result()), []);
});

test("at most 3 claims, and they come from title + text + image text", () => {
  const text = "Prices rose 4% in March. Exports fell 2% in April. Rents grew 7% in May. Wages rose 3% in June.";
  assert.equal(extractClaims(post(text), result()).length, 3);
  const claims = extractClaims(post("No numbers here at all, really.", { title: "EU fines Apple 1.8 billion euros", imageText: "NASA confirmed the launch on 12 May 2025." } as Partial<FeedItem>), result());
  assert.deepEqual(claims.map((c) => c.text).sort(), ["EU fines Apple 1.8 billion euros", "NASA confirmed the launch on 12 May 2025."]);
});

test("the factual_claim evidence boosts its sentence over the threshold", () => {
  const text = "Die Regierung hat das Gesetz beschlossen. Was für ein Tag heute.";
  assert.ok(checkWorthiness("Die Regierung hat das Gesetz beschlossen.") < 0.4);
  assert.deepEqual(extractClaims(post(text), result()), []);
  const boosted = extractClaims(post(text), result([{ key: "factual_claim", score: 0.6, evidence: "hat das Gesetz beschlossen…" }]));
  assert.deepEqual(boosted.map((c) => c.text), ["Die Regierung hat das Gesetz beschlossen."]);
  // A weak signal (< 0.3) gives no boost.
  assert.deepEqual(extractClaims(post(text), result([{ key: "factual_claim", score: 0.2, evidence: "hat das Gesetz beschlossen" }])), []);
});

test("claims stay verbatim and ≤ 280 chars; ids are stable sentence positions; hashtags/links at the edge are trimmed", () => {
  const long = "According to the 2024 report of the European Environment Agency, air pollution caused 239,000 premature deaths in the EU in 2022, which is a decline compared with earlier years, while the agency also notes that " + "fine particulate matter levels remain above the guideline values in most member states and that further reductions are needed to reach the targets set for 2030.";
  const claims = extractClaims(post(`Hello there friends. ${long} https://eea.example/report #air`), result());
  assert.equal(claims.length, 1);
  assert.ok(claims[0]!.text.length <= 280);
  assert.ok(long.startsWith(claims[0]!.text), "verbatim prefix");
  assert.equal(claims[0]!.id, "x:1#1");
  const tagged = extractClaims(post("The Eiffel Tower is 330 metres tall #paris #travel"), result());
  assert.equal(tagged[0]?.text, "The Eiffel Tower is 330 metres tall");
});

test("abbreviations and decimals do not split sentences", () => {
  const claims = extractClaims(post("Die Preise stiegen z. B. bei Strom um 3.5 Prozent im Jahr 2023."), result());
  assert.equal(claims[0]?.text, "Die Preise stiegen z. B. bei Strom um 3.5 Prozent im Jahr 2023.");
});

test("transcripts: only final spoken sentences count", () => {
  const input: AnalysisInput = {
    kind: "transcript",
    item: item(""),
    transcript: [
      { itemId: "x:1", text: "The bridge was built in 1932 and is 503 metres long.", isFinal: true, t: 0, source: "stt" },
      { itemId: "x:1", text: "It cost 4 million pounds in", isFinal: false, t: 3, source: "stt" },
    ],
  };
  assert.deepEqual(extractClaims(input, result()).map((c) => c.text), ["The bridge was built in 1932 and is 503 metres long."]);
});

test("cheap: well under 2 ms per post", () => {
  const text = "Germany's unemployment rate rose to 6.3 percent in 2024. I think this is bad. Share this! ".repeat(8);
  const input = post(text);
  const r = result([{ key: "factual_claim", score: 0.7, evidence: "rose to 6.3 percent" }]);
  for (let i = 0; i < 50; i++) extractClaims(input, r); // warm-up (regex compilation, JIT)
  const n = 500;
  const t0 = performance.now();
  for (let i = 0; i < n; i++) extractClaims(input, r);
  const per = (performance.now() - t0) / n;
  assert.ok(per < 2, `${per.toFixed(3)} ms per post`);
});

test("statements about the author's own life are not check-worthy", () => {
  assert.ok(checkWorthiness("My friend Anna is visiting Berlin next week.") < 0.4);
  assert.ok(checkWorthiness("Ich habe gestern mit meiner Mutter in München telefoniert.") < 0.4);
  // …while a news sentence with place names is.
  assert.ok(checkWorthiness("A police officer shot and injured a man in Austin, Texas, on Sunday.") >= 0.4);
});
