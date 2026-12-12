/**
 * Contra: the reader's own content filter, the ai side (`AnalysisResult.filter`, `FilterHit` in contracts/types.ts).
 * This file decides which categories an item MATCHES, whatever the reader has switched on: the hits are the same for
 * every reader, and the ui covers a post only for the categories this reader chose (ui/filter-cover.ts). Set on every
 * result by ai/enrich.ts; the glue calls `localFilterHits` early, on the bare item, for the pending state.
 *
 * Light on purpose: the content script bundles this file, so it imports ONLY from @contracts and ./topics (never
 * ./coverage, ./engine, ./lexicon or ./state), and it uses no chrome.* and no document.
 *
 * Wording rule: a category names what a text is about or what it DOES (calls for violence, describes a group as less
 * than human), never a motive, a camp or a person. Nothing here calls anyone or anything extremist.
 *
 * UNVERIFIED: every number and every word list in this file. No gold set exists yet; the lists are closed and short so
 * a wrong cover stays rare, and every cover opens with one click.
 *
 * Kill switches: `ASK_FILTER` below (the two questions in the cloud request), `FILTER_KEYS_LIVE` (which categories the
 * reader can switch on) and `CONTENT_FILTER` (the whole function) in contracts/types.ts. `sexual` and `violence` are
 * dark until their gate passed: built and tested, but ASK_FILTER is false and FILTER_KEYS_LIVE does not hold them.
 */
import { validFilterHits, type AnalysisInput, type FilterHit, type FilterKey, type Signal, type TopicScore } from "@contracts";
import { classifyTopics } from "./topics";

/**
 * TIER-2 GATE. false = the two questions are not in the cloud request (the request is byte-identical to before). Set to
 * true ONLY together with FILTER_KEYS_LIVE = FILTER_KEYS in contracts/types.ts, after the spot run and the latency
 * comparison passed.
 */
export const ASK_FILTER: boolean = false;
/**
 * UNVERIFIED. Without a cloud answer: two independent word groups of the topic lexicon (ai/topics.ts); strong + moderate
 * = 0.772, two strong = 0.856. ONE strong group = 0.62 and strong + weak = 0.685 do not reach it.
 */
export const TOPIC_LEX_FROM = 0.75;
/** UNVERIFIED. With a cloud answer: one strong word group is enough when the model agrees. */
export const TOPIC_LEX_SOME = 0.6;
/** UNVERIFIED. The `dehumanizing_language` technique score from which the violence category matches by rule. */
export const DEHUMANISING_FROM = 0.7;
/** A model answer about a text with fewer real words than this is ignored (the model has nothing to read). */
export const MODEL_MIN_WORDS = 4;
/**
 * UNVERIFIED. Per category: the model's answer alone covers from `from`; together with a rules match from `agree`.
 * Topics: the raw cloud topic answer (not sharpened). sexual / violence: the `flt_` answers (sharpened on OpenAI).
 */
export const FILTER_RULE = {
  politics: { from: 0.9, agree: 0.5 },
  conflict: { from: 0.9, agree: 0.5 },
  sexual: { from: 0.5, agree: 0.2 },
  violence: { from: 0.7, agree: 0.3 },
} as const satisfies Record<FilterKey, { from: number; agree: number }>;

/** The two model answers of the filter (`FILTER_QUESTIONS` in ai/questions.ts), after the provider's sharpening. */
export type FilterAnswers = Partial<Record<"flt_sexual" | "flt_violence", number>>;

/** No model answer: the rules decide. A model answer: it covers alone from `from`, or agreeing with the rules from `agree`. */
export function decide(key: FilterKey, rules: boolean, model: number | undefined): boolean {
  return model === undefined ? rules : model >= FILTER_RULE[key].from - 1e-9 || (rules && model >= FILTER_RULE[key].agree - 1e-9);
}

// ── the word matcher of the closed lists (exported for ai/test/content-filter.test.ts only) ──────────────────────

const WORD = /[\p{L}\p{M}\p{N}]+/gu;
const MAX_CHARS = 4_000;

/** The item's own words, lower-cased: title, text, hashtags, quoted text, captions and words read in its pictures. */
export function wordsOf(input: AnalysisInput): string[] {
  const { item } = input;
  const text = [item.title, item.text, item.hashtags.join(" "), item.quotedText, item.captions, (item as { imageText?: string }).imageText]
    .filter(Boolean)
    .join("\n")
    .slice(0, MAX_CHARS)
    .normalize()
    .toLowerCase();
  return text.match(WORD) ?? [];
}

/** `a|b c|d~`: one entry per `|`; several words = neighbouring tokens; a trailing `~` = the token starts with it. */
export const compile = (terms: string): string[][] => terms.split("|").map((t) => t.trim().split(" "));

const matchesAt = (tokens: readonly string[], at: number, entry: readonly string[]): boolean =>
  entry.every((part, offset) => {
    const token = tokens[at + offset];
    return token !== undefined && (part.endsWith("~") ? token.startsWith(part.slice(0, -1)) : token === part);
  });

/** True when an entry of the list stands somewhere in the tokens. `unless` can veto one match (the "food porn" rule). */
export function hasAny(tokens: readonly string[], list: readonly string[][], unless?: (at: number, entry: readonly string[]) => boolean): boolean {
  for (let i = 0; i < tokens.length; i++) {
    for (const entry of list) if (matchesAt(tokens, i, entry) && !unless?.(i, entry)) return true;
  }
  return false;
}

// ── politics and conflict: the topics ───────────────────────────────────────────────────────────────────────────

/**
 * Closed and unmeasured. One hit alone may cover a post, so only words with one everyday meaning are here.
 * Deliberately NOT in the politics list: voting, vote, election (alone), congress, senate, politics, government,
 * minister, spd, white house. Deliberately NOT in the conflict list: any English phrase with 'war' ('ukraine war' and
 * 'war in gaza' are also German sentences: 'Die Ukraine war …', 'Er war in Gaza'), war crime / war zone / civil war
 * (jokes, film titles), krieg alone, military, troops, soldier, nato, invasion, bombard, hostage, frontline, attack,
 * strike. Those words still count through the topic lexicon, where one of them alone does not reach TOPIC_LEX_FROM.
 */
const SURE: Record<"politics" | "conflict", string[][]> = {
  politics: compile(
    "bundestag~|bundesrat~|landtag~|bundestagswahl~|landtagswahl~|kommunalwahl~|wahlkampf~|bundeskanzler~|" +
      "ministerpräsident~|bundesregierung~|landesregierung~|gesetzentwurf~|parteitag~|koalitionsvertrag~|afd|cdu|csu|fdp|" +
      "parlament~|parliament~|prime minister~|downing street|general election~|presidential election~|election campaign~|" +
      "labour party|conservative party|tories|democrats|republicans",
  ),
  conflict: compile(
    "ceasefire~|airstrike~|air strike~|missile strike~|terrorist attack~|terror attack~|armed forces|islamic state|" +
      "peace talks|artiller~|waffenstillstand~|waffenruhe~|luftangriff~|raketenangriff~|angriffskrieg~|bürgerkrieg~|" +
      "ukrainekrieg~|ukraine krieg|krieg in der ukraine|gazakrieg~|gaza krieg|krieg in gaza|kriegsverbrech~|kriegsgebiet~|" +
      "bundeswehr~|kampfjet~|kampfeinsatz~|terroranschlag~|friedensgespräch~",
  ),
};
const TOPIC_FILTER_KEYS = ["politics", "conflict"] as const;

/** Posts and articles. Never the reader's own draft or text they marked. */
const judged = (input: AnalysisInput) => input.item.kind === undefined || input.item.kind === "post" || input.item.kind === "article";
/** The item's own words only: the spoken words of a video are not judged. */
const postOf = (input: AnalysisInput): AnalysisInput => (input.kind === "post" ? input : { kind: "post", item: input.item });

/**
 * Politics and War and conflict, from the topics. Without a cloud answer: the lexicon reaches TOPIC_LEX_FROM (two word
 * groups) or a word of the closed list stands in the text. With one: the model's topic score covers alone from 0.9,
 * agreeing with a word match (lexicon >= TOPIC_LEX_SOME or the closed list) from 0.5. A model's full top-3 list without
 * the key says nothing about it (unknown), a shorter list without it says no. A transcript has no topic answer for its
 * item text, so its cloud topics are not used.
 */
export function topicHits(input: AnalysisInput, modelTopics?: readonly TopicScore[]): FilterHit[] {
  if (!judged(input)) return [];
  const post = postOf(input);
  const lex = classifyTopics(post);
  const tokens = wordsOf(post);
  const hits: FilterHit[] = [];
  for (const key of TOPIC_FILTER_KEYS) {
    const score = lex.find((t) => t.key === key)?.score ?? 0;
    const strict = score >= TOPIC_LEX_FROM || hasAny(tokens, SURE[key]);
    const some = strict || score >= TOPIC_LEX_SOME;
    const model = modelTopics === undefined || input.kind !== "post" ? undefined : (modelTopics.find((t) => t.key === key)?.score ?? (modelTopics.length >= 3 ? undefined : 0));
    if (decide(key, model === undefined ? strict : some, model)) hits.push({ key, provider: model === undefined ? "rules" : "model" });
  }
  return hits;
}

// ── sexual content and calls to violence (TIER 2, dark until ASK_FILTER and FILTER_KEYS_LIVE are switched) ──────

/**
 * Closed and unmeasured, English and German. One hit alone covers in Local mode, so only words that are sexual in
 * every everyday use are here. Deliberately NOT in the list: sex, sexy, sexual, nude, naked, nackt, xxx, 18 (sex
 * education, 'Sex and the City', a sexual assault trial, a nude lipstick, 'nackte Zahlen', 'love you xxx').
 */
const SEXUAL = compile(
  "porn|porno~|pornhub|onlyfans|nsfw|nudes|hentai|camgirl~|blowjob~|handjob~|cumshot~|milf|milfs|topless|raunchy|" +
    "x rated|sex tape~|sex scene~|sex romp~|sex toy~|erotik~|nacktbild~|nacktfoto~|sexvideo~|sexszene~|sextreffen|" +
    "sexkontakt~|oben ohne",
);
/** "food porn", "earth porn", …: the single token `porn` after one of these is a figure of speech, not a hit. ('#foodporn' is one token and never matches.) */
const PORN_FIGURES = new Set(["food", "earth", "word", "book", "cabin", "car", "sky", "map", "design", "gear"]);

/** Sexual wording in the item's own words (the closed list SEXUAL). Instant, both modes; the glue uses it before any analysis. */
export function sexualWords(input: AnalysisInput): boolean {
  const tokens = wordsOf(input);
  return hasAny(tokens, SEXUAL, (at, entry) => entry.length === 1 && entry[0] === "porn" && PORN_FIGURES.has(tokens[at - 1] ?? ""));
}

/**
 * Sexual content and calls to violence, from the rules and (when the cloud analyzer asked them) the two filter answers.
 * A model answer about a text under MODEL_MIN_WORDS real words is ignored.
 *   sexual    rules = the closed word list; model = `flt_sexual`.
 *   violence  rules = the `dehumanizing_language` technique score >= DEHUMANISING_FROM; model = `flt_violence`.
 *             Calls for violence and praise of attacks have no local source. Never for a transcript: its technique
 *             scores include the spoken words of the video, and spoken words are not judged.
 */
export function questionHits(input: AnalysisInput, o: { signals: readonly Signal[]; answers?: FilterAnswers; words: number; cloud: boolean }): FilterHit[] {
  if (!judged(input)) return [];
  const post = postOf(input);
  const usable = (n: number | undefined) => (typeof n === "number" && Number.isFinite(n) && o.words >= MODEL_MIN_WORDS ? n : undefined);
  const hits: FilterHit[] = [];
  const sexual = usable(o.answers?.flt_sexual);
  if (decide("sexual", sexualWords(post), sexual)) hits.push({ key: "sexual", provider: sexual === undefined ? "rules" : "model" });
  // a transcript's `signals` were scored on the spoken words too, and these cannot be told apart from the item's own
  if (input.kind === "transcript") return hits;
  const violence = usable(o.answers?.flt_violence);
  const rules = (o.signals.find((s) => s.key === "dehumanizing_language")?.score ?? 0) >= DEHUMANISING_FROM;
  // In Cloud mode the dehumanising score is itself fused with the model's sentence scores, so the note must not say
  // 'word list': the provider is "rules" only for a result of the local engine.
  if (decide("violence", rules, violence)) hits.push({ key: "violence", provider: o.cloud ? "model" : "rules" });
  return hits;
}

// ── the two entry points ────────────────────────────────────────────────────────────────────────────────────────

/**
 * Every category the analysed item matches (ai/enrich.ts, every analyzer). `asked`: the cloud analyzer asked the two
 * filter questions and decided sexual / violence itself (also as []), so the rules-only version is not used.
 */
export function filterHitsOf(
  input: AnalysisInput,
  found: { modelTopics?: readonly TopicScore[]; signals: readonly Signal[]; asked?: readonly FilterHit[]; words: number; cloud: boolean },
): FilterHit[] {
  if (!judged(input)) return [];
  return validFilterHits([...topicHits(input, found.modelTopics), ...(found.asked ?? questionHits(input, { signals: found.signals, words: found.words, cloud: found.cloud }))]);
}

/** The glue, before any analysis: what the item's own words match (topics and the sexual word list), instantly. */
export function localFilterHits(input: AnalysisInput): FilterHit[] {
  if (!judged(input)) return [];
  const hits = topicHits(input);
  if (sexualWords(input)) hits.push({ key: "sexual", provider: "rules" });
  return hits;
}
