/**
 * Languages Fedo speaks, shared by ai/ (explanations) and ui/ (all on-screen text).
 * English is the source language: every text exists in English first, other languages translate it.
 *
 * Adding a language (e.g. "fr"):
 *   1. add it to LANGS and LANG_NAMES below
 *   2. add its technique and topic names to SIGNAL_LABELS / TOPIC_LABELS (missing ones fall back to English)
 *   3. copy ui/i18n/en.ts to ui/i18n/fr.ts, translate, register it in ui/i18n/index.ts (the typecheck lists missing keys)
 *   4. add the explanation phrases in ai/explain.ts (PHRASES)
 *   5. add extension/_locales/fr/messages.json (store name and description)
 * `npm run test:ui` checks that every language has every key with the same placeholders.
 */
import type { SignalKey, TopicKey } from "./types";
import { SIGNALS } from "./signals";
import { TOPICS } from "./topics";

export const LANGS = ["en", "de"] as const;
export type Lang = (typeof LANGS)[number];
/** What the user can pick: a fixed language, or "auto" = the browser's language if Fedo speaks it, else English. */
export type LangPref = "auto" | Lang;
export const DEFAULT_LANG: Lang = "en";

/** Each language's name in that language (for the picker). */
export const LANG_NAMES: Record<Lang, string> = { en: "English", de: "Deutsch" };

const isLang = (v: string): v is Lang => (LANGS as readonly string[]).includes(v);

/** "de", "de-AT", "en_GB" → the matching Fedo language; anything Fedo does not speak → English. */
export function langOf(tag: string | undefined | null): Lang {
  const base = (tag ?? "").toLowerCase().split(/[-_]/)[0] ?? "";
  return isLang(base) ? base : DEFAULT_LANG;
}

/** The language to show: an explicit choice wins, "auto" (or nothing saved) follows the browser. */
export function resolveLang(pref: LangPref | string | undefined, browserTag: string | undefined | null): Lang {
  return pref && pref !== "auto" && isLang(pref) ? pref : langOf(browserTag);
}

/** Technique names. English comes from contracts/signals.ts; other languages translate it. */
export const SIGNAL_LABELS: Record<Exclude<Lang, "en">, Partial<Record<SignalKey, string>>> = {
  de: {
    political_content: "Politischer Inhalt",
    political_persuasion: "Politische Überzeugung",
    fear_framing: "Angst-Framing",
    anger_framing: "Wut-Framing",
    us_vs_them: "Wir gegen die",
    scapegoating: "Sündenbock",
    urgency_language: "Zeitdruck",
    sensationalism: "Reißerische Sprache",
    conspiracy_framing: "Verschwörungs-Framing",
    factual_claim: "Behauptung ohne Quelle",
    personal_attack: "Persönlicher Angriff",
    dehumanizing_language: "Entmenschlichende Sprache",
    engagement_bait: "Interaktions-Köder",
    commercial_persuasion: "Werbung",
    possible_ai_slop: "Möglicher KI-Text",
    synthetic_media: "Spuren synthetischer Medien",
  },
};

/** Short "what it means" line per technique (English from contracts/signals.ts). */
export const SIGNAL_DESCRIPTIONS: Record<Exclude<Lang, "en">, Partial<Record<SignalKey, string>>> = {
  de: {
    political_content: "Es geht um Politik, Parteien oder Wahlen.",
    political_persuasion: "Will dich von einer politischen Position überzeugen.",
    fear_framing: "Macht Angst, um zu überzeugen.",
    anger_framing: "Macht wütend, um zu überzeugen.",
    us_vs_them: "Teilt Menschen in „wir“ und „die“.",
    scapegoating: "Gibt einer Gruppe die Schuld an großen Problemen.",
    urgency_language: "Drängt dich, sofort zu handeln oder zu teilen.",
    sensationalism: "Übertriebene, schockierende Wortwahl.",
    conspiracy_framing: "Deutet geheime Mächte oder Vertuschung an.",
    factual_claim: "Nennt Fakten oder Zahlen ohne Quelle.",
    personal_attack: "Greift eine Person an statt ihr Argument.",
    dehumanizing_language: "Beschreibt Menschen als weniger als Menschen.",
    engagement_bait: "Fischt nach Likes, Kommentaren und Shares.",
    commercial_persuasion: "Will dir etwas verkaufen.",
    possible_ai_slop: "Text mit Mustern massenhaft generierter Inhalte.",
    synthetic_media: "Bild oder Video zeigt Spuren von KI-Erzeugung.",
  },
};

export const TOPIC_LABELS: Record<Exclude<Lang, "en">, Partial<Record<TopicKey, string>>> = {
  de: Object.fromEntries(Object.entries(TOPICS).map(([k, v]) => [k, v.labelDe])) as Partial<Record<TopicKey, string>>,
};

export function signalLabel(key: SignalKey, lang: Lang): string {
  return (lang === "en" ? undefined : SIGNAL_LABELS[lang][key]) ?? SIGNALS[key]?.label ?? key;
}
export function signalDescription(key: SignalKey, lang: Lang): string {
  return (lang === "en" ? undefined : SIGNAL_DESCRIPTIONS[lang][key]) ?? SIGNALS[key]?.description ?? "";
}
export function topicName(key: TopicKey, lang: Lang): string {
  return (lang === "en" ? undefined : TOPIC_LABELS[lang][key]) ?? TOPICS[key]?.label ?? key;
}
