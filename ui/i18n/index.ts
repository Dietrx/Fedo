/**
 * All on-screen text of the overlay, popup and dashboard. One file per language (en.ts is the source, de.ts translates it);
 * the list of languages, technique and topic names live in contracts/locales.ts so ai/ and ui/ say the same thing.
 * Which language: the popup's "Language" choice (UiPrefs.lang); "auto" = the browser's language if Fedo speaks it, else English.
 */
import type { AnalysisResult, IntensityLevel, SignalKey, TopicKey } from "@contracts";
import { LANGS, LANG_NAMES, langOf, resolveLang, signalDescription, signalLabel, SIGNALS, topicName, type Lang, type LangPref } from "@contracts";
import { en, type Dict } from "./en";
import { de } from "./de";

export { LANGS, LANG_NAMES, langOf, resolveLang, type Lang, type LangPref };
export type StrKey = keyof Dict;

const STR: Record<Lang, Dict> = { en, de };

/** The language the browser asks for (what "auto" resolves to). */
export const browserLang = (): Lang => langOf(typeof navigator !== "undefined" ? navigator.language : undefined);
/** Default when nothing is saved yet: follow the browser. */
export const uiLang = browserLang;

/** Look up a string and fill `{name}` placeholders. Unknown placeholders stay visible (easy to spot in review). */
export function t(lang: Lang, key: StrKey, vars: Record<string, string | number> = {}): string {
  const s = STR[lang]?.[key] ?? en[key];
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

/** "78%" in English, "78 %" in German (German typography puts a space before the percent sign). */
export const pctL = (score: number, lang: Lang) => `${Math.round(score * 100)}${lang === "de" ? " %" : "%"}`;

export const levelWord = (level: IntensityLevel, lang: Lang) => (level === "none" ? "" : t(lang, `level.${level}`));

/** One plain sentence per technique for the buddy's speech bubble. Unknown keys (added to contracts later) fall back to the label. */
export function techniqueSentence(key: SignalKey, score: number, lang: Lang): string {
  const k = `say.${key}` as StrKey;
  const base = k in en ? t(lang, k) : techniqueLabel(key, lang);
  return `${base} · ${pctL(score, lang)}`;
}

export const techniqueLabel = (key: SignalKey, lang: Lang) => signalLabel(key, lang);
export const techniqueDescription = (key: SignalKey, lang: Lang) => signalDescription(key, lang);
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
