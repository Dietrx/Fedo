/**
 * Contra: the context row in Details. One quiet line under the "About" tags, e.g. "Context  Election or referendum · an estimate",
 * built from `AnalysisResult.situation` (code name `situation`; the reader sees "Context"). Pure: strings in, a string out, no DOM.
 * Details only: never on the resting chip, never in the unfolded line, never in the buddy bubble. Always worded as an estimate,
 * the hint plus the note ("It can be wrong.") as its tooltip; no number, no button, no badge, no colour of its own.
 * A missing or malformed situation (an old cached result, Local mode, a fallback, garbage from storage) gives the empty string:
 * no row and no gap.
 */
import { isPostSituation, SITUATION_HEADING, SITUATION_NOTE, situationHint, situationLabel, type AnalysisResult, type PostSituation } from "@contracts";
import { esc } from "./html";
import { t, type Lang } from "./i18n";

/** The situation key when `r.situation` is well formed (a known key and a finite score in 0..1), else undefined. Never throws. */
export function validSituation(r: Pick<AnalysisResult, "situation"> | undefined): PostSituation | undefined {
  const s: unknown = r?.situation;
  if (!s || typeof s !== "object") return undefined;
  const { key, score } = s as { key?: unknown; score?: unknown };
  if (!isPostSituation(key)) return undefined;
  if (typeof score !== "number" || !Number.isFinite(score) || score < 0 || score > 1) return undefined;
  return key;
}

/** The context row of the Details panel, or "" when the result carries no valid situation. */
export function situationLine(r: AnalysisResult, lang: Lang): string {
  const key = validSituation(r);
  if (!key) return "";
  return `<div class="tags sit"><span class="ab">${esc(SITUATION_HEADING[lang] ?? SITUATION_HEADING.en)}</span><span class="topic" title="${esc(`${situationHint(key, lang)} ${SITUATION_NOTE[lang] ?? SITUATION_NOTE.en}`)}">${esc(t(lang, "article.estimate", { label: situationLabel(key, lang) }))}</span></div>`;
}
