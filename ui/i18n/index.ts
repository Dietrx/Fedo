/**
 * All on-screen text of the overlay, popup and dashboard. One file per language (en.ts is the source, de.ts translates it);
 * the list of languages, technique and topic names live in contracts/locales.ts so ai/ and ui/ say the same thing.
 * Which language: the popup's "Language" choice (UiPrefs.lang); "auto" = the browser's language if Fedo speaks it, else English.
 */
import type { AnalysisResult, IntensityLevel, SignalKey, TopicKey } from "@contracts";
import { LANGS, LANG_NAMES, langOf, resolveLang, signalDescription, signalLabel, SIGNALS, topicName, type Lang, type LangPref } from "@contracts";
import { isTopic } from "../theme";
import { en, type Dict } from "./en";
import { de } from "./de";

export { LANGS, LANG_NAMES, langOf, resolveLang, type Lang, type LangPref };
export type StrKey = keyof Dict;

const STR: Record<Lang, Dict> = { en, de };

/** The language the browser asks for (what "auto" resolves to). */
export const browserLang = (): Lang => langOf(typeof navigator !== "undefined" ? navigator.language : undefined);

/** Look up a string and fill `{name}` placeholders. Unknown placeholders stay visible (easy to spot in review). */
export function t(lang: Lang, key: StrKey, vars: Record<string, string | number> = {}): string {
  const s = STR[lang]?.[key] ?? en[key];
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

/** "78%" in English, "78 %" in German (German typography puts a space before the percent sign). */
export const pctL = (score: number, lang: Lang) => `${Math.round(score * 100)}${lang === "de" ? " %" : "%"}`;

export const levelWord = (level: IntensityLevel, lang: Lang) => (level === "none" ? "" : t(lang, `level.${level}`));

/**
 * `synthetic_media` is an AI model's guess about the picture whose false-alarm rate was never measured. Wherever a
 * technique shows a number or a bar, this one shows the word "estimate" and nothing that encodes its score.
 */
export const isEstimate = (key: SignalKey) => key === "synthetic_media";
/** From this score up the model "sees possible signs" (the same line as the media pill, ai/media-check.ts). */
const SIGNS_FROM = 0.5;

/**
 * `possible_ai_slop` is a match on the FORM of a post (rules, or a model's answer about the form). The contract's own label and
 * description still say "AI-generated"; the ui never shows those: it names the pattern, with the word "pattern" instead of a percentage.
 */
export const isPattern = (key: SignalKey) => key === "possible_ai_slop";

/** What stands next to a technique's name: its score, the word "estimate" for the picture guess, the word "pattern" for the mass-content pattern. */
export const signalValue = (key: SignalKey, score: number, lang: Lang) =>
  isEstimate(key) ? t(lang, "signal.estimate") : isPattern(key) ? t(lang, "signal.pattern") : pctL(score, lang);

/**
 * The techniques a list shows: all of them, except a picture estimate that found nothing. The other techniques show a
 * low number there; the bare word "estimate" next to an ordinary photo would read like a hit.
 */
export const listedSignals = <T extends { key: SignalKey; score: number }>(signals: readonly T[]): T[] =>
  signals.filter((s) => !(isEstimate(s.key) && s.score < SIGNS_FROM));

/** True when the picture estimate is the only technique that counted for the overall level (≥ 0.5; topics never count). */
export function estimateOnly(signals: readonly { key: SignalKey; score: number }[]): boolean {
  const counted = signals.filter((s) => s.score >= SIGNS_FROM && !isTopic(s.key));
  return counted.length > 0 && counted.every((s) => isEstimate(s.key));
}

/**
 * What stands next to the overall level: its score. When the level rests on the picture estimate alone, that number
 * would be the same unmeasured guess in another place → the word "estimate" (the level itself is unchanged).
 */
export const overallValue = (r: { signals: readonly { key: SignalKey; score: number }[]; overall?: { score: number } }, lang: Lang) =>
  estimateOnly(r.signals) ? t(lang, "signal.estimate") : pctL(r.overall?.score ?? 0, lang);

/** One plain sentence per technique for the buddy's speech bubble. Unknown keys (added to contracts later) fall back to the label. */
export function techniqueSentence(key: SignalKey, score: number, lang: Lang): string {
  const k = `say.${key}` as StrKey;
  const base = k in en ? t(lang, k) : techniqueLabel(key, lang);
  return `${base} · ${signalValue(key, score, lang)}`;
}

/** The name of a technique as the ui shows it. The mass-content pattern has its own (never "AI-generated"). */
export const techniqueLabel = (key: SignalKey, lang: Lang) => (isPattern(key) ? t(lang, "label.possible_ai_slop") : signalLabel(key, lang));
/** "What it means" line of a technique. The picture estimate and the mass-content pattern have their own, in every language. */
export const techniqueDescription = (key: SignalKey, lang: Lang) =>
  isEstimate(key) ? t(lang, "desc.synthetic_media") : isPattern(key) ? t(lang, "desc.possible_ai_slop") : signalDescription(key, lang);
export const topicLabel = (key: TopicKey, lang: Lang) => topicName(key, lang);

/** "Political topic" (English keeps its old wording), "Thema Politischer Inhalt" style elsewhere. */
export function topicSignalTag(key: SignalKey, lang: Lang): string {
  if (key === "political_content") return t(lang, "tag.politicalTopic");
  const label = lang === "en" ? (SIGNALS[key]?.label ?? key).replace(/ content$/i, "") : signalLabel(key, lang);
  return t(lang, "tag.topic", { label });
}

/** The "Why am I seeing this?" sentences in the reader's language; older results only carry the English one. */
export function explanationOf(r: Pick<AnalysisResult, "explanation" | "explanations">, lang: Lang): string | undefined {
  const own = r.explanations?.[lang];
  return typeof own === "string" && own ? own : typeof r.explanation === "string" ? r.explanation : undefined;
}

/**
 * Fill static HTML: data-i18n (text), data-i18n-aria (aria-label), data-i18n-title (title), data-i18n-placeholder.
 * The HTML keeps its English text as the default, so a page without script still reads.
 */
export function applyI18n(root: ParentNode, lang: Lang): void {
  root.querySelectorAll<HTMLElement>("[data-i18n]").forEach((el) => (el.textContent = t(lang, el.dataset.i18n as StrKey)));
  root.querySelectorAll<HTMLElement>("[data-i18n-aria]").forEach((el) => el.setAttribute("aria-label", t(lang, el.dataset.i18nAria as StrKey)));
  root.querySelectorAll<HTMLElement>("[data-i18n-title]").forEach((el) => el.setAttribute("title", t(lang, el.dataset.i18nTitle as StrKey)));
  root.querySelectorAll<HTMLElement>("[data-i18n-placeholder]").forEach((el) => el.setAttribute("placeholder", t(lang, el.dataset.i18nPlaceholder as StrKey)));
}

/** For tests: every dictionary, keyed by language. */
export const DICTS: Readonly<Record<Lang, Dict>> = STR;
