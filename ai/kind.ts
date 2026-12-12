/**
 * Kind of post (`AnalysisResult.postKind`): HOW it is written (opinion, claim, news report, advertising, question,
 * humour), never whether it is right. Shown as one small chip. A personal update gets NO kind, and so does every post
 * where no kind clearly wins: a wrong "Opinion" on a factual report reads as a put-down.
 *
 * Precedence: advertising > humour > news > question > opinion > claim.
 *   Cloud mode   three extra answers (`KIND_QUESTIONS`) plus the tone answer `humor`; a kind wins only with a clear lead.
 *   Local mode   a small rule cascade over the wording markers that ai/claims.ts already uses to reject non-claims.
 * Unmeasured in both modes (no labelled posts yet): the thresholds are a first guess.
 */
import type { AnalysisInput, AnalysisResult, PostKindResult } from "@contracts";
import { ATTRIBUTION, JOKE, NORMATIVE, OPINION, PERSONAL, QUESTION } from "./claims";
import { MIN_WORDS, wordCount } from "./coverage";
import { asksOrEvades, isKnownSource, scoreLinks } from "./links";
import type { SeenItem } from "./state";

export type KindAnswers = Partial<Record<"kind_opinion" | "kind_question" | "kind_news" | "humor", number>>;

/** UNVERIFIED thresholds: not measured on either provider. */
const MODEL_FROM = 0.6;
const MODEL_LEAD = 0.15;
const HUMOR_FROM = 0.6;
const CLAIM_FROM = 0.55;
/** From here on a post reads as promotion: a promotion with a link is not a "news report". */
const PROMO_FROM = 0.3;
/** A rule is a yes or a no; the number only says "found by a rule". */
const RULE_SCORE = 0.6;

const round = (n: number) => Math.round(n * 100) / 100;

/** "Breaking:", "BREAKING", "Eilmeldung" at the very start, optionally after an emoji. */
const BREAKING = /^[\s\p{Extended_Pictographic}️‍]*(?:[Bb]reaking(?: [Nn]ews)?:|BREAKING(?![\p{L}])|[Ee]ilmeldung(?![\p{L}])|EILMELDUNG(?![\p{L}]))/u;
const LINK = /https?:\/\/\S+/iu;
const LINKS = new RegExp(LINK.source, "giu");
/** The question sentence opens with a question word or a request. */
const REAL_QUESTION =
  /^(?:(?:hey|hi|hallo|ok|okay|so|and|und|also)[, ]+)?(?:who|what|when|where|why|how|which|does|do|did|is|are|can|could|would|has|have|any(?:one|body)?|looking for|wer|wie|was|wo|wann|warum|wieso|weshalb|welche[rsnm]?|kennt|hat|habt|weiß|kann|könnt|gibt es|suche)(?![\p{L}])/iu;
/** A question that makes a point instead of asking. */
const RHETORICAL =
  /(?<![\p{L}])(?:but (?:is|are|was|does|do) (?:it|he|she|this|that|they) (?:also|really|just|even)|isn['’]?t (?:it|that|this)|aren['’]?t (?:they|we)|or is it just|right\?|really\?|seriously\?|how dare|who cares|why would anyone|what could (?:possibly )?go wrong|just asking|oder etwa nicht|oder\?|nicht wahr|wer glaubt|was soll (?:das|der|die)|ernsthaft\?|echt jetzt)/iu;
/** Evaluation words. "best wishes" is a greeting, not a judgement. */
const EVALUATIVE =
  /(?<![\p{L}])(?:overrated|underrated|best(?! (?:wishes|regards|of luck|friends?))|worst|terrible|awful|brilliant|besser|schlechter|überbewertet|unterschätzt|furchtbar|großartig)(?![\p{L}])/iu;
/** "I must go to the dentist" is a plan, not a view. Only the first person singular: "we should ban cars" IS a view. */
const OWN_DUTY = /(?<![\p{L}])(?:i (?:really |just |still )?(?:should|must|need to|ought to)|ich (?:[\p{L}]+ )?(?:muss|soll|sollte)|(?:muss|soll|sollte) ich)(?![\p{L}])/giu;

const splitSentences = (text: string) => text.split(/(?<=[.!?…])\s+|\n+/u).map((s) => s.trim()).filter(Boolean);

export function postKindOf(
  input: AnalysisInput,
  result: Pick<AnalysisResult, "signals" | "claims" | "ad">,
  answers?: KindAnswers,
): PostKindResult | undefined {
  const { item } = input;
  if (item.kind === "draft" || wordCount(input) < MIN_WORDS) return undefined;

  // 1. advertising: only when the advertising rules found a notice (ai/ads.ts). A sales word alone ("discounts" in a
  // headline, "sign up today" in a hiring post) scores `commercial_persuasion` but is not an advert.
  if (result.ad) {
    const commercial = result.signals.find((s) => s.key === "commercial_persuasion")?.score ?? 0;
    const score = result.ad.kind === "labelled" && result.ad.by === "platform" ? 1 : Math.max(RULE_SCORE, commercial);
    return { key: "advertising", score: round(score), provider: "rules" };
  }

  const spoken = input.kind === "transcript" ? input.transcript.filter((c) => c.isFinal).map((c) => c.text).join(" ") : "";
  const text = [item.title, item.text, (item as SeenItem).imageText, spoken].filter((t): t is string => Boolean(t && t.trim())).join("\n");

  // 2. humour
  if ((answers?.humor ?? 0) >= HUMOR_FROM) return { key: "humour", score: round(answers!.humor!), provider: "model" };
  if (JOKE.test(text)) return { key: "humour", score: RULE_SCORE, provider: "rules" };

  if (answers && (answers.kind_news !== undefined || answers.kind_question !== undefined || answers.kind_opinion !== undefined)) {
    // 3. The model saw the post. Order of the list = precedence on an exact tie.
    const ranked = (
      [
        ["news", answers.kind_news ?? 0],
        ["question", answers.kind_question ?? 0],
        ["opinion", answers.kind_opinion ?? 0],
      ] as const
    )
      .map(([key, score]) => ({ key, score }))
      .sort((a, b) => b.score - a.score);
    const [top, second] = ranked;
    if (top && top.score >= MODEL_FROM && top.score - (second?.score ?? 0) >= MODEL_LEAD) return { key: top.key, score: round(top.score), provider: "model" };
    // Not sure → no local guess on top of it; only a found claim can still name the kind.
  } else {
    // 4. Local cascade.
    const commercial = result.signals.find((s) => s.key === "commercial_persuasion")?.score ?? 0;
    const local = localKind(input, text, Boolean(result.claims?.length), commercial);
    if (local) return { key: local, score: RULE_SCORE, provider: "rules" };
  }

  // 5. claim
  const claim = (result.claims ?? []).reduce<number>((best, c) => Math.max(best, c.score), 0);
  if (claim >= CLAIM_FROM) return { key: "claim", score: round(claim), provider: "rules" };

  // 6. A personal update, or nothing clear.
  return undefined;
}

/** Does the post link to a news or reference site (the short list in ai/links.ts)? On X the shown address counts, not the t.co one. */
function linksToSource(item: AnalysisInput["item"], text: string): boolean {
  const addresses = [...(item.links ?? []).flatMap((l) => [l.url, l.display]), ...(text.match(LINKS) ?? [])];
  return addresses.some((a) => typeof a === "string" && isKnownSource(a));
}

function localKind(input: AnalysisInput, text: string, hasClaim: boolean, commercial: number): "news" | "question" | "opinion" | undefined {
  const { item } = input;

  // news: NEVER on web pages. The web scraper sets `outlet` on every teaser card and every article, so "has an outlet"
  // would label the whole front page of a tabloid "News report". On feeds a source marker has to be there.
  // And never on a post that promotes something or shows a scam pattern (an ask, an address that avoids being
  // recognised): a raffle, a presale and a fake "live event" all carry a link and a checkable sentence. No chip is the
  // safe default. Any link used to count as a source; now only one to a news or reference site does.
  if (item.platform !== "web" && commercial < PROMO_FROM && !asksOrEvades(scoreLinks(item).rules)) {
    if (BREAKING.test(item.text) || (item.title !== undefined && BREAKING.test(item.title))) return "news";
    const sourced = ATTRIBUTION.test(text) || linksToSource(item, text);
    if (sourced && !PERSONAL.test(text) && hasClaim) return "news";
  }

  // Links, hashtags, mentions and emoji after the last sentence are decoration: "…in Leeds? 🙏 #help" still ends in a question.
  const body = text.replace(new RegExp(LINK.source, "giu"), " ").replace(/(?:\s|[#@][\p{L}\d_]+|\p{Extended_Pictographic}|\uFE0F)+$/u, "");
  const sentences = splitSentences(body);
  const last = sentences.at(-1) ?? "";
  const rhetorical = RHETORICAL.test(text);

  // question: short, ends in a question, opens like one, and does not make a point.
  if (sentences.length <= 2 && QUESTION.test(last) && REAL_QUESTION.test(last) && !rhetorical) return "question";

  // opinion
  if (OPINION.test(text) || NORMATIVE.test(text.replace(OWN_DUTY, " ")) || rhetorical) return "opinion";
  if (EVALUATIVE.test(text) && !hasClaim) return "opinion";
  return undefined;
}
