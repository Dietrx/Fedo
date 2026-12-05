/**
 * Builds the 1–2 neutral sentences for "Why am I seeing this?" from the scored signals.
 * Deterministic (no extra API call) so it works the same for the local engine and Jev,
 * and cheap enough to write it once per language Fedo speaks (contracts/locales.ts). The UI shows the user's language.
 * Wording principle: name the TECHNIQUE, never opinion or intent. The overall level travels separately in `result.overall`.
 */
import { LANGS, signalLabel, type Lang, type Signal } from "@contracts";
import { assess } from "./assess";

const MAX_SIGNALS = 3;

/** What the tone check can add in front of the explanation (ai/tone.ts). */
export type ToneNote = "humorGroup" | "humor" | "sarcasm";

interface Phrases {
  subjectPost: string;
  subjectVideo: string;
  /** "{subject} patterns of {list}{more}." */
  patterns: (subject: string, list: string, more: string) => string;
  more: (n: number) => string;
  and: string;
  /** a technique name in the middle of a sentence */
  inline: (label: string) => string;
  quote: (text: string) => string;
  image: (why: string) => string;
  disclaimerText: string;
  disclaimerOther: string;
  tone: Record<ToneNote, string>;
}

const PHRASES: Record<Lang, Phrases> = {
  en: {
    subjectPost: "The wording of this post shows",
    subjectVideo: "The spoken text and caption of this video show",
    patterns: (subject, list, more) => `${subject} patterns of ${list}${more}.`,
    more: (n) => ` and ${n} more`,
    and: "and",
    inline: (label) => label.charAt(0).toLowerCase() + label.slice(1),
    quote: (text) => `“${text}”`,
    image: (why) => `The image shows visible signs of AI generation or editing${why}. This is an indication, not proof.`,
    disclaimerText: "This describes techniques in the text, not whether the message is true or what the author intends.",
    disclaimerOther: "This says nothing about whether the message is true or what the author intends.",
    tone: {
      humorGroup: "This reads as humor or satire aimed at a group of people; the techniques are described as worded.",
      humor: "This reads as humor or satire, so the wording is probably not meant literally.",
      sarcasm: "The author uses sarcasm, so quoted praise is meant as criticism.",
    },
  },
  de: {
    subjectPost: "Die Wortwahl dieses Posts zeigt",
    subjectVideo: "Gesprochener Text und Beschreibung dieses Videos zeigen",
    patterns: (subject, list, more) => `${subject} Muster von: ${list}${more}.`,
    more: (n) => ` und ${n} weitere`,
    and: "und",
    // German nouns keep their capital letter.
    inline: (label) => label,
    quote: (text) => `„${text}“`,
    image: (why) => `Das Bild zeigt sichtbare Spuren von KI-Erzeugung oder Bearbeitung${why}. Das ist ein Hinweis, kein Beweis.`,
    disclaimerText: "Das beschreibt Techniken im Text, nicht ob die Aussage stimmt oder was die Person damit will.",
    disclaimerOther: "Das sagt nichts darüber, ob die Aussage stimmt oder was die Person damit will.",
    tone: {
      humorGroup: "Das liest sich als Humor oder Satire über eine Gruppe von Menschen; die Techniken sind so beschrieben, wie sie formuliert sind.",
      humor: "Das liest sich als Humor oder Satire, die Worte sind also wahrscheinlich nicht wörtlich gemeint.",
      sarcasm: "Hier ist Sarkasmus im Spiel: zitiertes Lob ist als Kritik gemeint.",
    },
  },
};

/** The explanation in one language. `note` = what the tone check found (Jev only). */
export function buildExplanationIn(lang: Lang, signals: Signal[], isVideo = false, note?: ToneNote): string | undefined {
  const p = PHRASES[lang];
  const { drivers } = assess(signals);
  // `synthetic_media` is about the PICTURE, everything else about wording → two different sentences.
  const synthetic = drivers.find((s) => s.key === "synthetic_media");
  const wording = drivers.filter((s) => s.key !== "synthetic_media");
  const top = wording.slice(0, MAX_SIGNALS);
  if (!top.length && !synthetic) return undefined;

  const sentences: string[] = [];
  if (note) sentences.push(p.tone[note]);
  if (top.length) {
    // One sentence often carries several techniques → quote it once, not once per technique.
    const quoted = new Set<string>();
    const parts = top.map((s) => {
      const label = p.inline(signalLabel(s.key, lang));
      if (!s.evidence || quoted.has(s.evidence)) return label;
      quoted.add(s.evidence);
      return `${label} (${p.quote(s.evidence)})`;
    });
    const more = wording.length > top.length ? p.more(wording.length - top.length) : "";
    sentences.push(p.patterns(isVideo ? p.subjectVideo : p.subjectPost, joinList(parts, p.and), more));
  }
  if (synthetic) {
    // The evidence is the vision model's own (English) reason; it is only quoted in English.
    const why = synthetic.evidence && lang === "en" ? `: ${synthetic.evidence.replace(/[.\s]+$/, "")}` : "";
    sentences.push(p.image(why));
  }
  sentences.push(top.length ? p.disclaimerText : p.disclaimerOther);
  return sentences.join(" ");
}

/** English explanation (the `explanation` field). */
export function buildExplanation(signals: Signal[], isVideo = false, note?: ToneNote): string | undefined {
  return buildExplanationIn("en", signals, isVideo, note);
}

/** The same explanation in every language Fedo speaks (the `explanations` field). */
export function buildExplanations(signals: Signal[], isVideo = false, note?: ToneNote): Partial<Record<Lang, string>> | undefined {
  const out: Partial<Record<Lang, string>> = {};
  for (const lang of LANGS) {
    const text = buildExplanationIn(lang, signals, isVideo, note);
    if (text) out[lang] = text;
  }
  return Object.keys(out).length ? out : undefined;
}

function joinList(parts: string[], and: string): string {
  if (parts.length <= 1) return parts[0] ?? "";
  return `${parts.slice(0, -1).join(", ")} ${and} ${parts.at(-1)}`;
}
