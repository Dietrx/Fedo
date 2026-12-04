import test from "node:test";
import assert from "node:assert/strict";
import { import2020, import2023, import2024 } from "../importers";
import { semeval2023 } from "../mapping";

test("2020 TC spans aggregate at article level, retain overlapping labels and count Unicode code points", () => {
  const texts = new Map([["7", "😮 Take cover."]]);
  const labels = "7\tAppeal_to_fear-prejudice\t2\t12\n7\tLoaded_Language\t7\t12\n7\tName_Calling,Labeling\t7\t12";
  const [r] = import2020(texts, labels);
  assert.deepEqual(r?.labels, { fear_framing: 1, personal_attack: 1 });
  assert.equal(r?.text, texts.get("7"));
  assert.throws(() => import2020(texts, labels + "\n7\tDoubt\t12\t14"), /span/);
  assert.throws(() => import2020(texts, "7\tNew_Technique\t0\t1"), /Unknown technique/);
});
test("2023 uses the requested language, one-based paragraph id, explicit empty labels and repeated rows", () => {
  assert.equal(Object.keys(semeval2023).length, 23);
  const texts = new Map([["9", "Titel\n\nJetzt handeln! Du Clown.\nEine kurze Nachschrift."]]);
  const [r, empty] = import2023(texts, "9\t3\tAppeal_to_Time,Repetition\n9\t3\tName_Calling-Labeling\n9\t4\t", "de", true);
  assert.equal(r?.text, "Jetzt handeln! Du Clown.");
  assert.equal(r?.lang, "de");
  assert.deepEqual(r?.labels, { fear_framing: 0, urgency_language: 1, sensationalism: 0, personal_attack: 1 });
  assert.equal(empty?.labels.urgency_language, 0);
  assert.equal(import2023(texts, "9\t2\tDoubt", "de", false, true)[0]?.text, r?.text);
  assert.throws(() => import2023(texts, "9\t2\tDoubt", "de"), /Missing paragraph/);
});
test("2024 imports JSON text and labels; null mappings cannot turn into Fedo negatives", () => {
  const rows = import2024([{ id: 12, text: "The club's hapless clown.", labels: ["Name calling/Labeling", "Smears", "Transfer"] },
    { id: "14", text: "A splash of colour.", labels: ["Presenting Irrelevant Data (Red Herring)"] }], "en");
  assert.equal(rows[0]?.id, "se24-en-12");
  assert.deepEqual(rows[0]?.labels, { personal_attack: 1 });
  assert.deepEqual(rows[1]?.labels, {});
  assert.throws(() => import2024([{ id: "4", text: "Missing gold" }], "de"));
});
