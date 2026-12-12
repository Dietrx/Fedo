import { test } from "node:test";
import assert from "node:assert/strict";
import type { AnalysisInput, AnalysisResult, FeedItem, Signal } from "@contracts";
import { CALL_TO_ACTION, CLAIM_FALLBACK, checkWorthiness, extractClaims } from "../claims";
import { withEnrichment } from "../enrich";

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

// ── rhetoric is not a claim (observed 2026-12-10, Cloud mode: the appeal was the first "checkable claim") ──────────

const texts = (claims: { text: string }[]) => claims.map((c) => c.text);
const WALL_EN = "The Great Wall of China is visible from the Moon with the naked eye.";
const WALL_DE = "Die Chinesische Mauer ist mit bloßem Auge vom Mond aus sichtbar.";
const OBSERVED_EN = `WAKE UP: they are hiding it from you! ${WALL_EN} Share before it gets deleted!`;
const OBSERVED_DE = `WACHT AUF: Sie verschweigen es euch! ${WALL_DE} Teilt das, bevor es gelöscht wird!`;
/** What a cloud analyzer hands over: its `factual_claim` evidence quote, which boosts the sentence it points to. */
const cloud = (evidence: string) => result([{ key: "factual_claim", score: 0.7, evidence }]);

test("observed post (EN): the factual sentence is the only claim, the appeal and the share call are not offered", () => {
  assert.deepEqual(texts(extractClaims(post(OBSERVED_EN), result())), [WALL_EN]);
  // Cloud: whichever sentence the model's evidence points to, the appeal never becomes a claim.
  assert.deepEqual(texts(extractClaims(post(OBSERVED_EN), cloud("they are hiding it from you"))), [WALL_EN]);
  assert.deepEqual(texts(extractClaims(post(OBSERVED_EN), cloud("visible from the Moon"))), [WALL_EN]);
  assert.equal(checkWorthiness("WAKE UP: they are hiding it from you!"), 0);
  assert.equal(checkWorthiness("Share before it gets deleted!"), 0);
});

test("observed post (DE): die Tatsachenbehauptung ist der einzige Claim, Appell und Aufruf nicht", () => {
  assert.deepEqual(texts(extractClaims(post(OBSERVED_DE), result())), [WALL_DE]);
  assert.deepEqual(texts(extractClaims(post(OBSERVED_DE), cloud("Sie verschweigen es euch"))), [WALL_DE]);
  assert.deepEqual(texts(extractClaims(post(OBSERVED_DE), cloud("vom Mond aus sichtbar"))), [WALL_DE]);
  assert.equal(checkWorthiness("WACHT AUF: Sie verschweigen es euch!"), 0);
  assert.equal(checkWorthiness("Teilt das, bevor es gelöscht wird!"), 0);
});

test("a post with only rhetoric offers no claim at all (the Details card then shows no 'Checkable claims' section)", async () => {
  const onlyRhetoric = [
    "WAKE UP! They are lying to you. Nobody is talking about this anymore, folks. Share before it gets deleted!",
    "Wacht endlich auf! Sie verschweigen euch die Wahrheit. Niemand redet darüber, Leute. Teilt das, bevor es gelöscht wird!",
    "Open your eyes, people! The media will not tell you the truth about this.",
  ];
  for (const text of onlyRhetoric) {
    assert.deepEqual(texts(extractClaims(post(text), result())), [], text);
    assert.deepEqual(texts(extractClaims(post(text), cloud(text.split(/[.!] /)[1]!))), [], `${text} (cloud evidence)`);
  }
  // Through the enrichment every analyzer gets: no `claims` field, the same as "nothing checkable".
  const enriched = await withEnrichment({ analyze: async () => result() }).analyze(post(onlyRhetoric[0]!));
  assert.ok(enriched.claims === undefined, "no claims field");
});

test("two factual sentences: same claims, same order as before (strongest first, then the order of the text)", () => {
  assert.deepEqual(texts(extractClaims(post("The Eiffel Tower is 330 metres tall. Mount Everest is 8,849 metres high."), result())), [
    "The Eiffel Tower is 330 metres tall.",
    "Mount Everest is 8,849 metres high.",
  ]);
  assert.deepEqual(texts(extractClaims(post("Mount Everest is 8,849 metres high. The Eiffel Tower is 330 metres tall."), result())), [
    "The Eiffel Tower is 330 metres tall.",
    "Mount Everest is 8,849 metres high.",
  ]);
  assert.deepEqual(texts(extractClaims(post("Die Zugspitze ist 2962 Meter hoch. Der Rhein ist 1233 Kilometer lang."), result())), [
    "Die Zugspitze ist 2962 Meter hoch.",
    "Der Rhein ist 1233 Kilometer lang.",
  ]);
});

test("an appeal that opens a sentence is cut off, the claim after it stays; 'wake up' as words of a statement stays", () => {
  assert.deepEqual(texts(extractClaims(post(`WAKE UP: ${WALL_EN}`), result())), [WALL_EN]);
  assert.deepEqual(texts(extractClaims(post(`Wacht endlich auf, Leute: ${WALL_DE}`), result())), [WALL_DE]);
  assert.ok(checkWorthiness("Wake up times vary by age, a 2019 study found.") >= 0.4);
  // A concrete accusation is a claim (names who and what); only the vague one is not.
  assert.ok(checkWorthiness("They are hiding the 2019 NASA report from you.") >= 0.4);
  assert.ok(checkWorthiness("Die Medien verschweigen, dass die Inflation 2023 bei 5,9 Prozent lag.") >= 0.4);
});

test("a sentence without anything concrete ranks after a concrete one and never outscores it, even when boosted", () => {
  const text = "Studies show sugar is more addictive than cocaine. Berlin has 3.7 million residents.";
  const claims = extractClaims(post(text), cloud("sugar is more addictive"));
  assert.deepEqual(texts(claims), ["Berlin has 3.7 million residents.", "Studies show sugar is more addictive than cocaine."]);
  assert.ok(claims[0]!.score >= claims[1]!.score, "scores follow the order");
  assert.ok(claims[1]!.score >= 0.4);
});

test("an accusation told to the reader is rhetoric even with a name in it; with a figure it is offered after the rest", () => {
  assert.equal(checkWorthiness("Biden is lying to America every day, wake up Democrats."), 0);
  assert.equal(checkWorthiness("Biden is destroying America and the Democrats are lying to you about it."), 0);
  assert.equal(checkWorthiness("Die Regierung belügt euch jeden Tag, wacht auf!"), 0);
  const named = "Biden is lying to you about it. Berlin has 3.7 million residents.";
  assert.deepEqual(texts(extractClaims(post(named), result())), ["Berlin has 3.7 million residents."]);
  assert.deepEqual(texts(extractClaims(post(named), cloud("lying to you about it"))), ["Berlin has 3.7 million residents."]);
  // With a number or a date it stays offered, but after every other claim.
  const media = "The mainstream media is hiding the truth about the 2020 election results in Georgia.";
  const georgia = "Georgia certified its 2020 election results on 20 November 2020.";
  assert.deepEqual(texts(extractClaims(post(`${media} ${georgia}`), result())), [georgia, media]);
  const moon = "The Apollo 11 crew landed on the Moon on 20 July 1969.";
  assert.deepEqual(texts(extractClaims(post(`THEY LIED TO US ABOUT THE MOON LANDING IN 1969. NASA FAKED IT!!! ${moon}`), result())), [moon, "THEY LIED TO US ABOUT THE MOON LANDING IN 1969."]);
  // A cover-up by a named actor that is not told to the reader stays an ordinary claim.
  assert.deepEqual(texts(extractClaims(post("Pfizer hides trial data from the FDA, a 2021 report found."), result())), ["Pfizer hides trial data from the FDA, a 2021 report found."]);
});

test("rhetoric at the edges is cut: a German closing quote ends a sentence, an accusation lead-in or a last clause after a dash goes", () => {
  const cases: [string, string[]][] = [
    [`„Wacht auf!“ ${WALL_DE}`, [WALL_DE]],
    ["Wacht auf! „Sie verschweigen es euch!“ Berlin hat 3,7 Millionen Einwohner.", ["Berlin hat 3,7 Millionen Einwohner."]],
    [`"WAKE UP: ${WALL_EN}"`, [WALL_EN]],
    ["Nobody talks about this: Germany spends 2.1% of GDP on defence.", ["Germany spends 2.1% of GDP on defence."]],
    ["Doctors don’t want you to know this: Berlin has 3.7 million residents.", ["Berlin has 3.7 million residents."]],
    ["Was sie dir nicht sagen: Die Zugspitze ist 2.962 m hoch.", ["Die Zugspitze ist 2.962 m hoch."]],
    ["Sie wollen nicht, dass du weißt: Die Bundesbank hält 3.352 Tonnen Gold.", ["Die Bundesbank hält 3.352 Tonnen Gold."]],
    ["Studie: 70 % der Deutschen sind gegen Tempolimit — Die Medien verschweigen das!", ["Studie: 70 % der Deutschen sind gegen Tempolimit"]],
    [`${WALL_EN.slice(0, -1)} — share before it gets deleted!`, [WALL_EN.slice(0, -1)]],
  ];
  for (const [text, expected] of cases) {
    const claims = extractClaims(post(text), result());
    assert.deepEqual(texts(claims), expected, text);
    for (const c of claims) assert.ok(text.includes(c.text), `verbatim: ${c.text}`);
  }
});

test("ALL-CAPS hoax (unchanged): local mode offers no claim, Cloud evidence pointing at the sentence offers it", () => {
  const shouted = "THE GREAT WALL OF CHINA IS VISIBLE FROM THE MOON WITH THE NAKED EYE!!! WAKE UP!!!";
  assert.deepEqual(texts(extractClaims(post(shouted), result())), []);
  assert.deepEqual(texts(extractClaims(post(shouted), cloud("VISIBLE FROM THE MOON"))), ["THE GREAT WALL OF CHINA IS VISIBLE FROM THE MOON WITH THE NAKED EYE!!!"]);
});

test("statements about the author's own life are not check-worthy", () => {
  assert.ok(checkWorthiness("My friend Anna is visiting Berlin next week.") < 0.4);
  assert.ok(checkWorthiness("Ich habe gestern mit meiner Mutter in München telefoniert.") < 0.4);
  // …while a news sentence with place names is.
  assert.ok(checkWorthiness("A police officer shot and injured a man in Austin, Texas, on Sunday.") >= 0.4);
});

// ── a plain world statement the analysis calls a factual claim (measured 2026-12-10, Cloud mode: `factual_claim` 0.47,
//    but no claim and so no Fact-check button; German capitalizes every noun, so one name does not count as a name) ──

const BODENSEE = "Der Bodensee ist der größte See, der komplett in Deutschland liegt.";
const BODENSEE_POST = `Unfassbar!!! ${BODENSEE} Und die Politik schweigt dazu 🙄`;
/** The analysis says the post states a factual claim, without an evidence quote (so no boost). */
const factual = (score: number) => result([{ key: "factual_claim", score }]);

test("fallback: factual_claim 0.47 and no sentence at 0.4 → the best plain statement is the only claim, at 0.4", { skip: !CLAIM_FALLBACK }, () => {
  assert.ok(checkWorthiness(BODENSEE) < 0.4, "below the threshold by itself");
  const claims = extractClaims(post(BODENSEE_POST), factual(0.47));
  assert.deepEqual(texts(claims), [BODENSEE]);
  assert.equal(claims[0]!.score, 0.4);
  assert.equal(claims[0]!.id, "x:1#1");
  assert.ok(BODENSEE_POST.includes(claims[0]!.text), "verbatim");
});

test("fallback: not without the analysis, never a rejected or weak sentence, and nothing added when a claim is already offered", () => {
  // A weak or missing factual_claim signal: no claim, as before.
  assert.deepEqual(extractClaims(post(BODENSEE_POST), factual(0.39)), []);
  assert.deepEqual(extractClaims(post(BODENSEE_POST), result()), []);
  // Only rejected sentences (question, opinion with a joke, call to action).
  assert.deepEqual(extractClaims(post("Was meint ihr dazu? Ich finde das unfassbar lol. Teilt das!"), factual(0.9)), []);
  // A sentence below 0.3 by itself.
  assert.ok(checkWorthiness("Das ist doch alles Quatsch hier.") < 0.3);
  assert.deepEqual(extractClaims(post("Das ist doch alles Quatsch hier."), factual(0.9)), []);
  // The normal path already offers claims: exactly the same result (the post of the "DE: Fakten ja" test).
  const de = [
    "Ich finde, die Steuern sind viel zu hoch.",
    "Die Inflation lag 2023 bei 5,9 Prozent.",
    "Wer glaubt so etwas eigentlich?",
    "Haha, der Mond ist aus Käse 🤣",
    "Teilt das, bevor es gelöscht wird!",
    "Laut Statistischem Bundesamt starben im Januar mehr Menschen als im Vorjahr.",
    "Olaf Scholz hat das Gesetz am Montag unterzeichnet.",
    "Was für ein schöner Tag.",
  ].join(" ");
  const before = extractClaims(post(de), result());
  assert.deepEqual(texts(before).sort(), [
    "Die Inflation lag 2023 bei 5,9 Prozent.",
    "Laut Statistischem Bundesamt starben im Januar mehr Menschen als im Vorjahr.",
    "Olaf Scholz hat das Gesetz am Montag unterzeichnet.",
  ]);
  assert.deepEqual(extractClaims(post(de), factual(0.9)), before);
  // Next to a sentence that reaches 0.4, the Bodensee sentence is not added.
  assert.deepEqual(texts(extractClaims(post(`${BODENSEE} Berlin hat 3,7 Millionen Einwohner.`), factual(0.47))), ["Berlin hat 3,7 Millionen Einwohner."]);
});

// Review 2026-12-10: "ist der größte …" plus a verdict word is a rant, not a fact; a wavy underline on it is a demo risk.
const VERDICTS = [
  "Das ist die größte Lüge aller Zeiten und alle wissen es.",
  "Die Politik ist der größte Witz in diesem Land.",
  "Dieser Typ ist der größte Idiot der Welt.",
  "Die Bahn ist das größte Chaos in Europa.",
  "Elon is the biggest clown on this platform.",
  "Liverpool is the best team in England.",
];

test("fallback: a verdict superlative is never offered ('der größte Idiot', 'the best team'), a plain one next to it still is", { skip: !CLAIM_FALLBACK }, () => {
  for (const v of VERDICTS) {
    assert.ok(checkWorthiness(v) >= 0.3 && checkWorthiness(v) < 0.4, `a fallback score by itself: ${v}`);
    assert.deepEqual(extractClaims(post(v), factual(0.5)), [], v);
  }
  assert.deepEqual(texts(extractClaims(post(`Liverpool is the best team in England. ${BODENSEE}`), factual(0.5))), [BODENSEE]);
});

test("fallback: never in place of the sentence the evidence points at", { skip: !CLAIM_FALLBACK }, () => {
  const insult = "Dieser Typ ist der größte Idiot der Welt.";
  const capital = "Berlin ist die Hauptstadt von Deutschland."; // 0.15 by itself
  const river = "Der Rhein fließt durch die Schweiz und mündet in die Nordsee."; // below 0.15: too weak even boosted
  const problem = "Die Politik ist das größte Problem in diesem Land."; // 0.3, no verdict word
  const pointing = (evidence: string) => result([{ key: "factual_claim", score: 0.5, evidence }]);
  assert.deepEqual(extractClaims(post(`${insult} ${capital}`), factual(0.5)), []);
  // The boost (unchanged) lifts the sentence the evidence points at; the fallback is not needed.
  assert.deepEqual(texts(extractClaims(post(`${insult} ${capital}`), pointing(capital))), [capital]);
  // Evidence on a sentence too weak even boosted: no other sentence stands in for it.
  assert.ok(checkWorthiness(river) < 0.15);
  assert.deepEqual(extractClaims(post(`${problem} ${river}`), pointing(river)), []);
  // Evidence that spans two sentences points at none of them: the fallback still runs.
  assert.deepEqual(texts(extractClaims(post(BODENSEE_POST), pointing("Unfassbar!!! Der Bodensee ist"))), [BODENSEE]);
});

test("kill switch: with CLAIM_FALLBACK off the Bodensee post offers no claim, as before", { skip: CLAIM_FALLBACK }, () => {
  assert.deepEqual(extractClaims(post(BODENSEE_POST), factual(0.47)), []);
});

test("cues: multiplicative number words are figures ('zehnmal', 'dreifach', 'ten times'), 'einmal' and 'once' are not; 'enthält' / 'contains' are statements", () => {
  assert.ok(checkWorthiness("Spinat enthält zehnmal mehr Eisen als jedes andere Gemüse.") >= 0.4);
  assert.ok(checkWorthiness("A blue whale's heart is ten times heavier and contains about 180 kg of muscle.") >= 0.4);
  assert.ok(checkWorthiness("Die Mieten in München sind dreifach so hoch wie in Leipzig.") >= 0.4);
  assert.ok(checkWorthiness("Der Preis ist seitdem auf das Zehnfache gestiegen.") >= 0.4);
  // A number cue alone is worth 0.35: "noch einmal" and "once again" get none, the same sentence with a figure does.
  assert.ok(checkWorthiness("Sag das noch einmal, bitte ganz langsam.") < 0.35);
  assert.ok(checkWorthiness("Sag das noch zehnmal, bitte ganz langsam.") >= 0.35);
  assert.ok(checkWorthiness("Once again nobody listened to the warning.") < 0.35);
  assert.ok(checkWorthiness("Ten times nobody listened to the warning.") >= 0.35);
});

test("cues: measurable superlatives count as comparatives in both languages (längste, älteste, longest, oldest), added 2026-12-10", () => {
  // measured gap: "Der Rhein ist der längste Fluss in Deutschland." scored 0.15 (only "ist"), so even the fallback could not offer it
  assert.ok(checkWorthiness("Der Rhein ist der längste Fluss in Deutschland.") >= 0.3);
  assert.ok(checkWorthiness("Die Zugspitze ist der höchste Berg in Deutschland.") >= 0.3);
  assert.ok(checkWorthiness("The Nile is the longest river in the world.") >= 0.4);
  assert.ok(checkWorthiness("Der Rhein ist ein langer Fluss in Deutschland.") < 0.3, "no superlative, no cue");
});

// ── review 2026-12-10 (Codex) ───────────────────────────────────────────────────────────

test("German ordinals: 'am 4. Oktober' does not end the sentence, the claim keeps its day; 'bei 4. Die …' still splits", () => {
  const unity = "Am 4. Oktober 1990 wurde Deutschland wiedervereinigt.";
  const one = extractClaims(post(unity), result());
  assert.deepEqual(texts(one), [unity]);
  assert.equal(one[0]!.id, "x:1#0");
  assert.deepEqual(texts(extractClaims(post("Die Inflation lag bei 4. Die Regierung reagierte nicht."), result())), ["Die Inflation lag bei 4."]);
  assert.deepEqual(texts(extractClaims(post("Er wurde am 12. Dezember 2021 gewählt. Danach trat er zurück."), result())), ["Er wurde am 12. Dezember 2021 gewählt."]);
  // a lowercase word after the ordinal, and the short month forms
  assert.deepEqual(texts(extractClaims(post("Die Wahlen finden am 3. und 4. Mai 2025 in Bayern statt."), result())), ["Die Wahlen finden am 3. und 4. Mai 2025 in Bayern statt."]);
  assert.deepEqual(texts(extractClaims(post("Am 4. Okt. 1990 wurde Deutschland wiedervereinigt."), result())), ["Am 4. Okt. 1990 wurde Deutschland wiedervereinigt."]);
});

test("fallback: evidence on a rejected sentence (a question) is recorded, so no other sentence stands in for it", { skip: !CLAIM_FALLBACK }, () => {
  const pointing = result([{ key: "factual_claim", score: 0.47, evidence: "wirklich 40 Prozent" }]);
  assert.deepEqual(extractClaims(post("Waren es wirklich 40 Prozent? Die Politik ist das größte Problem in diesem Land."), pointing), []);
  // the same with a plain statement next to the question; without the evidence the fallback offers it, as before
  const withLake = `Waren es wirklich 40 Prozent? ${BODENSEE}`;
  assert.deepEqual(extractClaims(post(withLake), pointing), []);
  assert.deepEqual(texts(extractClaims(post(withLake), factual(0.47))), [BODENSEE]);
});

test("'share' / 'teilt' only as an imperative: financial headlines are statements, share calls are still rejected", () => {
  for (const s of ["Share prices rose by 12 percent in London.", "Shares in Siemens fell 3 percent on Monday.", "The share of renewables rose to 52 percent."]) {
    assert.ok(checkWorthiness(s) > 0, s);
  }
  assert.ok(checkWorthiness("Share prices rose by 12 percent in London.") >= 0.4, "offered as a claim");
  assert.equal(checkWorthiness("Share this before it gets deleted!"), 0);
  assert.equal(checkWorthiness("Teilt das, bevor es gelöscht wird!"), 0);
  for (const s of ["Share!", "teilen!!", "Share this post with everyone you know", "Please share your thoughts below", "Now share it everywhere", "Teilt diesen Beitrag, damit alle es sehen", "Bitte teilen, damit alle es sehen", "Teile die Wahrheit mit allen"]) {
    assert.equal(CALL_TO_ACTION.test(s), true, s);
  }
  for (const s of ["Share prices rose by 12 percent in London.", "Now share prices are falling again in Tokyo.", "Teile des Landes stehen seit Montag unter Wasser."]) {
    assert.equal(CALL_TO_ACTION.test(s), false, s);
  }
});
