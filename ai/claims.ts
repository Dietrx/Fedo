/**
 * v0.3 CLAIMS (owner: Team C). Checkable factual sentences in an item = candidates for a fact-check on click.
 *
 * Local and cheap (well under 2 ms for a post): runs for EVERY result via enrich.ts, so it must never cost latency
 * and never touches the network. It does not judge whether a claim is true — only whether a sentence states
 * something about the world that a web search could confirm or contradict.
 *
 *   check-worthy  numbers, percentages, dates, named entities, comparatives, attribution ("according to", "laut"),
 *                 plain "is / are / has / rose / lag bei" statements about the world
 *   never         questions, opinion markers ("I think", "ich finde"), joke tone ("lol", "😂", "/s"),
 *                 calls to action ("Share this", "Teilt das"), appeals ("WAKE UP!", "Wacht auf!"; an appeal that opens
 *                 a sentence is cut off and the rest is judged), and vague accusations or "before it gets deleted"
 *                 without anything concrete ("they are hiding it from you", "Sie verschweigen es euch", "nobody is
 *                 talking about this"; a name does not help: "Biden is lying to you"): a check of those can only answer
 *                 "cannot be checked". Such a lead-in before a colon or a last clause after a dash is cut off; an
 *                 accusation with a number or date ("they lied to us about 1969") is offered after every other claim
 *
 * The sentence the `factual_claim` signal's evidence points to gets a boost (the scorer already found a cue there).
 * Fallback (`CLAIM_FALLBACK`): when no sentence reaches 0.4 but `factual_claim` is ≥ 0.4, the best sentence that is not
 * rejected and scores ≥ 0.3 by itself is offered alone, at 0.4 ("Der Bodensee ist der größte See, …": no name seen).
 * Output: at most 3 claims with score ≥ 0.4, each a verbatim quote of ≤ 280 chars. Concrete statements first (a named
 * thing, a number or a date in the sentence), then the strongest; a claim never outscores one listed before it, so a
 * reader of `score` (the buddy's top claim) picks the same first claim as the list.
 */
import type { AnalysisInput, AnalysisResult, Claim } from "@contracts";
import type { SeenItem } from "./state";

const MAX_CLAIMS = 3;
const MIN_SCORE = 0.4;
const MAX_LEN = 280;
/** Long articles and transcripts: the first ~6,000 chars are plenty for 3 candidates and keep the cost flat. */
const MAX_INPUT = 6_000;
const MAX_SENTENCES = 60;
const MIN_WORDS = 5;
const EVIDENCE_BOOST = 0.25;
/**
 * Measured 2026-12-10 (Cloud mode): "Unfassbar!!! Der Bodensee ist der größte See, der komplett in Deutschland liegt.
 * Und die Politik schweigt dazu 🙄" had `factual_claim` 0.47 but no claim, so no Fact-check button: German capitalizes
 * every noun, so one name ("Bodensee", "Deutschland") is not seen as a name, and the sentence scored 0.3. When no
 * sentence reaches MIN_SCORE and the analysis says the post states a factual claim (signal ≥ FALLBACK_SIGNAL_MIN), the
 * best sentence that scores ≥ FALLBACK_OWN_MIN by itself (before the boost; a tie goes to the earlier one) is offered
 * alone, at MIN_SCORE. Never a verdict (`EVALUATIVE`), and never when the evidence points at a sentence (that one is
 * boosted, too weak even boosted, or rejected, e.g. a question: another sentence must not stand in for it). `false`
 * switches the fallback off.
 */
export const CLAIM_FALLBACK = true;
const FALLBACK_SIGNAL_MIN = 0.4;
const FALLBACK_OWN_MIN = 0.3;
/**
 * Fallback only: a word that makes "ist der größte …" / "is the best …" a verdict, not a fact ("der größte Idiot der
 * Welt", "die größte Lüge aller Zeiten", "the biggest clown", "the best team in England"). Such a sentence is never the
 * fallback's claim. A short list on purpose (review 2026-12-10); compounds ("Vollidiot") and other verdict words pass.
 */
const EVALUATIVE =
  /(?<![\p{L}])(?:lügen?|witze?|idiot(?:en|s)?|chaos|clowns?|versager(?:in|innen)?|(?:aller)?(?:beste|dümmste|schlechteste)[nmrs]?|jokes?|losers?|best|worst|dumbest|stupidest|(?:a|the|biggest|greatest|big|total|blatant|outright)\s+lies?)(?![\p{L}])/iu;

// ── cues (EN + DE) ────────────────────────────────────────────────────────────────────

/** Also multiplicative number words ("zehnmal", "dreifach", "das Zehnfache", "ten times"); not "einmal" / "once" ("noch einmal", "once again"). */
const NUMBER = /\d|\b(?:million|billion|trillion|thousand|hundred|dozens?|half|twice|doubled|tripled|millionen|milliarden|billionen|tausend|hundert|hälfte|doppelt|verdoppelt|verdreifacht|dreimal)\b|\b(?:zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|elf|zwölf|zwanzig|hundert|tausend)(?:mal|fach(?:e[nmrs]?)?)\b|\b(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|hundred|thousand)\s+times\b/iu;
const PERCENT = /%|\bper ?cent\b|\bprozent\b|\bprozentpunkte?\b/iu;
const DATE =
  /\b(?:1[89]\d\d|20\d\d)\b|\b(?:january|february|march|april|june|july|august|september|october|november|december|januar|februar|märz|juni|juli|oktober|dezember)\b|\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag)\b|\b(?:yesterday|last (?:week|month|year)|gestern|letzte[nmr]? (?:woche|monat|jahr)|vergangene[nmr]? (?:woche|monat|jahr))\b/iu;
const COMPARATIVE =
  /\b(?:more than|less than|fewer than|higher than|lower than|larger than|bigger than|smaller than|most|least|highest|lowest|largest|biggest|smallest|longest|shortest|oldest|tallest|deepest|fastest|record|mehr als|weniger als|höher als|niedriger als|größer als|kleiner als|als je zuvor|am meisten|höchste[nmrs]?|niedrigste[nmrs]?|größte[nmrs]?|kleinste[nmrs]?|längste[nmrs]?|kürzeste[nmrs]?|älteste[nmrs]?|tiefste[nmrs]?|schnellste[nmrs]?|meiste[nmrs]?|rekord\w*)\b/iu;
const STATEMENT_EN =
  /\b(?:is|are|was|were|has|have|had|will be|has been|have been|rose|fell|increased|decreased|grew|dropped|declined|doubled|killed|died|won|lost|costs?|cost|contains|contain|contained|earned|reached|caused|banned|passed|signed|announced|confirmed|shot|injured|arrested|charged|sentenced|convicted|attacked|destroyed|launched|released|resigned|elected|approved|rejected)\b/iu;
const STATEMENT_DE =
  /\b(?:ist|sind|war|waren|hat|haben|hatte|hatten|wurde|wurden|wird|werden|liegt|lag|lagen|stieg|stiegen|sank|sanken|beträgt|betrug|kostet|kostete|enthält|enthalten|enthielt|starben|gewann|verlor|verursachte|verboten|beschlossen|unterzeichnet|angekündigt|bestätigt|erschossen|verletzt|festgenommen|verhaftet|angeklagt|verurteilt|zerstört|gewählt|zurückgetreten|genehmigt|abgelehnt)\b/iu;
// The markers below are exported unchanged for ai/kind.ts (kind of post), which reads the same wording cues.
export const ATTRIBUTION =
  /\b(?:according to|study|studies|report(?:ed|s)?|data|statistics|survey|census|official(?:ly|s)?|researchers?|scientists?|laut|zufolge|studie|studien|bericht(?:et)?|daten|statistik|umfrage|amtlich|offiziell|forscher(?:innen)?|wissenschaftler(?:innen)?)\b/iu;

export const QUESTION = /\?\s*["”»)]*\s*$/u;
export const OPINION =
  /\b(?:i think|i believe|i feel|i guess|i suppose|i hope|i wish|i fear|i love|i hate|in my (?:opinion|view)|imo|imho|personally|i'm sure|i am sure|ich finde|ich glaube|ich denke|ich meine|ich hoffe|ich wünsche|ich fürchte|ich liebe|ich hasse|meiner meinung nach|meines erachtens|finde ich|glaube ich)\b/iu;
export const JOKE = /\b(?:lol|lmao|rofl|haha\w*|hehe\w*|jk|just kidding|xd)\b|(?:^|\s)\/s\b|[😂🤣😜🙃😆😹🤪]/iu;
/**
 * "Share" / "teilt" / "teile" / "teilen" only as an imperative: after "please" / "bitte", alone before punctuation ("Share!",
 * "teilen!!"), or before a word of sharing ("Share this", "Teilt das", "teilt diesen Beitrag"). "Share prices rose …" is a statement.
 */
export const CALL_TO_ACTION =
  /^(?:(?:please|bitte|jetzt|now)\s+)?(?:retweet|rt|follow|like|subscribe|click|sign|join|vote|buy|order|watch|read|check out|don'?t miss|tag|comment|donate|teilen sie|folgt|folge|liked|abonniert|abonniere|klickt|klick|unterschreibt|unterschreib|macht mit|wählt|kauft|kauf|bestellt|bestell|schaut|lest|kommentiert|spendet)\b|^(?:please|bitte)\s+(?:share|teilt|teile|teilen)\b|^(?:(?:jetzt|now)\s+)?(?:share|teilt|teile|teilen)(?:\s*(?:[!.,…]|$)|\s+(?:this|it|that|now|if|before|with|widely|everywhere|the word|please|das|dies|es|jetzt|bitte|wenn|bevor|mit|überall|(?:the|my|our|your|these|those|den|die|diesen|dieses|diese|meinen|unseren)\s+(?:posts?|videos?|links?|tweets?|threads?|story|article|message|news|truth|facts|info|beitrag|artikel|nachricht|wahrheit|fakten|infos?))(?![\p{L}]))|\b(?:link in (?:bio|comments?)|swipe up|use code|jetzt kaufen|rabattcode|link in der bio)\b/iu;
export const NORMATIVE = /\b(?:should|must|need to|ought to|sollte|sollten|soll|müssen|muss)\b/iu;
/** "My friend Anna is visiting Berlin": about the author's own life, not something a web search can check. */
export const PERSONAL = /\b(?:i|i'm|i've|my|me|ich|mein|meine|meinen|meinem|meiner|mir|mich)\b/iu;
const HEDGE = /\b(?:maybe|perhaps|might|probably|possibly|vielleicht|wahrscheinlich|eventuell|möglicherweise|könnte)\b/iu;

/**
 * An appeal at the start of the sentence: "WAKE UP:", "Open your eyes!", "Wacht endlich auf, Leute:". Only when the
 * appeal stands alone (closed by punctuation or the end, after words addressing the reader), so "Wake up times vary"
 * stays a sentence. The appeal is not part of the claim: "WAKE UP: 5G masts were built in 2019 …" is checked without it.
 */
const APPEAL_WORDS =
  "wake (?:the \\p{L}+ )?up|open your eyes|do your (?:own )?research|think for yoursel(?:f|ves)|look it up|google it|spread the word|pass it on|stay woke|wacht (?:endlich )?auf|wach (?:endlich )?auf|aufwachen|augen auf|öffnet (?:eure|die) augen|informiert euch|recherchiert selbst|denkt (?:mal )?(?:selbst )?nach|verbreitet (?:das|es)|weitersagen|sagt es allen";
/** Opening quotes before the first word ("„Wacht auf!“", "\"Wake up: …\""). */
const LEADING_QUOTES = /^["“„«»'‚‘]+/u;
const APPEAL = new RegExp(
  `^["“„«»'‚‘]*(?:(?:please|bitte|now|jetzt|so|people|leute)[\\s,]+)?(?:${APPEAL_WORDS})(?![\\p{L}])(?:[\\s,]+(?:people|everyone|everybody|sheeple|folks|leute|menschen|alle|endlich)(?![\\p{L}]))*\\s*(?:[,:;!.…—–-]+\\s*|$)`,
  "iu",
);
/** The same appeal anywhere in the sentence: "Biden is lying to America every day, wake up Democrats." */
const APPEAL_INSIDE = new RegExp(`(?<![\\p{L}])(?:${APPEAL_WORDS})(?![\\p{L}])`, "iu");
/** Who is meant stays open: "they", "nobody", "the media", "sie", "niemand", "man", "die da oben". */
const VAGUE_SUBJECT =
  /(?<![\p{L}])(?:they|nobody|no one|no-one|someone|everyone|the (?:mainstream )?media|the elites?|the establishment|sie|niemand|keiner|man|die (?:mainstream-?)?medien|die eliten?|die da oben)(?![\p{L}])/iu;
/** The reader is the one lied to: "lying to you", "hiding it from us", "lügen euch an", "verschweigen dir". */
const ADDRESSED = /(?<![\p{L}])(?:you|your|yourselves|euch|dir|dich|uns)(?![\p{L}])|(?<![\p{L}])(?:to|from) us(?![\p{L}])/iu;
/** …and what they do is hiding, lying, silencing or not talking about it. */
const COVER_UP =
  /(?<![\p{L}])(?:hid(?:e|es|ing|den)|conceal\p{L}*|cover(?:s|ing|ed)? (?:it |this |that )?up|cover-up|lie|lies|lying|lied|keep(?:s|ing)? (?:it|this|that|the truth) (?:from|secret)|kept (?:it|this|that|the truth) (?:from|secret)|silenc\p{L}*|censor\p{L}*|(?:won['’]?t|will not|don['’]?t|do not|doesn['’]?t|does not) (?:want you to (?:know|see)|tell you|show you|report)|talk(?:s|ing)? about (?:it|this|that)|verschweig\p{L}*|verschwieg\p{L}*|verheimlich\p{L}*|vertusch\p{L}*|lüg\p{L}*|belüg\p{L}*|zensier\p{L}*|unterdrück\p{L}*|(?:spricht|sprechen|redet|reden) (?:darüber|davon)|nicht (?:sagen|erzählen|zeigen|berichten)|(?:sagt|erzählt|zeigt) (?:dir|euch|uns) (?:keiner|niemand)|nicht, dass (?:ihr|du|wir|man) (?:(?:das|es|davon) )?(?:wisst|weißt|wissen|erfahrt|erfährst|erfahren))(?![\p{L}])/iu;
/**
 * A cover-up told by someone left open, to the reader, or next to an appeal: rhetoric, even when a name is in it
 * ("Biden is lying to you about it"). Offered only with a number or a date in it, and then after every other claim.
 */
const isAccusation = (s: string) => COVER_UP.test(s) && (VAGUE_SUBJECT.test(s) || ADDRESSED.test(s) || APPEAL_INSIDE.test(s));
/** What a source can confirm or contradict, names aside: a number, a percentage, a date. */
const hasFigure = (s: string) => NUMBER.test(s) || PERCENT.test(s) || DATE.test(s);
/** A lead-in that ends in a colon: "Nobody talks about this:", "What they don't tell you:", "Was sie dir nicht sagen:". */
const LEAD_IN = /^([^:]{3,80}?):\s+(?=\S)/u;
/** A last clause after a dash: "… gegen Tempolimit — Die Medien verschweigen das!" */
const TAIL = /\s+[—–]\s+([^—–]+)$/u;
/** Before it gets deleted: the urgency of a share appeal, wherever it stands in the sentence (rejects only with nothing concrete). */
const DELETION_URGENCY =
  /(?<![\p{L}])(?:before (?:it|this|they) (?:gets?|is|are) (?:deleted|removed|taken down|banned|censored)|bevor (?:es|das|sie) (?:gelöscht|zensiert|entfernt|gesperrt) wird)(?![\p{L}])/iu;
/** All-caps words that are shouted, not acronyms ("WAKE UP:", "BREAKING", "WACHT AUF!"). WHO, US and EU stay acronyms. */
const SHOUTED = new Set([
  "wake", "up", "breaking", "news", "share", "now", "stop", "look", "watch", "read", "this", "that", "the", "they", "you", "your",
  "all", "and", "not", "no", "yes", "why", "what", "how", "truth", "lie", "lies", "fake", "wow", "omg", "alert", "urgent",
  "warning", "attention", "people", "never", "ever", "must", "see", "it", "are", "was", "we", "our", "true", "real", "huge",
  "big", "new", "just", "in", "of", "to", "for", "on", "before", "deleted", "hidden", "exposed", "finally", "important", "viral",
  "live", "update", "free", "wacht", "auf", "achtung", "eilmeldung", "jetzt", "sofort", "alle", "das", "die", "der", "den",
  "dem", "ist", "sind", "nicht", "wahrheit", "lüge", "lügen", "teilt", "leute", "schaut", "hin", "euch", "ihr", "wir", "es",
  "und", "oder", "nur", "wichtig", "dringend", "skandal", "endlich", "neu", "gelöscht", "bevor", "wird", "sie",
]);

const DE_WORDS = /\b(?:der|die|das|und|ist|nicht|ein|eine|ich|mit|von|zu|auf|für|sind|wir|sie|den|dem|des|im|wurde|auch)\b/giu;
const EN_WORDS = /\b(?:the|and|is|not|a|an|with|of|to|on|for|are|we|they|this|that|was|were|in|has|have)\b/giu;

/**
 * A German ordinal ("am 4. Oktober", "am 3. und 4. Mai", "der 2. Platz"): a digit run, "." and whitespace do not end the
 * sentence when a month name (or its short form) or a lowercase word follows. "bei 4. Die Regierung …" still splits.
 */
const AFTER_ORDINAL = "\\p{Ll}|(?:Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember)(?![\\p{L}])|(?:Jan|Feb|Apr|Aug|Sept|Okt|Nov|Dez)\\.";
/** Where a sentence ends: after . ! ? … (and closing quotes) and whitespace, but not after an ordinal (above). */
const SENTENCE_BREAK = new RegExp(`(?<=[.!?…])["”“»«)]*\\s+(?=\\S)(?!(?<=\\d\\.\\s+)(?:${AFTER_ORDINAL}))`, "u");

/** Abbreviations that end in a dot but do not end a sentence (also a short month after a day: "am 4. Okt. 1990"). */
const ABBREVIATION = /(?:\b(?:z\.\s?b|u\.\s?a|d\.\s?h|bzw|ca|vs|etc|nr|dr|prof|mr|mrs|ms|st|jr|sen|gov|no|inkl|vgl|evtl|u\.s|e\.g|i\.e|\d\.\s*(?:jan|feb|apr|aug|sept|okt|nov|dez))\.|\b[A-Z]\.)$/iu;

// ── extraction ────────────────────────────────────────────────────────────────────────

interface Sentence {
  /** position in the item's sentence list → stable claim id */
  index: number;
  text: string;
}

export function extractClaims(input: AnalysisInput, result: AnalysisResult): Claim[] {
  const item = input.item;
  const parts = [item.title, item.text, (item as SeenItem).imageText];
  // Videos: what is said is part of the item. Only final sentences (partial ones may still change).
  if (input.kind === "transcript") parts.push(input.transcript.filter((c) => c.isFinal).map((c) => c.text).join(" "));

  const sentences = splitSentences(parts);
  if (!sentences.length) return [];
  const hint = evidenceHint(result);

  const seen = new Set<string>();
  const scored: (Claim & { order: number; concrete: boolean })[] = [];
  let best: (Claim & { own: number }) | undefined; // the fallback's candidate (see CLAIM_FALLBACK)
  let evidenced = false; // the evidence points at a sentence: the fallback never offers another one in its place
  for (const s of sentences) {
    const key = normalize(s.text);
    if (seen.has(key)) continue;
    seen.add(key);
    const found = assess(s.text);
    let score = found.score;
    const pointed = Boolean(hint && key.includes(hint));
    if (pointed) evidenced = true; // also a rejected sentence: the fallback must not stand in for it
    if (score <= 0) continue; // rejected (question, opinion, joke, call to action, appeal, vague accusation, too short)
    const own = Math.round(score * 100) / 100;
    if (own >= FALLBACK_OWN_MIN && own > (best?.own ?? 0) && !EVALUATIVE.test(found.text)) {
      best = { id: `${item.id}#${s.index}`, text: clipVerbatim(found.text), score: MIN_SCORE, own };
    }
    if (pointed) score += EVIDENCE_BOOST;
    score = Math.round(Math.min(1, score) * 100) / 100;
    if (score < MIN_SCORE) continue;
    scored.push({ id: `${item.id}#${s.index}`, text: clipVerbatim(found.text), score, order: s.index, concrete: found.concrete });
  }
  const ranked = scored.sort((a, b) => Number(b.concrete) - Number(a.concrete) || b.score - a.score || a.order - b.order).slice(0, MAX_CLAIMS);
  if (!ranked.length) {
    const factual = result.signals.find((s) => s.key === "factual_claim");
    return CLAIM_FALLBACK && best && !evidenced && factual && factual.score >= FALLBACK_SIGNAL_MIN ? [{ id: best.id, text: best.text, score: best.score }] : [];
  }
  // A sentence without anything concrete that the evidence boost lifted above a concrete one keeps its place AFTER it
  // and does not outscore it either (the buddy picks its claim by score). Only ever lowered, never below MIN_SCORE.
  let ceiling = 1;
  return ranked.map(({ id, text, score }) => {
    ceiling = Math.min(ceiling, score);
    return { id, text, score: ceiling };
  });
}

/**
 * 0 = not a claim (hard reject). Otherwise the sum of the cues found, minus hedges and "should" statements.
 * Exported for tests and the dev harness.
 */
export function checkWorthiness(sentence: string): number {
  return assess(sentence).score;
}

/**
 * The score; whether the sentence names something a source can confirm or contradict (a name, a number, a date) and
 * is not an accusation; and the claim's text: the sentence without its rhetoric (`withoutRhetoric`).
 */
function assess(sentence: string): { score: number; concrete: boolean; text: string } {
  const s = withoutRhetoric(sentence.trim());
  const reject = { score: 0, concrete: false, text: s };
  const words = s.split(/\s+/).filter((w) => /\p{L}|\d/u.test(w));
  if (words.length < MIN_WORDS) return reject;
  if (QUESTION.test(s) || OPINION.test(s) || JOKE.test(s) || CALL_TO_ACTION.test(s.replace(LEADING_QUOTES, ""))) return reject;

  const german = isGerman(s);
  const number = NUMBER.test(s);
  const percent = PERCENT.test(s);
  const date = DATE.test(s);
  const entities = namedEntities(s, german);
  const specific = number || percent || date || entities >= 1;
  const accusation = isAccusation(s);
  // "They are hiding it from you", "Sie verschweigen es euch", "Biden is lying to you": an accusation that names no
  // figure. A name says who, not what was hidden, so it does not make the sentence checkable.
  if (accusation && !(number || percent || date)) return reject;
  if (!specific && DELETION_URGENCY.test(s)) return reject;
  const concrete = specific && !accusation; // an accusation with a figure is still offered, after every other claim

  let score = 0;
  if (number) score += 0.35;
  if (percent) score += 0.15;
  if (date) score += 0.15;
  if (COMPARATIVE.test(s)) score += 0.15;
  if ((german ? STATEMENT_DE : STATEMENT_EN).test(s)) score += 0.15;
  if (ATTRIBUTION.test(s)) score += 0.15;
  if (entities >= 1) score += 0.2;
  if (entities >= 2) score += 0.1; // "in Austin, Texas", "EU and WHO": concrete, searchable

  if (NORMATIVE.test(s)) score -= 0.2;
  if (HEDGE.test(s)) score -= 0.1;
  if (PERSONAL.test(s)) score -= 0.15;
  return { score: Math.max(0.01, score), concrete, text: s }; // still "a sentence", just not check-worthy; 0 is reserved for rejects
}

/**
 * The sentence without an appeal at its start ("WAKE UP:"), an accusation lead-in that ends in a colon ("Nobody talks
 * about this:", "Was sie dir nicht sagen:") and a last clause after a dash that is rhetoric ("— Die Medien verschweigen
 * das!"). Only cut at the edges, so the claim stays a verbatim piece of the post.
 */
function withoutRhetoric(sentence: string): string {
  let s = sentence;
  const appeal = APPEAL.exec(s);
  if (appeal) s = s.slice(appeal[0].length);
  if (appeal && LEADING_QUOTES.test(appeal[0])) s = s.replace(/["”“»«'’]+$/u, ""); // its opening quote went with it
  const lead = LEAD_IN.exec(s);
  if (lead && isAccusation(lead[1]!) && !hasFigure(lead[1]!)) s = s.slice(lead[0].length);
  const tail = TAIL.exec(s);
  const end = tail?.[1];
  if (tail && end && !hasFigure(end) && (isAccusation(end) || APPEAL.test(end) || DELETION_URGENCY.test(end) || CALL_TO_ACTION.test(end))) {
    s = s.slice(0, tail.index);
  }
  return s;
}

/**
 * Named entities without a model (a count, capped at 2). English: a capitalized word that is not the first word, or an acronym.
 * German capitalizes every noun, so there only acronyms (EU, WHO, CDU) and runs of two capitalized words count
 * (Olaf Scholz, Deutsche Bahn) — at the sentence start only when the first word is not an article or pronoun.
 * A run counts as many words as English counts for the same name: both inside the sentence ("die Chinesische Mauer",
 * "the Great Wall"), only the second at the start ("Olaf Scholz hat …", "Olaf Scholz signed …").
 * Shouted words ("WAKE UP:", "WACHT AUF!") are not acronyms.
 */
function namedEntities(s: string, german: boolean): number {
  const letters = s.replace(/[^\p{L}]/gu, "");
  const upper = letters.replace(/[^\p{Lu}]/gu, "").length;
  if (letters.length && upper / letters.length > 0.6) return 0; // shouting, not acronyms
  let n = (s.match(/(?<![\p{L}\d])\p{Lu}{2,6}(?![\p{L}\d])/gu) ?? []).filter((w) => !SHOUTED.has(w.toLowerCase())).length;
  const tokens = s.split(/\s+/).map((t) => t.replace(/^[^\p{L}\d]+|[^\p{L}\d]+$/gu, "")).filter(Boolean);
  const cap = (t?: string) => Boolean(t && /^\p{Lu}\p{Ll}/u.test(t));
  if (german) {
    for (let i = 0; i < tokens.length - 1 && n < 2; i++) {
      if (i === 0 && DE_STARTERS.has(tokens[0]!.toLowerCase())) continue;
      if (cap(tokens[i]) && cap(tokens[i + 1])) {
        n += i > 0 ? 2 : 1; // parity with English (see above)
        i++; // the run is one name: its second word does not start another one
      }
    }
  } else {
    n += tokens.slice(1).filter(cap).length;
  }
  return Math.min(2, n);
}

/** Capitalized only because they start the sentence → never the first half of a German name. */
const DE_STARTERS = new Set(["der", "die", "das", "den", "dem", "des", "ein", "eine", "einer", "eines", "einem", "einen", "ich", "du", "er", "es", "wir", "ihr", "sie", "man", "dieser", "diese", "dieses", "jeder", "jede", "alle", "viele", "im", "in", "am", "auf", "laut", "nach", "seit", "mit", "für", "bei", "von", "vor", "unser", "unsere", "mein", "meine", "kein", "keine"]);

function isGerman(s: string): boolean {
  const de = s.match(DE_WORDS)?.length ?? 0;
  const en = s.match(EN_WORDS)?.length ?? 0;
  return de > en || (de === en && /[äöüß]/iu.test(s));
}

function splitSentences(parts: (string | undefined)[]): Sentence[] {
  const out: Sentence[] = [];
  let budget = MAX_INPUT;
  for (const part of parts) {
    if (!part || budget <= 0) continue;
    const text = part.slice(0, budget);
    budget -= text.length;
    for (const line of text.split(/\n+/)) {
      // Closing quotes after the end mark: "”" and "»" (English, Swiss), "“" and "«" (German „…“ and »…«).
      const pieces = line.split(SENTENCE_BREAK);
      // Re-join pieces that were cut after an abbreviation ("z. B.", "Dr.", "U.S.").
      const merged: string[] = [];
      for (const p of pieces) {
        const prev = merged.at(-1);
        if (prev !== undefined && ABBREVIATION.test(prev)) merged[merged.length - 1] = `${prev} ${p}`;
        else merged.push(p);
      }
      for (const m of merged) {
        const t = trimDecoration(m);
        if (t) out.push({ index: out.length, text: t });
        if (out.length >= MAX_SENTENCES) return out;
      }
    }
  }
  return out;
}

/** Hashtags, @handles, links and emoji at the edges are not part of the statement. The rest stays verbatim. */
function trimDecoration(s: string): string {
  return s
    .replace(/^(?:\s|[-–—•*>]|[@#][\p{L}\d_]+|\p{Extended_Pictographic}|️)+/u, "")
    .replace(/(?:\s|https?:\/\/\S+|[@#][\p{L}\d_]+|\p{Extended_Pictographic}|️)+$/u, "")
    .trim();
}

/** ≤ 280 chars and still a verbatim prefix: cut at a clause break if one is far enough in, else at a word break. */
function clipVerbatim(s: string): string {
  if (s.length <= MAX_LEN) return s;
  const head = s.slice(0, MAX_LEN);
  const clause = Math.max(head.lastIndexOf(", "), head.lastIndexOf("; "), head.lastIndexOf(": "), head.lastIndexOf(" – "));
  const cut = clause >= 120 ? clause : head.lastIndexOf(" ");
  return (cut > 0 ? head.slice(0, cut) : head).replace(/[\s,;:–-]+$/u, "");
}

/** The `factual_claim` evidence quote, normalized for a substring match (engine snippets end in "…" when cut). */
function evidenceHint(result: AnalysisResult): string | undefined {
  const sig = result.signals.find((s) => s.key === "factual_claim");
  if (!sig || sig.score < 0.3 || !sig.evidence) return undefined;
  const hint = normalize(sig.evidence.replace(/…/g, " "));
  return hint.length >= 4 ? hint : undefined;
}

const normalize = (s: string) => s.toLowerCase().replace(/["“”„»«'’]/g, "").replace(/\s+/g, " ").trim();
