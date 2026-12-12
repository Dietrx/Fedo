/**
 * The reader's language (reader-lang.ts): which language the stored choice and the browser give, and what a language
 * change does to results the page already holds. No chrome.*, no network.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { AnalysisResult, MediaVerdict } from "@contracts";
import { afterLangChange, langFromPrefs, readerLang } from "./reader-lang";

const verdict = (mediaIndex: number, over: Partial<MediaVerdict> = {}): MediaVerdict => ({ mediaIndex, type: "image", aiScore: 0.7, label: "possible_ai", provider: "vision", ...over });
const result = (over: Partial<AnalysisResult> = {}): AnalysisResult => ({ itemId: "x:1", signals: [], source: "jev", ...over }) as AnalysisResult;

test("langFromPrefs: the stored choice when it is a string, nothing otherwise", () => {
  assert.equal(langFromPrefs({ lang: "de", layout: "strip" }), "de");
  assert.equal(langFromPrefs({ lang: "auto" }), "auto");
  assert.equal(langFromPrefs({ lang: 7 }), undefined);
  assert.equal(langFromPrefs({}), undefined);
  assert.equal(langFromPrefs(undefined), undefined);
  assert.equal(langFromPrefs(null), undefined);
  assert.equal(langFromPrefs("de"), undefined);
});

test("readerLang: an explicit choice wins over the browser", () => {
  assert.equal(readerLang({ lang: "de" }, "en-US"), "de");
  assert.equal(readerLang({ lang: "en" }, "de-DE"), "en");
});

test("readerLang: Automatic follows the tag it is GIVEN (the caller passes navigator.language)", () => {
  assert.equal(readerLang({ lang: "auto" }, "de-AT"), "de");
  assert.equal(readerLang({ lang: "auto" }, "de-DE"), "de");
  assert.equal(readerLang({ lang: "auto" }, "en-US"), "en");
});

test("readerLang: a language Contra does not speak falls back to English", () => {
  assert.equal(readerLang({ lang: "auto" }, "fr"), "en");
  assert.equal(readerLang({ lang: "auto" }, undefined), "en");
});

test("readerLang: garbage in storage means the browser's language", () => {
  assert.equal(readerLang("nonsense", "de-DE"), "de");
  assert.equal(readerLang({ lang: "klingon" }, "de"), "de");
  assert.equal(readerLang({ lang: 42 }, "en-GB"), "en");
  assert.equal(readerLang(undefined, "de"), "de");
  assert.equal(readerLang(null, "fr-FR"), "en");
});

test("afterLangChange: own vision verdicts lose their sentence and keep the estimate", () => {
  const own = [verdict(0, { reason: "the hands have six fingers", aiScore: 0.74, label: "possible_ai" }), verdict(1, { type: "video", label: "no_signs", aiScore: 0.1, reason: "nothing unusual" })];
  const out = afterLangChange(result({ media: own }), own);
  assert.deepEqual(
    out.own?.map((v) => [v.mediaIndex, v.label, v.aiScore, v.reason]),
    [
      [0, "possible_ai", 0.74, undefined],
      [1, "no_signs", 0.1, undefined],
    ],
  );
  // the stored verdicts themselves are not changed in place
  assert.equal(own[0]!.reason, "the hands have six fingers");
});

test("afterLangChange: a result whose only reasons belong to own verdicts needs no new analysis", () => {
  const own = [verdict(0, { reason: "smeared text on the sign" })];
  assert.equal(afterLangChange(result({ media: own }), own).reanalyse, false);
});

test("afterLangChange: an analyzer-made picture reason asks for a new analysis", () => {
  const own = [verdict(1, { reason: "smeared text on the sign" })];
  const fromAnalyzer = verdict(0, { reason: "melted jewellery at the left ear" });
  assert.equal(afterLangChange(result({ media: [fromAnalyzer, ...own] }), own).reanalyse, true);
  assert.equal(afterLangChange(result({ media: [fromAnalyzer] }), undefined).reanalyse, true);
});

test("afterLangChange: a synthetic_media signal with evidence asks for a new analysis, without evidence it does not", () => {
  assert.equal(afterLangChange(result({ signals: [{ key: "synthetic_media", score: 0.7, evidence: "warped fingers" }] }), undefined).reanalyse, true);
  assert.equal(afterLangChange(result({ signals: [{ key: "synthetic_media", score: 0.7 }] }), undefined).reanalyse, false);
  assert.equal(afterLangChange(result({ signals: [{ key: "fear_framing", score: 0.9, evidence: "they are coming for you" }] }), undefined).reanalyse, false);
});

test("afterLangChange: a platform label is a stated fact and is left as it is", () => {
  const label = verdict(0, { provider: "platform-label", aiScore: 1, label: "likely_ai", reason: "platform label: AI info" });
  const out = afterLangChange(result({ media: [label] }), [label]);
  assert.deepEqual(out.own, [label]);
  assert.equal(out.reanalyse, false);
  // …and a platform label made by the analyzer does not ask for a new analysis either
  assert.equal(afterLangChange(result({ media: [label] }), undefined).reanalyse, false);
});

test("afterLangChange: nothing there, nothing to do", () => {
  assert.deepEqual(afterLangChange(undefined, undefined), { own: undefined, reanalyse: false });
  assert.deepEqual(afterLangChange(result(), []), { own: [], reanalyse: false });
});
