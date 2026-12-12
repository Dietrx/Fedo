/**
 * GLUE: the reader's language, and what a language change means for results the page already holds.
 * Pure (no chrome.*, no DOM): the callers pass in what they read from storage and from `navigator.language`.
 */
import { resolveLang, type AnalysisResult, type Lang, type MediaVerdict } from "@contracts";

/** `stored` = the value under UI_PREFS_KEY (the popup's preferences). Its `.lang` when it is a string, else nothing. */
export function langFromPrefs(stored: unknown): string | undefined {
  if (!stored || typeof stored !== "object") return undefined;
  const lang = (stored as { lang?: unknown }).lang;
  return typeof lang === "string" ? lang : undefined;
}

/**
 * The language Contra speaks to this reader. ONE resolver for the page, the popup and the background: an explicit choice
 * wins, "auto" (or nothing usable stored) follows `browserTag`, which every caller takes from `navigator.language`.
 */
export function readerLang(stored: unknown, browserTag: string | undefined): Lang {
  return resolveLang(langFromPrefs(stored), browserTag);
}

/**
 * After a language change, for ONE entry of the page script.
 * `own` = verdicts the glue got itself (single pictures, video frames). They are never produced again, so their
 * model-written sentence (old language) is dropped and the estimate stays: nothing is sent or paid twice.
 * `reanalyse` = the ANALYZER's own result holds model-written text (a picture reason that is not one of `own`, or a
 * `synthetic_media` signal with evidence): only then a new analysis is worth a request.
 */
export function afterLangChange(result: AnalysisResult | undefined, own: MediaVerdict[] | undefined): { own: MediaVerdict[] | undefined; reanalyse: boolean } {
  const kept = own?.map((v) => (v.provider === "vision" && v.reason ? { ...v, reason: undefined } : v));
  const mine = new Set(own?.map((v) => v.mediaIndex));
  const reanalyse =
    !!result &&
    ((result.media ?? []).some((m) => !!m.reason && m.provider === "vision" && !mine.has(m.mediaIndex)) ||
      result.signals.some((s) => s.key === "synthetic_media" && !!s.evidence));
  return { own: kept, reanalyse };
}
