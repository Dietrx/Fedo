import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TOPIC_KEYS } from "@contracts";
import { isClaim, isPost, readRows, TEXT_KEYS } from "../data";

test("bilingual core has complete labels, independent texts and targeted hard negatives for each signal", () => {
  const rows = readRows("eval/gold/core.jsonl", isPost);
  assert.ok(rows.length >= 120);
  assert.equal(new Set(rows.map(r => r.text)).size, rows.length);
  assert.deepEqual(new Set(rows.flatMap(r => r.topics)), new Set(TOPIC_KEYS));
  for (const k of TEXT_KEYS) {
    assert.ok(rows.every(r => r.labels[k] !== undefined));
    const pos = rows.filter(r => r.labels[k] === 1);
    const hard = rows.filter(r => r.labels[k] === 0 && r.note === "Hard negative for " + k + ".");
    for (const subset of [pos, hard]) {
      assert.ok(subset.length >= 4, k);
      assert.deepEqual(new Set(subset.map(r => r.lang)), new Set(["en", "de"]));
    }
  }
});
test("regressions retain selective assertions, quotes, hashtags and allowed levels", () => {
  const rows = readRows("eval/gold/regression.jsonl", isPost);
  assert.equal(rows.length, 15);
  assert.deepEqual(rows[0]?.labels, { fear_framing: 0, factual_claim: 0, us_vs_them: 0, political_content: 0 });
  assert.ok(rows.some(r => r.quotedText));
  assert.ok(rows.some(r => r.hashtags?.length));
  assert.ok(rows.every(r => r.level?.length));
});
test("stable claims and subjective items cover both languages; media is empty", () => {
  const rows = readRows("eval/gold/claims.jsonl", isClaim);
  assert.ok(rows.filter(r => r.expected !== "unverifiable").length >= 40);
  assert.ok(rows.filter(r => r.expected === "unverifiable").length >= 8);
  for (const expected of ["supported", "unsupported", "unverifiable"]) {
    assert.deepEqual(new Set(rows.filter(r => r.expected === expected).map(r => r.lang)), new Set(["de", "en"]));
  }
  assert.equal(readFileSync("eval/gold/media.jsonl", "utf8").trim(), "");
});
