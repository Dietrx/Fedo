/** The "Why am I seeing this?" sentences: written once per language Fedo speaks, English unchanged. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { LANGS } from "@contracts";
import type { AnalysisInput, AnalysisResult, FeedItem } from "@contracts";
import { buildExplanation, buildExplanationIn, buildExplanations } from "../explain";
import { withLiveVideo } from "../live";
import { createLlmAnalyzer } from "../llm";
import { toneNote } from "../tone";
import { chat, installFetch } from "./fake-fetch";

const signals = [
  { key: "fear_framing" as const, score: 0.9, evidence: "destroying our country" },
  { key: "us_vs_them" as const, score: 0.8, evidence: "THEY are" },
];

test("one explanation per language; English is the `explanation` field as before", () => {
  const all = buildExplanations(signals)!;
  assert.deepEqual(Object.keys(all).sort(), [...LANGS].sort());
  assert.equal(all.en, buildExplanation(signals));
  assert.match(all.en!, /^The wording of this post shows patterns of fear framing \(“destroying our country”\) and us vs\. them \(“THEY are”\)\./);
  assert.match(all.de!, /^Die Wortwahl dieses Posts zeigt Muster von: Angst-Framing \(„destroying our country“\) und Wir gegen die \(„THEY are“\)\./);
  assert.match(all.de!, /nicht ob die Aussage stimmt/);
});

test("tone notes and video subject are worded per language", () => {
  assert.equal(toneNote({ humor: 0.9, sarcasm: 0, targetsGroup: 0.8 }), "humorGroup");
  assert.equal(toneNote({ humor: 0, sarcasm: 0.9, targetsGroup: 0 }), "sarcasm");
  assert.equal(toneNote({ humor: 0.1, sarcasm: 0.1, targetsGroup: 0 }), undefined);
  assert.match(buildExplanationIn("en", signals, false, "sarcasm")!, /^The author uses sarcasm/);
  assert.match(buildExplanationIn("de", signals, false, "sarcasm")!, /^Hier ist Sarkasmus im Spiel/);
  assert.match(buildExplanationIn("de", signals, true)!, /^Gesprochener Text und Beschreibung dieses Videos zeigen/);
});

test("AI-image sentence: worded as a model's estimate; the model's English reason is quoted only in English", () => {
  const s = [{ key: "synthetic_media" as const, score: 0.9, evidence: "smooth skin, warped hands." }];
  assert.match(buildExplanationIn("en", s)!, /^An AI model sees possible signs of AI generation or editing in the image: smooth skin, warped hands\. This is an estimate, not proof\./);
  assert.match(buildExplanationIn("de", s)!, /^Ein KI-Modell sieht im Bild mögliche Anzeichen für KI-Erzeugung oder Bearbeitung\. Das ist eine Schätzung, kein Beweis\./);
  for (const lang of ["en", "de"] as const) assert.doesNotMatch(buildExplanationIn(lang, s)!, /\d\s?%/);
});

test("AI-image sentence: the model's reason is quoted only in the language it was written in (reasonLang)", () => {
  const s = [{ key: "synthetic_media" as const, score: 0.9, evidence: "glatte Haut, verformte Hände." }];
  const de = buildExplanations(s, false, undefined, "de")!;
  assert.match(de.de!, /Bearbeitung: glatte Haut, verformte Hände\. Das ist eine Schätzung, kein Beweis\./);
  assert.doesNotMatch(de.en!, /glatte Haut/);
  assert.match(de.en!, /^An AI model sees possible signs of AI generation or editing in the image\. This is an estimate, not proof\./);
  assert.doesNotMatch(buildExplanation(s, false, undefined, "de")!, /glatte Haut/);
  assert.match(buildExplanationIn("de", s, false, undefined, "de")!, /glatte Haut/);
  // Without the parameter nothing changes: quoted in English only.
  const old = buildExplanations(s)!;
  assert.match(old.en!, /in the image: glatte Haut, verformte Hände\. This is an estimate/);
  assert.doesNotMatch(old.de!, /glatte Haut/);
  assert.deepEqual(buildExplanations(s, false, undefined, "en"), old);
  // A language nobody speaks here: quoted nowhere.
  const none = buildExplanations(s, false, undefined, "fr")!;
  assert.doesNotMatch(none.en!, /glatte Haut/);
  assert.doesNotMatch(none.de!, /glatte Haut/);
});

test("nothing to explain → no text in any language", () => {
  assert.equal(buildExplanations([{ key: "fear_framing", score: 0.1 }]), undefined);
});

const feedItem: FeedItem = { id: "x:lang", platform: "x", author: { handle: "t" }, text: "They are destroying our country before it's too late.", hashtags: [], media: [], scrapedAt: 0 };

test("chat path: the model's own sentence is asked for, and stored, in the reader's language", async () => {
  const SENTENCE = { en: "The post uses fear framing.", de: "Der Post nutzt Angst-Framing." };
  const f = installFetch((_url, init) => {
    const system = String((JSON.parse(String(init.body)) as { messages: { content: string }[] }).messages[0]!.content);
    const german = system.includes("in German;");
    return chat(JSON.stringify({ signals: { fear_framing: { score: 0.9, evidence: "destroying our country" } }, explanation: german ? SENTENCE.de : SENTENCE.en }));
  });
  try {
    const analyzer = createLlmAnalyzer("https://openrouter.ai/api/v1/chat/completions", "k");
    const systemOf = (i: number) => String((JSON.parse(String(f.calls[i]!.init.body)) as { messages: { content: string }[] }).messages[0]!.content);

    const de = await analyzer.analyze({ kind: "post", item: feedItem, lang: "de" });
    assert.match(systemOf(0), /naming the techniques found, in German;/);
    assert.equal(de.explanations?.de, SENTENCE.de);
    // The other language and the English `explanation` field get the deterministic sentence.
    assert.match(de.explanations!.en!, /^The wording of this post shows patterns of fear framing/);
    assert.equal(de.explanation, de.explanations!.en);

    // No language, English, or a language without a name here → English, exactly as before.
    for (const lang of [undefined, "en", "fr"]) {
      const en = await analyzer.analyze({ kind: "post", item: feedItem, ...(lang ? { lang } : {}) });
      assert.match(systemOf(f.calls.length - 1), /naming the techniques found, in English;/);
      assert.equal(en.explanation, SENTENCE.en);
      assert.equal(en.explanations?.en, SENTENCE.en);
      assert.match(en.explanations!.de!, /^Die Wortwahl dieses Posts zeigt Muster von: Angst-Framing/);
    }
    assert.equal((await analyzer.analyze({ kind: "post", item: feedItem, lang: "de-AT" })).explanations?.de, SENTENCE.de);
  } finally {
    f.restore();
  }
});

test("live video: a language change is not answered from memory", async () => {
  const seen: (string | undefined)[] = [];
  const inner = {
    async analyze(input: AnalysisInput): Promise<AnalysisResult> {
      seen.push(input.lang);
      return { itemId: input.item.id, signals: [], source: "local", latencyMs: 0, explanation: input.lang };
    },
  };
  const analyzer = withLiveVideo(inner);
  const video = { ...feedItem, id: "tiktok:lang" };
  const transcript = [{ itemId: video.id, text: "Hello and welcome to my kitchen.", isFinal: true, t: 1, source: "stt" as const }];
  await analyzer.analyze({ kind: "transcript", item: video, transcript, lang: "en" });
  await analyzer.analyze({ kind: "transcript", item: video, transcript, lang: "en" });
  assert.deepEqual(seen, ["en"], "the same transcript in the same language comes from memory");
  const de = await analyzer.analyze({ kind: "transcript", item: video, transcript, lang: "de" });
  assert.deepEqual(seen, ["en", "de"]);
  assert.equal(de.explanation, "de");
});

test("Contra round 2: mass-produced form is named without the word AI / KI", () => {
  const slop = [{ key: "possible_ai_slop" as const, score: 0.9, evidence: "testament to" }];
  const en = buildExplanationIn("en", slop)!;
  const de = buildExplanationIn("de", slop)!;
  assert.match(en, /^The wording of this post shows patterns of mass-produced content \(“testament to”\)\./);
  assert.match(de, /^Die Wortwahl dieses Posts zeigt Muster von: Massenware \(„testament to“\)\./);
  for (const sentence of [en, de, ...Object.values(buildExplanations(slop)!)]) assert.doesNotMatch(sentence!, /(?<!\p{L})(?:AI|KI)(?!\p{L})|AI-|KI-/u, sentence);
  // Next to another technique: the other one keeps the contract's name.
  const both = buildExplanationIn("en", [...slop, { key: "fear_framing" as const, score: 0.8, evidence: "before it's too late" }])!;
  assert.match(both, /fear framing \(“before it's too late”\) and mass-produced content \(“testament to”\)/);
  assert.doesNotMatch(both, /AI/);
  assert.equal(Object.keys(buildExplanations(slop)!).length, LANGS.length, "every language has the word");
});
