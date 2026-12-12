/**
 * Contra round 2: patterns of low-effort mass content ("slop"), English and German.
 *
 * What it says: the FORM of a post follows patterns of mass-produced content (stock hooks, filler phrases, list scaffolds,
 * a fixed cadence). What it never says: who or what wrote the text, and nothing about the account. The word "AI" is earned
 * only by (a) wording a chatbot addresses to its user that was pasted along, or (b) the platform's own AI label.
 *
 * A leaf: pure, synchronous, no `chrome`, no `document`, no `fetch`; it must not import ./engine (the engine imports it).
 * (./normalize, which it reads the look-alike letters from, has no imports of its own.)
 *
 *   cleanText      folds styled letters, typographic quotes and invisible characters, and keeps the way back to the raw text
 *   slopHits       the rules, on the post's OWN text only (never quoted text, picture text, captions, alt text, speech)
 *   decideSlop     a label needs a strong hit, or two different pattern families (one of them wording: a stock phrase,
 *                  a full stock hook or a cadence frame), or two different stock phrases
 *   slopLocalScore what the local engine shows as `possible_ai_slop`
 *   slopNoticeOf   `AnalysisResult.slop` (called by ai/with-slop.ts, after the picture verdicts exist)
 *   applySeen      adds the session's repeat count (called by the glue AFTER its result cache)
 *
 * UNVERIFIED: no rule here was run on real posts (only on synthetic lines and the gold set). Every weight and the line
 * 0.6 are first values. Expect false alarms on marketing accounts; that is why one pattern alone never makes a label.
 */
import { mediaTier, type AnalysisInput, type AnalysisResult, type FeedItem, type SeenCount, type SlopNotice, type SlopReason } from "@contracts";
import { MIN_WORDS } from "./coverage";
import { LOOKALIKE } from "./normalize";
import { headlineOf } from "./state";

export type SlopFamily = "leftover" | "phrase" | "hook" | "structure" | "cadence" | "generic";
export interface SlopHit {
  /** "chatbot_wording", "stock_phrase", "count_hook", … */
  rule: string;
  family: SlopFamily;
  weight: number;
  /** missing = counts for the score only, is never named to the reader and can never make a label */
  reason?: SlopReason;
  /** cut from the RAW text, verbatim (`raw.includes(quote)` is always true) */
  quote?: string;
  /** only the narrowed chatbot wording */
  strong?: true;
  /** which phrase of a list fired ("fast_paced_world"): two hits with different ids are "two different phrases" */
  id?: string;
}

/** The label line, for the reasoned score and for the score the engine shows. */
const LABEL_FROM = 0.6;
const MAX_QUOTE = 80;
const MAX_REASONS = 3;

// ── clean-up with a way back ─────────────────────────────────────────────────────────────

/** Zero-width and bidi marks, the word joiner, the byte-order mark, the soft hyphen. */
const INVISIBLE = /[\u200B-\u200F\u2060\uFEFF\u00AD]/;

const FOREIGN = /[\p{Script=Cyrillic}\p{Script=Greek}]/u;
const LATIN = /\p{Script=Latin}/u;
const WORD_RUN = /[\p{L}\p{N}]+/gu;

/**
 * Where a word mixes Latin with Cyrillic or Greek letters ("gаme-chаnger" with a Cyrillic а): [start, end) in `raw`, in
 * order. Only there a look-alike letter is folded; a plain Russian or Greek word is never touched.
 */
function mixedScriptWords(raw: string): [number, number][] {
  if (!FOREIGN.test(raw)) return [];
  const out: [number, number][] = [];
  for (const m of raw.matchAll(WORD_RUN)) if (FOREIGN.test(m[0]) && LATIN.test(m[0])) out.push([m.index, m.index + m[0].length]);
  return out;
}

/**
 * The text the rules match on, built code point by code point: NFKC (folds the styled mathematical letters U+1D400 to
 * U+1D7FF and full-width forms), invisible characters dropped, typographic apostrophes and quotes made straight, and a
 * Cyrillic or Greek look-alike letter made Latin inside a word that also holds Latin letters (one character for one).
 * `back[i]` = the index in `raw` of the code point that produced `text[i]`; `back[text.length] = raw.length`.
 * A quote is always cut from `raw` through `back`: cleaning changes lengths, so an offset in `text` is not an offset in `raw`.
 */
export function cleanText(raw: string): { text: string; back: number[] } {
  const parts: string[] = [];
  const back: number[] = [];
  const mixed = mixedScriptWords(raw);
  let word = 0;
  for (let i = 0; i < raw.length; ) {
    const code = raw.codePointAt(i)!;
    const ch = String.fromCodePoint(code);
    while (word < mixed.length && mixed[word]![1] <= i) word++;
    const inMixedWord = word < mixed.length && mixed[word]![0] <= i;
    let out: string;
    if (code < 0x80) out = ch;
    else if (inMixedWord && LOOKALIKE[ch] !== undefined) out = LOOKALIKE[ch]!;
    else if (INVISIBLE.test(ch)) out = "";
    else if (ch === "’" || ch === "‘" || ch === "ʼ") out = "'";
    else if (ch === "“" || ch === "”" || ch === "„" || ch === "«" || ch === "»") out = '"';
    else out = ch.normalize("NFKC");
    for (let k = 0; k < out.length; k++) back.push(i);
    if (out) parts.push(out);
    i += ch.length;
  }
  back.push(raw.length);
  return { text: parts.join(""), back };
}

/** The raw words behind `text.slice(at, at + length)`: trimmed, at most 80 characters, never cut inside a surrogate pair. */
function quoteAt(raw: string, back: number[], at: number, length: number): string | undefined {
  let quote = raw.slice(back[at], back[at + length]).trim();
  if (quote.length > MAX_QUOTE) {
    quote = quote.slice(0, MAX_QUOTE);
    const last = quote.charCodeAt(quote.length - 1);
    if (last >= 0xd800 && last <= 0xdbff) quote = quote.slice(0, -1);
    quote = quote.trimEnd();
  }
  return quote || undefined;
}

// ── expressions ──────────────────────────────────────────────────────────────────────────
// All matching runs on the cleaned text, so an apostrophe is always "'". A blank in a source below stands for blanks
// and tabs, never a line break: no match (and so no quote) runs across two lines. Bounded quantifiers only.

const B = "(?<![\\p{L}\\p{N}])";
const E = "(?![\\p{L}\\p{N}])";
/** one word */
const W = "[\\p{L}\\p{N}'-]+";
/** `min` to `max` words */
const words = (min: number, max: number) => `(?:${W} ){${min - 1},${max - 1}}${W}`;
const EMOJI = "\\p{Extended_Pictographic}";
/** a blank or a tab, written without a blank so that `sp` leaves it alone */
const BL = "[\\x20\\t]";
const sp = (source: string) => source.replaceAll(" ", `${BL}+`);
const whole = (source: string, flags = "iu") => new RegExp(sp(`${B}(?:${source})${E}`), flags);
const any = (sources: string[]) => sources.join("|");

/** Words a chatbot says to its user. NARROWED on purpose: "Of course! Here is the link:" is a person. */
const CHATBOT = [
  whole(
    any([
      "as an ai (?:language )?model",
      "as a large language model",
      "i (?:can'?t|cannot|can not|am unable to) (?:assist|help) with (?:that|this) request",
      "my (?:knowledge|training) cut(?:-| )?off",
      "as of my last (?:knowledge )?(?:update|training)",
      "here(?:'s| is) a revised version",
      "als ki-?sprachmodell",
      "als ki-?modell",
      "ich kann bei dieser anfrage nicht helfen",
    ]),
  ),
  // The opener only at the very start of the text (after @mentions), and only when it hands over a piece of writing.
  new RegExp(sp(`^\\s*(?:@\\w+\\s+)*(?:certainly|sure|absolutely|of course)[!,.] here(?:'s| is) (?:a|an|your|the) (?:${W},? ){0,6}(?:[\\p{L}\\p{N}]+-)?(?:tweet|post|caption|thread|draft|reply|comment)${E}`), "iu"),
  new RegExp(sp(`^\\s*(?:@\\w+\\s+)*(?:gerne|natürlich|klar|selbstverständlich)[!,.] hier ist (?:ein|eine|dein|deine|der|die) (?:${W},? ){0,6}(?:[\\p{L}\\p{N}]+-)?(?:tweet|post|beitrag|bildunterschrift|thread|entwurf|antwort|kommentar)${E}`), "iu"),
  // A template slot nobody filled in. Case-sensitive, as templates write it: "[insert joke here]" is a human idiom.
  // Not "[Name]" / "[Dein Name]": that is how people joke about form letters ("Hi [Name], we value your feedback").
  /\[(?:Your Name|Company Name|Firmenname|Insert [^\]\n]{1,24})\]/u,
].map((re) => new RegExp(re.source, re.flags.includes("g") ? re.flags : `${re.flags}g`));

/** Somebody else's words: "ChatGPT said …", "the bot replied: …" up to about 20 characters before the wording. */
const REPORTED_BEFORE = new RegExp(`${B}(?:said|says|replied|replies|answered|answers|wrote|told me|sagte|sagt|antwortete|antwortet|meinte|meint|schrieb)${E}[^.!?\\n]{0,20}$`, "iu");
/**
 * Chatbot wording that is QUOTED or reported is a person talking about a chatbot, not a pasted answer: inside double
 * quotation marks (the cleaned text has only straight ones) or right after a verb of saying.
 */
function quotedOrReported(text: string, at: number): boolean {
  const line = text.slice(text.lastIndexOf("\n", at - 1) + 1, at);
  const open = (line.match(/"/g)?.length ?? 0) % 2 === 1;
  return open || REPORTED_BEFORE.test(line);
}

/** A polite chatbot closer, at the END of the text only. Never strong, never an AI reason: people write these too. */
const POLITE_END = new RegExp(
  sp(`${B}(?:i hope this helps|would you like me to[^.!?\\n]{0,60}|let me know if you(?:'d| would) like[^.!?\\n]{0,60}|ich hoffe,? (?:das|dies) hilft[^.!?\\n]{0,20}|soll ich [^.!?\\n]{1,60}\\?)(?:[.!?]|\\s|${EMOJI}|\\uFE0F)*$`),
  "iu",
);
const BOLD_PAIR = /\*\*[^*\n]{1,80}\*\*/g;
const MARKDOWN_HEADING = /^### /m;
/** Says where a LINK came from, not who wrote the text. */
const CHATGPT_LINK = /utm_source=(?:chatgpt\.com|openai)/i;

/**
 * Filler that fits any topic. One id per phrase: only two DIFFERENT phrases count twice.
 * "in conclusion", "key takeaways" and "remember:" are not in the list (ordinary article words).
 */
const PHRASES: [id: string, source: string][] = [
  ["fast_paced_world", "in today'?s (?:fast-paced|digital|ever-changing|modern) (?:world|age|landscape)"],
  ["game_changer", "game-?chang[\\p{L}]*"],
  ["unlock", "unlock[\\p{L}]* (?:your|the) (?:potential|power|secrets?)"],
  ["delve", "delve"],
  ["tapestry", "tapestry"],
  ["testament_to", "testament to"],
  ["ever_evolving", "ever-evolving"],
  ["navigate_the", "navigat[\\p{L}]* the (?:complex[\\p{L}]*|world|landscape)"],
  ["lets_dive_in", "let'?s dive in"],
  ["elevate_your", "elevate your"],
  ["supercharge", "supercharge"],
  ["revolutionize", "revolutioni[sz]e"],
  ["more_important_than_ever", "more important than ever"],
  ["heutige_welt", "in der heutigen (?:schnelllebigen |digitalen |modernen )?(?:welt|zeit)"],
  ["wichtiger_denn_je", "wichtiger denn je"],
  ["volles_potenzial", "(?:dein|ihr|unser) volles potenzial"],
  ["naechstes_level", "auf das nächste level"],
  ["wandelnde_welt", "(?:stetig|ständig) wandelnden? welt"],
  ["zukunftsweisend", "zukunftsweisend[\\p{L}]*"],
  ["grenzenlos", "grenzenlos[\\p{L}]* (?:chancen|möglichkeiten)"],
  ["vielfaeltig", "vielfältig[\\p{L}]* möglichkeiten"],
  ["transformative_reise", "transformativ[\\p{L}]* reise"],
  ["neue_horizonte", "neue horizonte"],
  ["schluessel_zu", "der schlüssel zu[mr]?"],
  ["spannende_zeiten", "spannende zeiten"],
  ["eroeffnet_moeglichkeiten", "eröffnet neue möglichkeiten"],
  ["treibt_fortschritt", "treibt den fortschritt"],
  ["bahnbrechend", "bahnbrechend[\\p{L}]*"],
  ["revolutionier", "revolutionier[\\p{L}]*"],
];
/** One pass for the whole list: capture group n belongs to PHRASES[n - 1]. */
const PHRASE_RE = whole(PHRASES.map(([, source]) => `(${source})`).join("|"), "giu");

/** A growth-post opener or closer. The count hook ("7 things …") is NOT here: it belongs to the list it announces. */
const HOOK = whole(
  any([
    "most people (?:don'?t|never|won'?t|have no idea|get this wrong)",
    "(?:nobody|no one) (?:is talking|talks|tells you) about",
    "i (?:spent|studied|analy[sz]ed|read|tested) (?:over |more than )?\\d[\\d,.k+]{0,8} (?:hours|years|months|days|books|posts|tweets|threads|tools|accounts)",
    "let (?:that|this) sink in",
    "read that again",
    "here's the kicker",
    "stop scrolling",
    "(?:this|it) will change (?:your life|everything)",
    "changed my life",
    "save this (?:post|thread|for later)",
    "bookmark this",
    "steal (?:this|my)",
    "follow (?:me |@\\w+ )?for more",
    "repost (?:this )?(?:to|if)",
    "if you (?:found|enjoyed) this (?:useful|helpful|valuable|thread)",
    "die meisten (?:(?:menschen|leute) )?(?:wissen|verstehen|merken|unterschätzen|machen) (?:das |es )?(?:nicht|falsch)",
    "(?:niemand|keiner) (?:spricht|redet) (?:darüber|über)",
    "was dir (?:niemand|keiner) (?:sagt|erzählt|verrät)",
    "ich habe (?:über |mehr als )?\\d[\\d.,]{0,8} (?:stunden|jahre|monate|tage|bücher|posts|beiträge|tweets|threads|tools|accounts) [^.!?\\n]{0,40}(?:analysiert|gelesen|getestet|studiert|untersucht)",
    "hier ist,? was ich gelernt habe",
    "so geht'?s",
    "lass das (?:mal )?sacken",
    "lies das (?:noch ?mal|nochmals|erneut)",
    "(?:das|es) wird (?:dein leben|alles) verändern",
    "dein leben veränder[\\p{L}]*",
    "hör auf zu scrollen",
    "speicher(?:e|t)? (?:dir )?(?:das|diesen (?:post|beitrag|thread))",
    "folg(?:e|t) (?:mir |@\\w+ )?für mehr",
    "wenn (?:dir|euch) (?:das|der (?:thread|beitrag)) (?:gefallen|geholfen|weitergeholfen) hat",
  ]),
);
/**
 * Words every explainer and every opinionated person uses: lighter (0.25), and never the wording that anchors a label.
 * "Hot take:", "unpopular opinion:", "plot twist:" and "that's a wrap" stood among the full hooks before.
 */
const HOOK_LIGHT = whole("here(?:'s| is) (?:what|why|how)|hier ist,? (?:was|warum|wie)|hot take:|unpopular opinion:|plot twist:|that's a wrap|unpopuläre meinung:");

const COUNT_NOUNS_EN = "things|lessons|truths|rules|habits|mistakes|tools|prompts|websites|books|signs|hacks|ways|tips|secrets|reasons";
const COUNT_NOUNS_DE = "dinge|lektionen|wahrheiten|regeln|gewohnheiten|fehler|tools|prompts|webseiten|bücher|anzeichen|hacks|wege|tipps|geheimnisse|gründe";
/** A list announced by its count. Family "structure": the hook and its numbered list are ONE habit. */
const COUNT_HOOK = whole(
  any([
    `here are \\d{1,3} (?:${W} ){0,2}(?:${COUNT_NOUNS_EN})`,
    `\\d{1,3} (?:${COUNT_NOUNS_EN}) (?:i wish|that|you need|you should|nobody|no one|every|so useful|to|for)`,
    `hier sind \\d{1,3} (?:${W} ){0,2}(?:${COUNT_NOUNS_DE})`,
    `\\d{1,3} (?:${COUNT_NOUNS_DE}),? (?:die|warum|wie|mit denen)`,
  ]),
);

const EMOJI_LINE = /^\s*(?:\p{Extended_Pictographic}|[→⇒➔➜►▸▶]|[-=]>|\d\uFE0F?\u20E3)/u;
const LIST_LINE = /^\s*(?:\d{1,2}[.):]|[-–—•*·])\s+\S/u;
const HAS_WORD = /[\p{L}\p{N}]/u;
const STYLED = /[\u{1D400}-\u{1D7FF}]/gu;
const HASHTAG = /^#[\p{L}\p{N}_]+$/u;
const EMOJI_ONLY = /^(?:\p{Extended_Pictographic}|[\uFE0F\u200D])+$/u;
const EMOJI_ALL = /\p{Extended_Pictographic}/gu;
const THREAD = new RegExp(sp(`🧵|${B}(?:a thread|ein thread)${E}|^\\s*1/(?:\\d{1,2})?(?=\\s)`), "iu");

/** 1 to 6 words without a digit, up to the end of the clause. */
const Y = `(?:[\\p{L}'-]+,? ){0,5}[\\p{L}'-]+(?=${BL}*(?:[.!?…:;,)"\\n]|${EMOJI}|#|$))`;
const SEP = `${BL}*[.,;!—–-]\\s*`;
/**
 * The SAME frame on both sides: same subject word, same verb form, no digit in the second half.
 * "The match is not over. It is 2-2 now." and "My sister isn't coming tonight. It's a shame." must not match.
 */
const CONTRAST = [
  new RegExp(sp(`${B}(it|this|that)('s| is) not (?:just|about|only) ${words(1, 6)}${SEP}\\1\\2 (?:about |also |just )?${Y}`), "iu"),
  new RegExp(sp(`${B}(it|this|that)'s not ${words(1, 6)}[.!]\\s+\\1's ${Y}`), "iu"),
  new RegExp(sp(`${B}(it|this|that) is(?:n't| not) ${words(1, 6)}[.!]\\s+\\1 is ${Y}`), "iu"),
  new RegExp(sp(`${B}(das|es|dies) ist kein(?:e|en|er)? ${words(1, 6)}[.!]\\s+\\1 ist ${Y}`), "iu"),
  new RegExp(sp(`${B}(es|das|hier) geht nicht (?:nur )?um ${words(1, 6)}${SEP}\\1 geht um ${Y}`), "iu"),
];
const TRIPLE = whole(
  any([
    `no ${words(1, 4)}[.,!] no ${words(1, 4)}[.,!] (?:just|only) ${words(1, 4)}`,
    `kein(?:e|en)? ${words(1, 4)}[.,!] kein(?:e|en)? ${words(1, 4)}[.,!] (?:nur|einfach|bloß) ${words(1, 4)}`,
  ]),
);
/** A short question the author answers at once ("The result? …"). */
const QUESTION_ANSWER = new RegExp(
  sp(`${B}(?:the (?:result|best part|worst part|secret|problem|solution|reason|difference|truth|catch|kicker)|das (?:ergebnis|geheimnis|problem|beste daran)|die (?:lösung|wahrheit)|der (?:grund|unterschied|haken))\\?(?=${BL}+\\S)`),
  "iu",
);

/** Praise that fits under any post; only at the very start (after @mentions) of a short text. */
const PRAISE = new RegExp(
  sp(
    `^\\s*(?:@\\w+\\s+)*(?:${any([
      "(?:great|good|excellent|fantastic|amazing|awesome|interesting|insightful|powerful|solid|valid|fair) (?:point|take|insight|perspective|post|thread|reminder|question|breakdown|share)",
      "well said",
      "so true",
      "love this",
      "this is (?:so |really |absolutely )?(?:true|important|powerful|insightful|spot on|gold)",
      "absolutely(?=[!.])",
      "exactly(?=[!.])",
      "totally agree",
      "couldn'?t agree more",
      "thanks for sharing",
      "(?:sehr |echt |wirklich )?(?:guter?|starker?|wichtiger?|spannender?|interessanter?|toller?|wertvoller?) (?:punkt|beitrag|gedanke|ansatz|perspektive|post|thread|impuls|frage|einblick)",
      "gut gesagt",
      "so wahr",
      "genau so",
      "absolut(?=[!.])",
      "volle zustimmung",
      "stimme (?:voll(?:kommen)? )?zu",
      "danke fürs teilen",
      "das ist so (?:wahr|wichtig)",
      "auf den punkt",
    ])})${E}`,
  ),
  "iu",
);
const PRAISE_MAX_WORDS = 30;
/** A question to everybody as the LAST sentence (hashtags and emoji may follow it). */
const CLOSER = new RegExp(
  sp(
    `${B}(?:${any([
      "what do you think[^?\\n]{0,60}",
      "what are your thoughts[^?\\n]{0,30}",
      "thoughts",
      "agree",
      "what would you add",
      "what'?s your (?:take|experience|favorite)[^?\\n]{0,30}",
      "how do you (?:see|handle|approach) (?:this|it)",
      "which one (?:is your favorite|would you (?:pick|choose))",
      "was (?:denkst du|denkt ihr|meinst du|meint ihr|sind eure gedanken)[^?\\n]{0,60}",
      "wie (?:siehst du|seht ihr) das",
      "stimmst du zu",
      "stimmt ihr zu",
      "was würdest du (?:ergänzen|hinzufügen)",
      "wie sind eure erfahrungen",
    ])})\\?$`,
  ),
  "iu",
);
const TAIL = /(?:\s|\p{Extended_Pictographic}|[\uFE0F\u200D]|#[\p{L}\p{N}_]+)+$/u;

/** `picture_filler` only: a pity or pride line under a picture. */
const PITY = whole(
  any([
    "made (?:it|this) with my own hands",
    "(?:no one|nobody) will like this",
    "(?:no one|nobody) congratulated me",
    "selbst ?gemacht",
    "(?:niemand|keiner) hat mir gratuliert",
  ]),
);
const FILLER_MAX_WORDS = 12;

// ── the rules ────────────────────────────────────────────────────────────────────────────

const LINK_OR_TAG = /https?:\/\/\S+|[#@][\p{L}\p{N}_.]+/gu;
const WORD = /[\p{L}\p{N}]+(?:['-][\p{L}\p{N}]+)*/gu;
/** Real words: links, #hashtags and @mentions are not wording. */
const countWords = (text: string) => text.replace(LINK_OR_TAG, " ").match(WORD)?.length ?? 0;

const noisyOr = (weights: number[]) => 1 - weights.reduce((p, w) => p * (1 - Math.max(0, Math.min(1, w))), 1);

interface Placed {
  hit: SlopHit;
  /** where in the cleaned text; a rule about the whole text has none */
  at: number;
}

/**
 * The rules on ONE text block (the post's own text; for a web item the caller joins the headline in front, on its own line).
 * Returns the hits heaviest first, at equal weight in reading order. `[]` for fewer than 4 real words.
 * `web`: only the families "leftover" and "phrase" run (hooks, lists and closing questions are a tabloid's working
 * format). `article`: like web, and stock phrases are named only when THREE different ones are there.
 */
export function slopHits(raw: string, opts: { web?: boolean; article?: boolean } = {}): SlopHit[] {
  return scan(raw, opts);
}

function scan(raw: string, opts: { web?: boolean; article?: boolean }, linkUrls: string[] = []): SlopHit[] {
  if (!raw) return [];
  const { text, back } = cleanText(raw);
  const wordTotal = countWords(text);
  if (wordTotal < MIN_WORDS) return [];

  const placed: Placed[] = [];
  const add = (hit: SlopHit, at = Number.MAX_SAFE_INTEGER) => {
    if (hit.quote === undefined) delete hit.quote;
    placed.push({ hit, at });
  };
  const quoteOf = (m: RegExpMatchArray | RegExpExecArray) => quoteAt(raw, back, m.index ?? 0, m[0].length);

  // ── leftover ──
  chatbot: for (const re of CHATBOT) {
    for (const m of text.matchAll(re)) {
      if (quotedOrReported(text, m.index)) continue;
      add({ rule: "chatbot_wording", family: "leftover", weight: 0.9, reason: "chatbot_wording", quote: quoteOf(m), strong: true }, m.index);
      break chatbot;
    }
  }
  if (POLITE_END.test(text)) add({ rule: "chatbot_polite", family: "leftover", weight: 0.25 });
  if ((text.match(BOLD_PAIR)?.length ?? 0) >= 2 || MARKDOWN_HEADING.test(text)) add({ rule: "markdown_leftover", family: "leftover", weight: 0.3 });
  if (CHATGPT_LINK.test(text) || linkUrls.some((url) => CHATGPT_LINK.test(url))) add({ rule: "chatgpt_link", family: "leftover", weight: 0.3 });

  // ── phrase ──
  const phrases: Placed[] = [];
  const seen = new Set<string>();
  for (const m of text.matchAll(PHRASE_RE)) {
    const id = PHRASES[m.findIndex((group, i) => i > 0 && group !== undefined) - 1]?.[0];
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const quote = quoteOf(m);
    phrases.push({ hit: { rule: "stock_phrase", family: "phrase", weight: 0.45, reason: "stock_phrase", ...(quote ? { quote } : {}), id }, at: m.index ?? 0 });
  }
  // A long article holds a filler phrase or two by chance: they count for the score, but are named only from three on.
  if (opts.article && phrases.length < 3) for (const p of phrases) delete p.hit.reason;
  placed.push(...phrases);

  if (!opts.web && !opts.article) {
    // ── hook ──
    const hook = HOOK.exec(text);
    const light = hook ? null : HOOK_LIGHT.exec(text);
    if (hook) add({ rule: "stock_hook", family: "hook", weight: 0.45, reason: "stock_hook", quote: quoteOf(hook) }, hook.index);
    else if (light) add({ rule: "stock_hook", family: "hook", weight: 0.25, reason: "stock_hook", quote: quoteOf(light) }, light.index);

    // ── structure ──
    const count = COUNT_HOOK.exec(text);
    if (count) add({ rule: "count_hook", family: "structure", weight: 0.4, reason: "list_scaffold", quote: quoteOf(count) }, count.index);
    const lines = text.split("\n").filter((l) => HAS_WORD.test(l));
    if (lines.filter((l) => EMOJI_LINE.test(l)).length >= 3) add({ rule: "emoji_bullets", family: "structure", weight: 0.45, reason: "list_scaffold" });
    if (lines.filter((l) => LIST_LINE.test(l)).length >= 3) add({ rule: "list_scaffold", family: "structure", weight: 0.4, reason: "list_scaffold" });
    const paragraphs = text.split(/\n\s*\n/).filter((p) => p.trim());
    if (paragraphs.length >= 5 && paragraphs.filter((p) => countWords(p) <= 8).length >= paragraphs.length * 0.8) {
      add({ rule: "one_line_cadence", family: "structure", weight: 0.4, reason: "list_scaffold" });
    }
    if ((raw.match(STYLED)?.length ?? 0) >= 6) add({ rule: "styled_letters", family: "structure", weight: 0.35 });
    if (closingHashtags(text) >= 3) add({ rule: "hashtag_block", family: "structure", weight: 0.3 });
    const emoji = text.match(EMOJI_ALL)?.length ?? 0;
    if (emoji >= 4 && emoji * 7 >= wordTotal) add({ rule: "emoji_dense", family: "structure", weight: 0.3 });
    if (THREAD.test(text)) add({ rule: "thread_marker", family: "structure", weight: 0.25 });

    // ── cadence ──
    for (const re of CONTRAST) {
      const m = re.exec(text);
      if (!m) continue;
      add({ rule: "contrast_frame", family: "cadence", weight: 0.45, reason: "cadence", quote: quoteOf(m) }, m.index);
      break;
    }
    const triple = TRIPLE.exec(text);
    if (triple) add({ rule: "triple_cadence", family: "cadence", weight: 0.45, reason: "cadence", quote: quoteOf(triple) }, triple.index);
    const question = QUESTION_ANSWER.exec(text);
    if (question) add({ rule: "question_answer", family: "cadence", weight: 0.4, reason: "cadence", quote: quoteOf(question) }, question.index);
    if ((text.match(/—/g)?.length ?? 0) >= 2) add({ rule: "em_dash_run", family: "cadence", weight: 0.25 });

    // ── generic ──
    const praise = wordTotal <= PRAISE_MAX_WORDS ? PRAISE.exec(text) : null;
    if (praise) add({ rule: "generic_praise", family: "generic", weight: 0.25, reason: "generic_reply", quote: quoteOf(praise) }, praise.index);
    const closer = CLOSER.exec(text.replace(TAIL, ""));
    if (closer) add({ rule: "closer_question", family: "generic", weight: 0.25, reason: "generic_reply", quote: quoteOf(closer) }, closer.index);
  }

  return placed.sort((a, b) => b.hit.weight - a.hit.weight || a.at - b.at).map((p) => p.hit);
}

/** How many hashtags close the text (emoji between or after them are skipped). */
function closingHashtags(text: string): number {
  const tokens = text.trim().split(/\s+/);
  let n = 0;
  for (let i = tokens.length - 1; i >= 0; i--) {
    const token = tokens[i]!;
    if (HASHTAG.test(token)) n++;
    else if (!EMOJI_ONLY.test(token)) break;
  }
  return n;
}

const WORDING_FAMILIES = new Set<SlopFamily>(["phrase", "hook", "cadence", "leftover"]);
const WORDING_FROM = 0.45;

/**
 * Decides on the hits WITH a reason only. The reason-less rules (hashtag block, emoji, thread marker, em dashes, styled
 * letters, markdown, a polite closer, a ChatGPT link parameter) can raise the score of a post that is labelled anyway,
 * but they can never make a label: a label always names at least one reason that made it.
 */
export function decideSlop(hits: SlopHit[]): { label: boolean; score: number; families: number; strong: boolean } {
  const reasoned = hits.filter((h) => h.reason);
  const strong = hits.some((h) => h.strong === true);
  const scoreR = noisyOr(reasoned.map((h) => h.weight));
  const families = new Set(reasoned.map((h) => h.family)).size;
  const phraseIds = new Set(reasoned.filter((h) => h.rule === "stock_phrase").map((h) => h.id)).size;
  // Two families are not enough when both are scaffolding: a numbered list with a closing question ("Thoughts?"), also
  // with one of the light hooks, is how people post recipes, reading lists and conference notes. One hit has to be
  // WORDING at full weight: a stock phrase, a full stock hook or a cadence frame.
  const wording = reasoned.some((h) => h.weight >= WORDING_FROM && WORDING_FAMILIES.has(h.family));
  const label = strong || (scoreR >= LABEL_FROM && families >= 2 && wording) || phraseIds >= 2;
  return { label, score: label ? noisyOr(hits.map((h) => h.weight)) : scoreR, families, strong };
}

/** A web item's headline is its own wording too; it goes in front on its own line (no rule matches across a line break). */
function ownText(item: FeedItem): string {
  if (item.platform !== "web") return item.text;
  const headline = headlineOf(item);
  return headline ? `${headline}\n${item.text}` : item.text;
}

/** Where the rules never run: the reader's own draft and marked text. */
const neverJudged = (item: FeedItem) => item.kind === "draft" || item.kind === "selection";

function itemHits(item: FeedItem): SlopHit[] {
  if (neverJudged(item)) return [];
  const urls = (item.links ?? []).map((l) => l.url).filter((url): url is string => typeof url === "string");
  return scan(ownText(item), { web: item.platform === "web", article: item.kind === "article" }, urls);
}

/**
 * What the local engine shows as `possible_ai_slop`: 0.6 or more exactly when the rules label the post, never above
 * 0.45 without a label (so the technique row stays under the display line 0.5).
 */
export function slopLocalScore(input: AnalysisInput): { score: number; evidence?: string } {
  const hits = itemHits(input.item);
  if (!hits.length) return { score: 0 };
  const d = decideSlop(hits);
  const score = d.label ? Math.max(LABEL_FROM, Math.min(0.97, d.score)) : Math.min(0.45, d.score);
  const evidence = score >= 0.3 ? hits.find((h) => h.reason && h.quote)?.quote : undefined;
  return evidence ? { score, evidence } : { score };
}

const uniqueReasons = (hits: SlopHit[]): SlopReason[] => [...new Set(hits.flatMap((h) => (h.reason ? [h.reason] : [])))];
const quotesOf = (hits: SlopHit[]): string[] => [...new Set(hits.flatMap((h) => (h.reason && h.quote ? [h.quote] : [])))].slice(0, MAX_REASONS);

/**
 * `AnalysisResult.slop`, or undefined when no label holds.
 *   rules label    `decideSlop` says so
 *   model label    Cloud only: the fused score is 0.6 or more AND a local rule with a reason fired too
 *   picture_filler a picture that is AI-made by a platform fact or by somebody's own words (never by an estimate),
 *                  a text of 12 words or fewer, and a hashtag block, a closing question or a pity / pride line.
 *                  It only reads verdicts that exist: it never causes a picture check.
 */
export function slopNoticeOf(input: AnalysisInput, result: AnalysisResult): SlopNotice | undefined {
  const { item } = input;
  const hits = itemHits(item);
  // No hits also covers a draft, marked text and fewer than 4 words: nothing is ever said about those.
  if (!hits.length && (neverJudged(item) || countWords(cleanText(ownText(item)).text) < MIN_WORDS)) return undefined;

  const d = decideSlop(hits);
  const fused = result.signals.find((s) => s.key === "possible_ai_slop")?.score ?? 0;
  const cloud = result.source !== "local" && result.source !== "mock";
  const hitReasons = uniqueReasons(hits);
  const byModel = cloud && !d.label && fused >= LABEL_FROM && hitReasons.length > 0;
  const filler = pictureFiller(item, result, hits);
  if (!d.label && !byModel && !filler) return undefined;

  const baitLink = result.link?.kind === "slop";
  // The reason that made the label is never the one that gives way.
  const fillerMadeIt = filler && !d.label && !byModel;
  const ordinary: SlopReason[] = filler && !fillerMadeIt ? [...hitReasons, "picture_filler"] : hitReasons;
  const kept: SlopReason[] = [...(fillerMadeIt ? (["picture_filler"] as const) : []), ...(baitLink ? (["bait_with_link"] as const) : [])];
  const reasons = [...ordinary.slice(0, MAX_REASONS - kept.length), ...kept];
  const quotes = quotesOf(hits);
  const provider: SlopNotice["provider"] = d.label || filler ? "rules" : "model";
  // UNVERIFIED: that `source` "local" / "mock" vs anything else is Local vs Cloud in every path (read from contracts/types.ts and ai/mock.ts).
  console.debug("[fedo:ai] slop:", provider, reasons);
  return {
    level: baitLink ? "collapse" : "label",
    ai: d.strong || item.labels?.aiGenerated === true,
    reasons,
    ...(quotes.length ? { quotes } : {}),
    provider,
  };
}

function pictureFiller(item: FeedItem, result: AnalysisResult, hits: SlopHit[]): boolean {
  // A news picture with a short caption is normal.
  if (item.platform === "web") return false;
  const stated = (result.media ?? []).some((v) => {
    const tier = mediaTier(v);
    return tier === "fact" || tier === "said";
  });
  if (!stated) return false;
  const text = cleanText(item.text).text;
  if (countWords(text) > FILLER_MAX_WORDS) return false;
  return hits.some((h) => h.rule === "hashtag_block" || h.rule === "closer_question") || PITY.test(text);
}

/**
 * Adds the session's repeat count. Pure. Called by the glue AFTER its result cache (a cached result must not freeze a count).
 * Returns `result` itself (same object) when nothing changes: below 3 texts or 2 accounts, a web item, a draft or marked
 * text, or no slop rule WITH A REASON fired (repetition ALONE is a share button, a chant, a proverb: never a label; a
 * hashtag block, emoji or a thread marker under it changes nothing about that).
 * "Repeated" = the same text after links, handles, digits, emoji and punctuation are removed; the glue counts exact hashes.
 * Never raises `level`, never touches signals, `overall` or explanations, never mutates the input.
 */
export function applySeen(result: AnalysisResult, item: FeedItem, seen: SeenCount | undefined): AnalysisResult {
  if (!seen || !(seen.texts >= 3) || !(seen.accounts >= 2)) return result;
  if (item.platform === "web" || neverJudged(item)) return result;
  const hits = itemHits(item);
  if (!hits.some((h) => h.reason)) return result;

  const repeats: SeenCount = { texts: seen.texts, accounts: seen.accounts };
  const old = result.slop;
  const before = old ? old.reasons.filter((r) => r !== "repeated_text") : uniqueReasons(hits);
  const bait = before.includes("bait_with_link");
  const others = before.filter((r) => r !== "bait_with_link");
  const reasons: SlopReason[] = ["repeated_text", ...others.slice(0, MAX_REASONS - 1 - (bait ? 1 : 0)), ...(bait ? (["bait_with_link"] as const) : [])];
  if (old) return { ...result, slop: { ...old, reasons, repeats } };
  const quotes = quotesOf(hits);
  return {
    ...result,
    slop: {
      level: "label",
      ai: hits.some((h) => h.strong === true) || item.labels?.aiGenerated === true,
      reasons,
      ...(quotes.length ? { quotes } : {}),
      repeats,
      provider: "rules",
    },
  };
}
