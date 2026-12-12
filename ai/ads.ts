/**
 * Advertising seen in an item: labelled, hidden or open (`AnalysisResult.ad`). Describes the ITEM, never a person's
 * intent: the rule looks for an advertising label, for promotion, and for the FORM of a personal recommendation.
 *
 *   labelled  the platform or site marks it (a fact about the item), or the item's own words carry a label
 *   hidden    two positive findings and one negative: something is promoted, it is presented as a personal tip with a
 *             personal code or link (or an article carries paid links), and NO advertising label was found
 *   open      a plain sales pitch on a feed: a commercial tie (a code, a discount) or two sales cues, never one sales word
 *
 * On a news page ("web") only the site's own label, a label line or hashtag, and paid links are read: a headline about
 * discounts or a "sponsored walk" is reporting. Never "open" there, and never a label on a model's answer.
 *
 * "No label was found" is only as good as what was read: a label spoken in a video or shown in a picture the analyzer
 * did not see can be missed. The UI says so next to the chip.
 *
 * First match wins, in the order of the function below. Local and cheap, so it runs for every analyzer (ai/enrich.ts);
 * the cloud analyzer adds two answers (`AD_QUESTIONS` in ai/questions.ts).
 */
import type { AdNotice, AnalysisInput, Signal } from "@contracts";
import { snippet } from "./engine";
import { cue, raw, TIE_CUES, type Cue } from "./lexicon";
import { captionsOf, type SeenItem } from "./state";

export type AdAnswers = Partial<Record<"ad_disclosed" | "ad_personal", number>>;

/**
 * From here on a cloud answer counts. UNVERIFIED: a first guess, not measured on either provider. On OpenAI the answers
 * are sharpened like the technique answers before they get here (ai/jev.ts), because raw 0.5 to 0.9 was noise there.
 */
const ANSWER_FROM = 0.6;
const COMMERCIAL_FROM = 0.5;

/**
 * A plain sales pitch ("open") needs more than one sales word: a commercial tie (a code, a discount, a pointer to the
 * shop) or two cue hits (two hits of the 0.7 cue score 0.81, one alone 0.6 to 0.7). One word such as "discounts" or
 * "sign up today" is everyday wording and news wording.
 */
const OPEN_FROM = 0.8;

/**
 * The item's own words say it is advertising: a hashtag, or a label word at the start of the text or of a line.
 * These are the only wording cues read on a news page ("web").
 */
const LABEL: Cue[] = [
  cue("#ad|#advert|#advertisement|#sponsored|#spon|#paidpartnership|#gifted|#affiliate|#werbung|#anzeige|#bezahltepartnerschaft", 1),
  // A label word at the start of the text or of a line. "Anzeige" and "Werbung" count only when they stand alone or are
  // followed by a separator: "Anzeige gegen den Fahrer" is a police report, "Werbung für Tabak" is a topic.
  raw(/(?:^|\n)[ \t]*(?:(?:ad|advert(?:isement)?)[ \t]*[:|]|(?:anzeige|werbung)[ \t]*(?:[:|/•·–—-]|[.!]?[ \t]*(?:\n|$)|\.[ \t]))/giu, 1),
];
/**
 * Label phrases in running text. Feeds only: on a news page the same words are reporting ("Tournament sponsored by
 * Emirates kicks off", "gifted by the King", "in Kooperation mit der Stadt"), and there only the site's own label and
 * its paid links are facts. "gifted by" and "in Kooperation mit" count only with an @handle (or as "in bezahlter
 * Kooperation mit"): without one they are ordinary news and police wording on feeds too.
 */
const LABEL_PHRASE: Cue[] = [
  cue(
    "sponsored by|paid partnership|paid promotion|advertorial|sponsored (?:post|content)|affiliate links?|contains affiliate|we may earn (?:a )?commission|gifted by (?=@[\\p{L}\\p{N}_])|pr sample",
    1,
  ),
  cue(
    "bezahlte (?:werbe)?partnerschaft|gesponsert von|werbung wegen markennennung|unbezahlte werbung|enthält (?:werbung|werbelinks|affiliate-?links)|pr-sample|kostenlos zur verfügung gestellt|in bezahlter kooperation mit|in kooperation mit (?=@[\\p{L}\\p{N}_])",
    1,
  ),
];

/** Promotion in the form of a personal recommendation: a personal code or link. */
const PERSONAL_TIE: Cue[] = [
  cue("(?:use|with) my (?:discount |promo )?code|my (?:affiliate |referral )?link", 1),
  cue("mit meinem (?:rabatt)?code|mein(?:em)? (?:affiliate-?|empfehlungs)link", 1),
  // An affiliate parameter. NOT a bare `ref=` or `tag=`: every share button adds one ("youtube.com/…&ref=share"). `tag=`
  // counts on an Amazon address only (the same rule as AFFILIATE in ai/links.ts).
  raw(/amzn\.to\/\S*|\S*amazon\.[a-z.]{2,6}\/\S*[?&]tag=\S*|\S*[?&]aff(?:iliate)?_?id=\S*/giu, 1),
];
/** A pointer to the profile counts as a personal tie only next to a first-person experience. */
const PROFILE_LINK: [link: Cue, experience: Cue][] = [
  [cue("link in (?:my )?(?:bio|profile)", 1), cue("i(?:['’]ve| have)? (?:been )?(?:use|using|tried|love|swear by)|changed my", 1)],
  [cue("link in (?:der|meiner) bio|link im profil", 1), cue("ich (?:nutze|nehme|verwende|liebe|schwöre auf)|seit ich", 1)],
];

/** First hit of any cue, as a verbatim quote: the matched words plus the one word that follows ("Use my code GLOW20"). */
function firstHit(texts: string[], cues: Cue[], tail = 0): string | undefined {
  for (const text of texts) {
    for (const c of cues) {
      for (const m of text.matchAll(c.re)) {
        const quote = tail ? snippet(text, m.index ?? 0, m[0].length, tail) : m[0].trim();
        if (quote) return quote.replace(/[:|/•·–—-]\s*$/u, "").trim() || quote;
      }
    }
  }
  return undefined;
}

/**
 * The author's own words: title, text, hashtags, captions, text read from the picture, spoken text.
 * NOT the quoted post and not alt texts: quoting an advert is not advertising.
 */
function ownTexts(input: AnalysisInput): string[] {
  const { item } = input;
  const lower = item.text.toLowerCase();
  const tags = item.hashtags.filter((h) => !lower.includes("#" + h.toLowerCase())).map((h) => "#" + h).join(" ");
  const spoken = input.kind === "transcript" ? input.transcript.map((c) => c.text).join(" ") : "";
  return [item.title, item.text, tags, captionsOf(input), (item as SeenItem).imageText, spoken].filter((t): t is string => Boolean(t && t.trim()));
}

export function adNoticeOf(input: AnalysisInput, signals: Signal[], answers?: AdAnswers): AdNotice | undefined {
  const { item } = input;
  if (item.kind === "draft") return undefined;

  // 1. The platform's or site's own label is a fact about the item.
  if (item.labels?.sponsored === true) {
    const label = item.labels.sponsoredLabel?.trim();
    return { kind: "labelled", by: "platform", ...(label ? { evidence: label } : {}), provider: "rules" };
  }

  // 2. The item's own words carry a label. On a news page only a hashtag or a label line counts (see LABEL_PHRASE).
  const web = item.platform === "web";
  const texts = ownTexts(input);
  const label = firstHit(texts, web ? LABEL : [...LABEL, ...LABEL_PHRASE]);
  if (label) return { kind: "labelled", by: "author", evidence: label, provider: "rules" };
  const commercialSignal = signals.find((s) => s.key === "commercial_persuasion");
  const commercialScore = commercialSignal?.score ?? 0;
  const tie = firstHit(texts, TIE_CUES, 1);
  const commercial = commercialScore >= COMMERCIAL_FROM || Boolean(tie);
  // A model's "this carries an advertising label" counts only when something is promoted at all. Seen on a real news front
  // page: a wedding headline with no label and no product was called "labelled advertising" on the model's answer alone.
  // Never on a news page: there a label is the site's own (step 1) or a label line (above), not a model's reading.
  if (!web && commercial && (answers?.ad_disclosed ?? 0) >= ANSWER_FROM) return { kind: "labelled", by: "author", provider: "model" };

  // 3. Paid links in an article and no label. The scraper only counts them where it can also read the site's label.
  if ((item.labels?.paidLinks ?? 0) >= 1) return { kind: "hidden", pattern: "paid_links", provider: "rules" };

  // 4. + 5. Something is promoted.
  if (!commercial) return undefined;

  const personal =
    firstHit(texts, PERSONAL_TIE, 1) ??
    PROFILE_LINK.map(([link, experience]) => (firstHit(texts, [experience]) ? firstHit(texts, [link]) : undefined)).find(Boolean);
  if (personal) return { kind: "hidden", pattern: "personal_recommendation", evidence: personal, provider: "rules" };
  if ((answers?.ad_personal ?? 0) >= ANSWER_FROM) {
    const evidence = commercialSignal?.evidence;
    return { kind: "hidden", pattern: "personal_recommendation", ...(evidence ? { evidence } : {}), provider: "model" };
  }
  // 5. A plain sales pitch: never on a news page (a headline about discounts is reporting), and on feeds only with a
  // commercial tie or two cue hits.
  if (web || !(tie || commercialScore >= OPEN_FROM)) return undefined;
  return { kind: "open", provider: "rules" };
}
