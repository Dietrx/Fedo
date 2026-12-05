/** The "Why am I seeing this?" sentences: written once per language Fedo speaks, English unchanged. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { LANGS } from "@contracts";
import { buildExplanation, buildExplanationIn, buildExplanations } from "../explain";
import { toneNote } from "../tone";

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

test("AI-image sentence: the model's English reason is quoted only in English", () => {
  const s = [{ key: "synthetic_media" as const, score: 0.9, evidence: "smooth skin, warped hands." }];
  assert.match(buildExplanationIn("en", s)!, /editing: smooth skin, warped hands\. This is an indication, not proof\./);
  assert.match(buildExplanationIn("de", s)!, /Bearbeitung\. Das ist ein Hinweis, kein Beweis\./);
});

test("nothing to explain → no text in any language", () => {
  assert.equal(buildExplanations([{ key: "fear_framing", score: 0.1 }]), undefined);
});
