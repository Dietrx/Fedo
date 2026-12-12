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
  /**
   * Contra round 2: the name of `possible_ai_slop` in this sentence. The contract's label still says "AI-generated text"
   * (contracts are additions-only); the word "AI" may stand next to slop only with separate evidence, which this sentence does not have.
   */
  slopLabel: string;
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
    slopLabel: "mass-produced content",
    quote: (text) => `“${text}”`,
    image: (why) => `An AI model sees possible signs of AI generation or editing in the image${why}. This is an estimate, not proof.`,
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
    slopLabel: "Massenware",
    quote: (text) => `„${text}“`,
    image: (why) => `Ein KI-Modell sieht im Bild mögliche Anzeichen für KI-Erzeugung oder Bearbeitung${why}. Das ist eine Schätzung, kein Beweis.`,
    disclaimerText: "Das beschreibt Techniken im Text, nicht ob die Aussage stimmt oder was die Person damit will.",
    disclaimerOther: "Das sagt nichts darüber, ob die Aussage stimmt oder was die Person damit will.",
    tone: {
      humorGroup: "Das liest sich als Humor oder Satire über eine Gruppe von Menschen; die Techniken sind so beschrieben, wie sie formuliert sind.",
      humor: "Das liest sich als Humor oder Satire, die Worte sind also wahrscheinlich nicht wörtlich gemeint.",
      sarcasm: "Hier ist Sarkasmus im Spiel: zitiertes Lob ist als Kritik gemeint.",
    },
  },
};

/**
 * The explanation in one language. `note` = what the tone check found (Jev only).
 * `reasonLang` = the language the picture model wrote its reason in (the evidence of `synthetic_media`). The reason is
 * never translated, so it is quoted only in the explanation of that language. Default "en": what the model wrote before
 * it was asked to answer in the reader's language.
 */
export function buildExplanationIn(
  lang: Lang,
  signals: Signal[],
  isVideo = false,
  note?: ToneNote,
  reasonLang: string = "en",
): string | undefined {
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
      const label = s.key === "possible_ai_slop" ? p.slopLabel : p.inline(signalLabel(s.key, lang));
      if (!s.evidence || quoted.has(s.evidence)) return label;
      quoted.add(s.evidence);
      return `${label} (${p.quote(s.evidence)})`;
    });
    const more = wording.length > top.length ? p.more(wording.length - top.length) : "";
    sentences.push(p.patterns(isVideo ? p.subjectVideo : p.subjectPost, joinList(parts, p.and), more));
  }
  if (synthetic) {
    // The evidence is the picture model's own reason, written in `reasonLang`; it is quoted only in that language.
    const why = synthetic.evidence && lang === reasonLang ? `: ${synthetic.evidence.replace(/[.\s]+$/, "")}` : "";
    sentences.push(p.image(why));
  }
  sentences.push(top.length ? p.disclaimerText : p.disclaimerOther);
  return sentences.join(" ");
}

/** English explanation (the `explanation` field). */
export function buildExplanation(signals: Signal[], isVideo = false, note?: ToneNote, reasonLang: string = "en"): string | undefined {
  return buildExplanationIn("en", signals, isVideo, note, reasonLang);
}

/** The same explanation in every language Fedo speaks (the `explanations` field). */
export function buildExplanations(
  signals: Signal[],
  isVideo = false,
  note?: ToneNote,
  reasonLang: string = "en",
): Partial<Record<Lang, string>> | undefined {
  const out: Partial<Record<Lang, string>> = {};
  for (const lang of LANGS) {
    const text = buildExplanationIn(lang, signals, isVideo, note, reasonLang);
    if (text) out[lang] = text;
  }
  return Object.keys(out).length ? out : undefined;
}

function joinList(parts: string[], and: string): string {
  if (parts.length <= 1) return parts[0] ?? "";
  return `${parts.slice(0, -1).join(", ")} ${and} ${parts.at(-1)}`;
}
