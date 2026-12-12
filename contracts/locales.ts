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
import { POST_SITUATIONS, type AdNotice, type ArticleSignalKey, type PostKind, type PostSituation, type SignalKey, type TopicKey } from "./types";
import { ARTICLE_SIGNALS, RESEARCH, SIGNALS } from "./signals";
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
    synthetic_media: "Mögliche KI-Medien",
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
    synthetic_media: "Schätzung eines KI-Modells, ob Bild oder Video Anzeichen von KI-Erzeugung zeigt. Kein Beweis.",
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

// ── Contra: texts that ai/ and ui/ must say identically ──────────────────────────────────
// Decision (architect): these live HERE, not in ui/i18n, so the overlay, the dashboard and the tools page read one table
// and the two ui builders never edit the same strings.

/**
 * The storage key of the popup's own preferences (language, layout, theme, …). UI-owned VALUE (ui/prefs.ts), shared NAME.
 * Producer: ui/prefs.ts writes it. Consumer: glue (reads `.lang` to add the reader's language to every analysis request).
 */
export const UI_PREFS_KEY = "fedo.ui.prefs";

/**
 * "What it does to you": one line per technique, said to the reader. Shown under every technique at or above the threshold.
 * Producer: this table. Consumer: ui (overlay panel rows, dashboard). No entry for the topic `political_content`.
 * Wording rule: what the TECHNIQUE does to a reader, never what the author wants.
 */
export const SIGNAL_EFFECTS: Record<Lang, Partial<Record<SignalKey, string>>> = {
  en: {
    political_persuasion: "Pushes you toward a political side. Ask what the other side would say.",
    fear_framing: "Fear pulls your attention to the threat. You check less and agree faster.",
    anger_framing: "Outrage makes you want to react and share before you check.",
    us_vs_them: "Puts you on a side. What the other side says then counts less, whatever the facts are.",
    scapegoating: "One group to blame makes a complicated problem feel simple and points your anger at people.",
    urgency_language: "Time pressure leaves no room to think or check.",
    sensationalism: "Big words make something feel more important and more certain than it is.",
    conspiracy_framing: "Makes missing proof look like proof: “they are hiding it” cannot be disproved.",
    factual_claim: "A number without a source sounds like a fact. You cannot tell from the post whether it is true.",
    personal_attack: "Turns you against the person, so the argument is never looked at.",
    dehumanizing_language: "Makes it easier to feel nothing for the people described.",
    engagement_bait: "Gets you to like, reply or share. That shows the post to more people.",
    commercial_persuasion: "Wants you to buy or sign up. Without an ad label it reads like a personal tip.",
    possible_ai_slop: "Mass-produced text fills the feed and takes attention without saying much.",
    synthetic_media: "A generated picture can show something that never happened. This is an estimate, not proof.",
  },
  de: {
    political_persuasion: "Schiebt dich in eine politische Richtung. Frag dich, was die Gegenseite sagen würde.",
    fear_framing: "Angst lenkt den Blick auf die Gefahr. Man prüft weniger und stimmt schneller zu.",
    anger_framing: "Empörung macht Lust, sofort zu reagieren und zu teilen, bevor man prüft.",
    us_vs_them: "Stellt dich auf eine Seite. Was die andere Seite sagt, zählt dann weniger, egal was stimmt.",
    scapegoating: "Ein Schuldiger lässt ein kompliziertes Problem einfach wirken und lenkt deinen Ärger auf Menschen.",
    urgency_language: "Zeitdruck lässt keinen Raum zum Nachdenken oder Prüfen.",
    sensationalism: "Große Worte lassen etwas wichtiger und sicherer wirken, als es ist.",
    conspiracy_framing: "Lässt fehlende Belege wie einen Beleg wirken: „Das wird verschwiegen“ lässt sich nicht widerlegen.",
    factual_claim: "Eine Zahl ohne Quelle klingt wie eine Tatsache. Ob sie stimmt, sagt dir der Post nicht.",
    personal_attack: "Richtet dich gegen die Person. Das Argument wird dann gar nicht mehr geprüft.",
    dehumanizing_language: "Macht es leichter, mit den beschriebenen Menschen kein Mitgefühl zu haben.",
    engagement_bait: "Bringt dich dazu zu liken, zu antworten oder zu teilen. So sehen den Post mehr Menschen.",
    commercial_persuasion: "Will, dass du kaufst oder dich anmeldest. Ohne Kennzeichnung wirkt Werbung wie ein persönlicher Tipp.",
    possible_ai_slop: "Massenhaft erzeugter Text füllt den Feed und kostet Aufmerksamkeit, ohne viel zu sagen.",
    synthetic_media: "Ein erzeugtes Bild kann etwas zeigen, das nie passiert ist. Das ist eine Schätzung, kein Beweis.",
  },
};
/** The effect line of a technique in the reader's language (English as fallback); undefined for keys without one (topics). */
export function signalEffect(key: SignalKey, lang: Lang): string | undefined {
  return SIGNAL_EFFECTS[lang]?.[key] ?? SIGNAL_EFFECTS.en[key];
}

/**
 * The research line of a technique in other languages (English: RESEARCH in contracts/signals.ts). Author names, years and venues stay as they are.
 * Producer: this table. Consumer: ui (the "what is this" box and the focus panel), through `researchLine()`.
 */
export const RESEARCH_LINES: Record<Exclude<Lang, "en">, Partial<Record<SignalKey, string>>> = {
  de: {
    fear_framing: "Da San Martino et al. 2019 (EMNLP) / SemEval-2020 Task 11: „Appell an die Angst“ ist eine der 14 katalogisierten Propagandatechniken.",
    anger_framing: "Brady et al. 2017 (PNAS): Jedes moralisch-emotionale Wort erhöhte die Retweet-Rate um etwa 20 %.",
    us_vs_them: "Rathje, Van Bavel & van der Linden 2021 (PNAS): Wörter über die Gegengruppe erhöhten die Chance, geteilt zu werden, um etwa 67 %.",
    scapegoating: "Roozenbeek et al. 2022 (Science Advances): Sündenbock-Rhetorik gehört zu den Techniken, die Menschen im Inokulationstraining erkennen lernen.",
    personal_attack: "Roozenbeek et al. 2022 (Science Advances): Angriffe auf die Person (ad hominem) sind eine Kerntechnik in der Inokulationsforschung.",
    dehumanizing_language: "Da San Martino et al. 2019 (EMNLP): Technik „Beschimpfung / Etikettierung“; entmenschlichende Begriffe sind ihre stärkste Form.",
    conspiracy_framing: "SemEval-2020 Task 11: „Zweifel säen“ und „kausale Vereinfachung“; Vosoughi, Roy & Aral 2018 (Science): Falschmeldungen wurden mit etwa 70 % höherer Wahrscheinlichkeit weiterverbreitet.",
    factual_claim: "Pennycook et al. 2021 (Nature): Wer im Moment des Teilens an Genauigkeit erinnert wird, verbreitet weniger Falschinformationen.",
    sensationalism: "Da San Martino et al. 2019 (EMNLP): „Übertreibung / Verharmlosung“ und „wertende Sprache“.",
    urgency_language: "Roozenbeek & van der Linden 2019 („Bad News“): Künstlicher Zeitdruck ist eine der trainierten Manipulationstechniken.",
    engagement_bait: "Vosoughi, Roy & Aral 2018 (Science): Neuheit und emotionale Reaktionen, nicht Wahrheit, treiben die Verbreitung.",
  },
};
/** The research line of a technique in the reader's language (English as fallback); undefined when there is none. */
export function researchLine(key: SignalKey, lang: Lang): string | undefined {
  return (lang === "en" ? undefined : RESEARCH_LINES[lang][key]) ?? RESEARCH[key];
}

/**
 * Article-only signals (ARTICLE_SIGNALS in contracts/signals.ts) in every language: name, the estimate-worded description, and the
 * "what it does to you" line. Producer: this table. Consumer: ui (the one line under an article), through the three functions below.
 */
export const ARTICLE_SIGNAL_TEXTS: Record<Lang, Record<ArticleSignalKey, { label: string; description: string; effect: string }>> = {
  en: {
    one_sided_framing: {
      label: ARTICLE_SIGNALS.one_sided_framing.label,
      description: ARTICLE_SIGNALS.one_sided_framing.description,
      effect: "You only hear one side. The other side's best argument never reaches you.",
    },
  },
  de: {
    one_sided_framing: {
      label: "Einseitige Darstellung",
      description: "Schätzung eines KI-Modells: Dieser Artikel zeigt eine Seite eines umstrittenen Themas. Eine Antwort der anderen Seite steht im gelesenen Text nicht.",
      effect: "Du hörst nur eine Seite. Das beste Argument der anderen Seite erreicht dich nicht.",
    },
  },
};
export function articleSignalLabel(key: ArticleSignalKey, lang: Lang): string {
  return ARTICLE_SIGNAL_TEXTS[lang]?.[key]?.label ?? ARTICLE_SIGNALS[key]?.label ?? key;
}
export function articleSignalDescription(key: ArticleSignalKey, lang: Lang): string {
  return ARTICLE_SIGNAL_TEXTS[lang]?.[key]?.description ?? ARTICLE_SIGNALS[key]?.description ?? "";
}
export function articleSignalEffect(key: ArticleSignalKey, lang: Lang): string | undefined {
  return ARTICLE_SIGNAL_TEXTS[lang]?.[key]?.effect ?? ARTICLE_SIGNAL_TEXTS.en[key]?.effect;
}

/**
 * Names of the post kinds (`AnalysisResult.postKind`). Producer: this table. Consumer: ui chip, dashboard.
 * The chip says how the post is WRITTEN, not whether it is right (see `POST_KIND_NOTE`).
 */
export const POST_KIND_LABELS: Record<Lang, Record<PostKind, string>> = {
  en: { opinion: "Opinion", claim: "Claim", news: "News report", advertising: "Advertising", question: "Question", humour: "Humour or satire" },
  de: { opinion: "Meinung", claim: "Behauptung", news: "Nachricht", advertising: "Werbung", question: "Frage", humour: "Humor oder Satire" },
};
/** Tooltip per kind: what the chip means. */
export const POST_KIND_HINTS: Record<Lang, Record<PostKind, string>> = {
  en: {
    opinion: "The author's own view, judgement or prediction. Includes rhetorical questions that state a view.",
    claim: "States something as fact that could be checked, without naming a source.",
    news: "Written as a report of an event, with a source, outlet or link.",
    advertising: "Promotes a product, service or offer, or carries the platform's ad label.",
    question: "Really asks for information or advice.",
    humour: "A joke, parody or meme rather than a sincere statement.",
  },
  de: {
    opinion: "Die eigene Sicht, Wertung oder Vorhersage der Person. Auch rhetorische Fragen, die eine Meinung ausdrücken.",
    claim: "Stellt etwas Überprüfbares als Tatsache hin, ohne eine Quelle zu nennen.",
    news: "Als Bericht über ein Ereignis geschrieben, mit Quelle, Medium oder Link.",
    advertising: "Bewirbt ein Produkt, einen Dienst oder ein Angebot oder trägt den Werbehinweis der Plattform.",
    question: "Fragt wirklich nach Information oder Rat.",
    humour: "Ein Witz, eine Parodie oder ein Meme, keine ernst gemeinte Aussage.",
  },
};
/** One line under the kind chip in the panel. */
export const POST_KIND_NOTE: Record<Lang, string> = {
  en: "How the post is written, not whether it is right.",
  de: "Wie der Post formuliert ist, nicht ob er stimmt.",
};
export function postKindLabel(kind: PostKind, lang: Lang): string {
  return POST_KIND_LABELS[lang]?.[kind] ?? POST_KIND_LABELS.en[kind] ?? kind;
}
export function postKindHint(kind: PostKind, lang: Lang): string {
  return POST_KIND_HINTS[lang]?.[kind] ?? POST_KIND_HINTS.en[kind] ?? "";
}

/**
 * Names of the advertising chip (`AnalysisResult.ad.kind`). Producer: this table. Consumer: ui chip, panel, dashboard count.
 * Wording rule: the words describe the POST and what was (not) found in it, never that a person hides or deceives.
 */
export const AD_LABELS: Record<Lang, Record<AdNotice["kind"], string>> = {
  en: { hidden: "Hidden advertising", labelled: "Labelled advertising", open: "Advertising" },
  de: { hidden: "Versteckte Werbung", labelled: "Gekennzeichnete Werbung", open: "Werbung" },
};
export function adLabel(kind: AdNotice["kind"], lang: Lang): string {
  return AD_LABELS[lang]?.[kind] ?? AD_LABELS.en[kind] ?? kind;
}

/**
 * The context row (`AnalysisResult.situation`). Wording rule: the words name the situation or what the post does, never a side and never an intention.
 */
export const SITUATION_LABELS: Record<Lang, Record<PostSituation, string>> = {
  en: { election: "Election or referendum", fundraising: "Call for donations", civic_action: "Call to petition, protest or boycott", legal_case: "Court case or investigation" },
  de: { election: "Wahl oder Volksabstimmung", fundraising: "Spendenaufruf", civic_action: "Aufruf zu Petition, Protest oder Boykott", legal_case: "Gerichtsverfahren oder Ermittlungen" },
};
export const SITUATION_HINTS: Record<Lang, Record<PostSituation, string>> = {
  en: {
    election: "The post refers to a coming, running or just finished election or referendum.",
    fundraising: "The post asks you to give money to a cause, a person or an organisation.",
    civic_action: "The post asks you to sign a petition, join a protest or strike, boycott something or contact a politician.",
    legal_case: "The post refers to a specific trial, lawsuit or criminal investigation.",
  },
  de: {
    election: "Der Post bezieht sich auf eine anstehende, laufende oder gerade beendete Wahl oder Volksabstimmung.",
    fundraising: "Der Post bittet darum, Geld für ein Anliegen, eine Person oder eine Organisation zu geben.",
    civic_action: "Der Post ruft dazu auf, eine Petition zu unterschreiben, bei einem Protest oder Streik mitzumachen, etwas zu boykottieren oder Abgeordnete anzuschreiben.",
    legal_case: "Der Post bezieht sich auf ein bestimmtes Gerichtsverfahren, eine Klage oder strafrechtliche Ermittlungen.",
  },
};
/** The quiet lead word of the line in Details. */
export const SITUATION_HEADING: Record<Lang, string> = { en: "Context", de: "Kontext" };
/** Appended to every hint in the tooltip. */
export const SITUATION_NOTE: Record<Lang, string> = {
  en: "An AI model's reading of the post. It can be wrong.",
  de: "So liest ein KI-Modell den Post. Das kann falsch sein.",
};
export function situationLabel(key: PostSituation, lang: Lang): string {
  return SITUATION_LABELS[lang]?.[key] ?? SITUATION_LABELS.en[key] ?? key;
}
export function situationHint(key: PostSituation, lang: Lang): string {
  return SITUATION_HINTS[lang]?.[key] ?? SITUATION_HINTS.en[key] ?? "";
}
/** Storage and message data cross a boundary: the one guard ui and log use. */
export const isPostSituation = (x: unknown): x is PostSituation => typeof x === "string" && (POST_SITUATIONS as readonly string[]).includes(x);
