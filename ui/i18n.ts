/**
 * German / English strings for everything new in v0.3 (buddy, focus, fact-check card, AI-media pill, popup features).
 * The older English strings in index.ts stay as they are, so the "hud" and "strip" layouts render exactly as before.
 * Wording rules (AGENT_PLAN §1): techniques and checkable claims, never verdicts on people or opinions;
 * AI media = "signs of", never proof; fact-checks = what the SOURCES FOUND say.
 */
import type { IntensityLevel, SignalKey, TopicKey } from "@contracts";
import { SIGNALS, TOPICS } from "@contracts";

export type Lang = "de" | "en";

/** "de", "de-DE", "de-AT" → German; everything else → English. */
export const langOf = (tag: string | undefined | null): Lang => (/^de(?:-|_|$)/i.test(tag ?? "") ? "de" : "en");
export const uiLang = (): Lang => langOf(typeof navigator !== "undefined" ? navigator.language : undefined);

const EN = {
  "buddy.name": "Fedo",
  "buddy.checked": "✓ {n} checked",
  "buddy.orb": "Fedo · {n} posts checked",
  "buddy.orbOpen": "Show Fedo's hint for this post",
  "buddy.orbFocus": "Open the big view",
  "buddy.why": "Why?",
  "buddy.checkClaim": "Check claim",
  "buddy.close": "Dismiss hint",
  "buddy.show": "Show post",
  "buddy.quiet": "Nothing stands out in this post",
  "buddy.pending": "Fedo is reading this post…",
  "buddy.error": "Fedo could not analyze this post",
  "buddy.insufficient": "Not enough text to assess",
  "buddy.idle": "Scroll on: Fedo checks each post as it comes into view.",
  "buddy.level": "Several techniques together · {level}",
  "buddy.claim": "This post makes a claim you can check",
  "buddy.media.likely.image": "This picture is likely AI-generated · {pct}",
  "buddy.media.likely.video": "This video is likely AI-generated · {pct}",
  "buddy.media.possible.image": "This picture shows possible signs of AI · {pct}",
  "buddy.media.possible.video": "This video shows possible signs of AI · {pct}",

  "focus.title": "Focus",
  "focus.collapse": "Collapse into the buddy",
  "focus.techniques": "All techniques",
  "focus.timeline": "Timeline",
  "focus.media": "Pictures and videos",
  "focus.claims": "Checkable claims",
  "focus.topics": "Topics",
  "focus.noTechniques": "No technique was measured.",
  "focus.idle": "Scroll: the post most in view shows up here.",
  "focus.cap": "Persuasion techniques · {n} of {all} above {pct}",
  "focus.clean": "No strong signals",
  "focus.listening": "Listening",

  "topics.about": "About",

  "level.low": "low",
  "level.medium": "medium",
  "level.high": "high",

  "fc.title": "Fact-check",
  "fc.check": "Check",
  "fc.pending": "Searching sources…",
  "fc.left": "{s} s left",
  "fc.supported": "Supported by sources",
  "fc.unsupported": "Not supported by sources",
  "fc.disputed": "Disputed",
  "fc.unverifiable": "Not checkable",
  "fc.confidence": "Confidence {pct}",
  "fc.uncalibrated": "(not calibrated yet)",
  "fc.sources": "Sources",
  "fc.noSources": "No sources found.",
  "fc.offline": "Not checked: local mode or no web search set up.",
  "fc.timeout": "No answer within 15 s.",
  "fc.error": "The check could not run. Try again later.",
  "fc.retry": "Try again",
  "fc.close": "Close the fact-check",
  "fc.needsCloud": "Fact-checks search the web, so they only run in Cloud mode. Switch it on in the Fedo popup. Local mode sends nothing.",
  "fc.off": "Fact-checks are switched off. Turn them on in the Fedo popup.",
  "fc.note": "Shows what the sources found say, not a verdict on a person.",
  "fc.marked": "Marked text",

  "media.likely": "Likely AI-generated",
  "media.possible": "Possible signs of AI",
  "media.none": "No signs of AI found",
  "media.unknown": "Not checkable",
  "media.hint": "A hint, not proof.",
  "media.source": "Source: {provider}",
  "media.reason": "Reason: {reason}",
  "media.close": "Hide this hint",
  "media.open": "{label} {pct}. Show details",
  "media.image": "Picture {n}",
  "media.video": "Video {n}",
  "provider.platform-label": "platform label",
  "provider.c2pa": "content credentials",
  "provider.detector": "detector",
  "provider.vision": "AI model",

  "popup.layout.buddy": "Buddy",
  "popup.layout.focus": "Focus",
  "popup.features": "Features",
  "popup.f.factCheck": "Fact-check claims",
  "popup.f.mediaCheck": "AI banner on pictures",
  "popup.f.reddit": "Reddit",
  "popup.f.facebook": "Facebook",
  "popup.f.instagram": "Instagram",
  "popup.f.webPages": "Page checks",
  "popup.experimental": "experimental",
  "popup.checkPage": "Check this page",
  "popup.checking": "Starting…",
  "popup.checkStarted": "Fedo is reading this page.",
  "popup.checkFailed": "Could not check this page: {reason}",
  "popup.checkOff": "Switch on page checks first.",
};

const DE: Record<keyof typeof EN, string> = {
  "buddy.name": "Fedo",
  "buddy.checked": "✓ {n} geprüft",
  "buddy.orb": "Fedo · {n} Posts geprüft",
  "buddy.orbOpen": "Fedos Hinweis zu diesem Post zeigen",
  "buddy.orbFocus": "Große Ansicht öffnen",
  "buddy.why": "Warum?",
  "buddy.checkClaim": "Behauptung prüfen",
  "buddy.close": "Hinweis schließen",
  "buddy.show": "Post zeigen",
  "buddy.quiet": "An diesem Post fällt nichts auf",
  "buddy.pending": "Fedo liest diesen Post…",
  "buddy.error": "Fedo konnte diesen Post nicht analysieren",
  "buddy.insufficient": "Zu wenig Text für eine Einschätzung",
  "buddy.idle": "Scroll weiter: Fedo prüft jeden Post, sobald er sichtbar wird.",
  "buddy.level": "Mehrere Techniken zusammen · {level}",
  "buddy.claim": "Hier steht eine Behauptung, die sich prüfen lässt",
  "buddy.media.likely.image": "Dieses Bild ist wahrscheinlich KI-erzeugt · {pct}",
  "buddy.media.likely.video": "Dieses Video ist wahrscheinlich KI-erzeugt · {pct}",
  "buddy.media.possible.image": "Dieses Bild zeigt mögliche KI-Spuren · {pct}",
  "buddy.media.possible.video": "Dieses Video zeigt mögliche KI-Spuren · {pct}",

  "focus.title": "Fokus",
  "focus.collapse": "Zum Buddy verkleinern",
  "focus.techniques": "Alle Techniken",
  "focus.timeline": "Zeitleiste",
  "focus.media": "Bilder und Videos",
  "focus.claims": "Prüfbare Behauptungen",
  "focus.topics": "Themen",
  "focus.noTechniques": "Es wurde keine Technik gemessen.",
  "focus.idle": "Scroll: Der Post, der am meisten zu sehen ist, erscheint hier.",
  "focus.cap": "Überzeugungstechniken · {n} von {all} ab {pct}",
  "focus.clean": "Keine starken Signale",
  "focus.listening": "Hört zu",

  "topics.about": "Thema",

  "level.low": "niedrig",
  "level.medium": "mittel",
  "level.high": "hoch",

  "fc.title": "Faktencheck",
  "fc.check": "Prüfen",
  "fc.pending": "Suche Quellen…",
  "fc.left": "noch {s} s",
  "fc.supported": "Von Quellen gestützt",
  "fc.unsupported": "Von Quellen nicht gestützt",
  "fc.disputed": "Umstritten",
  "fc.unverifiable": "Nicht prüfbar",
  "fc.confidence": "Sicherheit {pct}",
  "fc.uncalibrated": "(noch nicht kalibriert)",
  "fc.sources": "Quellen",
  "fc.noSources": "Keine Quellen gefunden.",
  "fc.offline": "Nicht geprüft: lokaler Modus oder keine Websuche eingerichtet.",
  "fc.timeout": "Keine Antwort innerhalb von 15 s.",
  "fc.error": "Die Prüfung konnte nicht laufen. Versuch es später noch einmal.",
  "fc.retry": "Nochmal",
  "fc.close": "Faktencheck schließen",
  "fc.needsCloud": "Faktenchecks suchen im Netz und laufen deshalb nur im Cloud-Modus. Du kannst ihn im Fedo-Popup einschalten. Der lokale Modus sendet nichts.",
  "fc.off": "Faktenchecks sind ausgeschaltet. Du kannst sie im Fedo-Popup einschalten.",
  "fc.note": "Zeigt, was gefundene Quellen sagen, kein Urteil über Personen.",
  "fc.marked": "Markierter Text",

  "media.likely": "Wahrscheinlich KI-erzeugt",
  "media.possible": "Mögliche KI-Spuren",
  "media.none": "Keine KI-Spuren gefunden",
  "media.unknown": "Nicht prüfbar",
  "media.hint": "Ein Hinweis, kein Beweis.",
  "media.source": "Herkunft: {provider}",
  "media.reason": "Grund: {reason}",
  "media.close": "Diesen Hinweis ausblenden",
  "media.open": "{label} {pct}. Details zeigen",
  "media.image": "Bild {n}",
  "media.video": "Video {n}",
  "provider.platform-label": "Plattform-Label",
  "provider.c2pa": "Content Credentials",
  "provider.detector": "Detektor",
  "provider.vision": "KI-Modell",

  "popup.layout.buddy": "Buddy",
  "popup.layout.focus": "Fokus",
  "popup.features": "Funktionen",
  "popup.f.factCheck": "Behauptungen prüfen",
  "popup.f.mediaCheck": "KI-Hinweis auf Bildern",
  "popup.f.reddit": "Reddit",
  "popup.f.facebook": "Facebook",
  "popup.f.instagram": "Instagram",
  "popup.f.webPages": "Seiten prüfen",
  "popup.experimental": "experimentell",
  "popup.checkPage": "Diese Seite prüfen",
  "popup.checking": "Starte…",
  "popup.checkStarted": "Fedo liest diese Seite.",
  "popup.checkFailed": "Diese Seite ließ sich nicht prüfen: {reason}",
  "popup.checkOff": "Schalte zuerst „Seiten prüfen“ ein.",
};

export type StrKey = keyof typeof EN;
const STR: Record<Lang, Record<StrKey, string>> = { en: EN, de: DE };

/** Look up a string and fill `{name}` placeholders. Unknown placeholders stay visible (easy to spot in review). */
export function t(lang: Lang, key: StrKey, vars: Record<string, string | number> = {}): string {
  return STR[lang][key].replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

/** "78%" in English, "78 %" in German (German typography puts a space before the percent sign). */
export const pctL = (score: number, lang: Lang) => `${Math.round(score * 100)}${lang === "de" ? " %" : "%"}`;

export const levelWord = (level: IntensityLevel, lang: Lang) => (level === "none" ? "" : t(lang, `level.${level}`));

/**
 * One plain sentence per technique for the buddy's speech bubble. Describes what the TEXT does, never the author.
 * Unknown keys (added to contracts later) fall back to the contract's label.
 */
const SAY: Record<Lang, Partial<Record<SignalKey, string>>> = {
  en: {
    political_content: "This post is about politics",
    political_persuasion: "This post tries to win you over politically",
    fear_framing: "This post uses fear framing",
    anger_framing: "This post stirs up anger",
    us_vs_them: "This post splits people into us vs. them",
    scapegoating: "This post blames one group for big problems",
    urgency_language: "This post pushes you to act right now",
    sensationalism: "This post uses sensational wording",
    conspiracy_framing: "This post hints at hidden actors",
    factual_claim: "This post states facts without a source",
    personal_attack: "This post attacks a person, not an argument",
    dehumanizing_language: "This post uses dehumanizing language",
    engagement_bait: "This post is fishing for likes and shares",
    commercial_persuasion: "This post is selling something",
    possible_ai_slop: "This text shows patterns of generated content",
    synthetic_media: "The media shows signs of being generated",
  },
  de: {
    political_content: "Hier geht es um Politik",
    political_persuasion: "Hier wird politisch für eine Position geworben",
    fear_framing: "Hier wird mit Angst gearbeitet",
    anger_framing: "Hier wird mit Wut gearbeitet",
    us_vs_them: "Hier wird in „wir gegen die“ geteilt",
    scapegoating: "Hier wird einer Gruppe die Schuld zugeschoben",
    urgency_language: "Hier wird Zeitdruck gemacht",
    sensationalism: "Hier wird stark übertrieben",
    conspiracy_framing: "Hier wird eine Verschwörung angedeutet",
    factual_claim: "Hier stehen Fakten ohne Quelle",
    personal_attack: "Hier wird eine Person statt eines Arguments angegriffen",
    dehumanizing_language: "Hier wird entmenschlichende Sprache benutzt",
    engagement_bait: "Hier wird um Likes und Shares geworben",
    commercial_persuasion: "Hier wird etwas verkauft",
    possible_ai_slop: "Dieser Text zeigt Muster generierter Inhalte",
    synthetic_media: "Die Medien zeigen Spuren von Generierung",
  },
};

export function techniqueSentence(key: SignalKey, score: number, lang: Lang): string {
  const base = SAY[lang][key] ?? SIGNALS[key]?.label ?? key;
  return `${base} · ${pctL(score, lang)}`;
}

/** Technique names in German (the contract's SIGNALS labels are English). Unknown keys fall back to the contract label. */
const LABEL_DE: Partial<Record<SignalKey, string>> = {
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
};
export const techniqueLabel = (key: SignalKey, lang: Lang) => (lang === "de" ? LABEL_DE[key] : undefined) ?? SIGNALS[key]?.label ?? key;

export const topicLabel = (key: TopicKey, lang: Lang) => {
  const tp = TOPICS[key];
  return tp ? (lang === "de" ? tp.labelDe : tp.label) : key;
};
